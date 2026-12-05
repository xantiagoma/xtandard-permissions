import { describe, expect, test } from "vitest";
import type { PermissionsAuthProvider } from "../src/auth-provider/contract.ts";
import { identityOf, subjectOf, toKitAuth } from "../src/auth-provider/kit.ts";
import { NoSubjectError } from "../src/errors.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog } from "./fixtures.ts";

const req = (user?: string) =>
  new Request("http://x/", user ? { headers: { "x-user": user } } : {});

/** A header-driven provider: `x-user: id[:role]`. */
const headerProvider = (extra: Partial<PermissionsAuthProvider> = {}): PermissionsAuthProvider => ({
  getSubject(request) {
    const raw = request.headers.get("x-user");
    if (raw === null) return null;
    const [id = "", role] = raw.split(":");
    return { id, role: role ?? null, name: `User ${id}` };
  },
  ...extra,
});

describe("toKitAuth", () => {
  test("principal carries the effective role and the subject", async () => {
    const { perms } = createTestPermissions({ catalog });
    const { auth } = toKitAuth(headerProvider(), perms);
    const principal = await auth.authenticate(req("u1:admin,editor"));
    expect(principal).toEqual({
      id: "u1",
      name: "User u1",
      roles: ["admin"],
      metadata: {
        subject: { id: "u1", role: "admin", name: "User u1" },
        identity: { id: "u1", role: "admin,editor", name: "User u1" },
      },
    });
    expect(subjectOf(principal)).toEqual({ id: "u1", role: "admin", name: "User u1" });
    expect(identityOf(principal)).toEqual({ id: "u1", role: "admin,editor", name: "User u1" });
    expect(await auth.authenticate(req())).toBeNull();
  });

  test("unknown or missing provider role → defaultRole; a stored role wins", async () => {
    const { perms } = createTestPermissions({ catalog });
    const { auth } = toKitAuth(headerProvider(), perms);
    expect((await auth.authenticate(req("u2:superuser")))?.roles).toEqual(["member"]);
    expect((await auth.authenticate(req("u2")))?.roles).toEqual(["member"]);
    await perms.setRole({ subject: "u2", role: "editor" });
    expect((await auth.authenticate(req("u2:admin")))?.roles).toEqual(["editor"]);
  });

  test("an empty id from the provider is a NoSubjectError, never an authenticated ''", async () => {
    const { perms } = createTestPermissions({ catalog });
    const { auth } = toKitAuth(headerProvider(), perms);
    await expect(auth.authenticate(req(":admin"))).rejects.toBeInstanceOf(NoSubjectError);
  });

  test("authorization: anonymous denied; managerRoles decide mutating and read actions", async () => {
    const { perms } = createTestPermissions({ catalog });
    const { auth, authorization } = toKitAuth(headerProvider(), perms);
    const decide = async (user: string | undefined, action: string) => {
      const request = req(user);
      const principal = await auth.authenticate(request);
      return authorization.authorize({ principal, action, resource: {}, request });
    };
    expect(await decide(undefined, "grants:read")).toBe(false);
    expect(await decide("a:admin", "grants:write")).toBe(true);
    expect(await decide("a:admin", "catalog:read")).toBe(true);
    expect(await decide("m:member", "grants:write")).toBe(false);
    expect(await decide("m:member", "subjects:read")).toBe(false);
    expect(await decide("e:editor", "roles:write")).toBe(false);
  });

  test("provider canManage overrides managerRoles; canRead widens reads only", async () => {
    const { perms } = createTestPermissions({ catalog });
    const seen: string[] = [];
    const provider = headerProvider({
      canManage: (subject, request) => {
        seen.push(`${subject.id}:${subject.role}:${request.url}`);
        return subject.role === "editor";
      },
    });
    const { auth, authorization, canManage } = toKitAuth(provider, perms, {
      canRead: (subject) => subject.role !== "member",
    });
    const decide = async (user: string, action: string) => {
      const request = req(user);
      const principal = await auth.authenticate(request);
      return authorization.authorize({ principal, action, resource: {}, request });
    };
    expect(await decide("e:editor", "grants:write")).toBe(true);
    expect(await decide("a:admin", "grants:write")).toBe(false);
    expect(await decide("a:admin", "history:read")).toBe(true);
    expect(await decide("m:member", "history:read")).toBe(false);
    expect(seen).toContain("e:editor:http://x/");
    expect(await canManage({ id: "z", role: "editor" }, req())).toBe(true);
  });

  test("custom isMutating; a principal from another provider is re-resolved from the request", async () => {
    const { perms } = createTestPermissions({ catalog });
    const { authorization } = toKitAuth(headerProvider(), perms, {
      isMutating: (action) => action.endsWith(":write") || action === "check:run",
      canRead: () => true,
    });
    const request = req("m:member");
    const foreign = { id: "m", roles: ["whatever"] };
    expect(
      await authorization.authorize({
        principal: foreign,
        action: "check:run",
        resource: {},
        request,
      }),
    ).toBe(false);
    expect(
      await authorization.authorize({
        principal: foreign,
        action: "grants:read",
        resource: {},
        request,
      }),
    ).toBe(true);
    expect(
      await authorization.authorize({
        principal: foreign,
        action: "grants:read",
        resource: {},
        request: req(),
      }),
    ).toBe(false);
  });

  test("subject() resolves the caller for runtime routes", async () => {
    const { perms } = createTestPermissions({ catalog });
    await perms.grant({ subject: "u1", permission: "post:moderate" });
    const kit = toKitAuth(headerProvider(), perms);
    const subject = await kit.subject(req("u1"));
    expect(subject).toEqual({ id: "u1", role: "member", name: "User u1" });
    expect(await perms.can(subject, "post.publish", { id: "p", authorId: "other" })).toBe(true);
    expect(await kit.subject(req())).toBeNull();
  });
});
