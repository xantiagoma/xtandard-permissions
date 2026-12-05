import { describe, expect, test } from "vitest";
import {
  asBetterAuthSession,
  betterAuthProvider,
  type BetterAuthLike,
} from "../src/auth-provider/better-auth.ts";
import { normalizeRoles, splitRoles } from "../src/auth-provider/contract.ts";
import { sessionProvider } from "../src/auth-provider/session.ts";

const req = (headers: Record<string, string> = {}) => new Request("http://x/", { headers });

describe("splitRoles / normalizeRoles", () => {
  test("comma lists, arrays, trimming and empties", () => {
    expect(splitRoles("admin, user")).toEqual(["admin", "user"]);
    expect(splitRoles(["admin,editor", " member ", ""])).toEqual(["admin", "editor", "member"]);
    expect(splitRoles(null)).toEqual([]);
    expect(splitRoles(42)).toEqual([]);
    expect(splitRoles([1, "x"])).toEqual(["x"]);
  });

  test("a map renames, unmapped roles pass through, duplicates collapse", () => {
    expect(normalizeRoles("user,admin", { user: "member" })).toEqual(["member", "admin"]);
    expect(normalizeRoles("org:admin,admin", { "org:admin": "admin" })).toEqual(["admin"]);
  });

  test("a function can drop roles; nothing left is null", () => {
    const drop = (role: string) => (role.startsWith("org:") ? null : role);
    expect(normalizeRoles("org:x", drop)).toBeNull();
    expect(normalizeRoles("", undefined)).toBeNull();
  });

  test("a map never reads the prototype", () => {
    expect(normalizeRoles("constructor,toString", { user: "member" })).toEqual([
      "constructor",
      "toString",
    ]);
  });
});

describe("betterAuthProvider", () => {
  const sessionOf = (user: Record<string, unknown>, session: Record<string, unknown> = {}) => ({
    user: { id: "u1", name: "Ada", email: "ada@example.com", ...user },
    session: { id: "s1", ...session },
  });
  const fake = (value: unknown, memberRole?: string): BetterAuthLike & { calls: Headers[] } => {
    const calls: Headers[] = [];
    const api: BetterAuthLike["api"] = {
      async getSession({ headers }) {
        calls.push(headers);
        return value;
      },
    };
    if (memberRole !== undefined) api.getActiveMemberRole = async () => ({ role: memberRole });
    return { api, calls };
  };

  test("no session → null; the request headers reach getSession", async () => {
    const auth = fake(null);
    expect(await betterAuthProvider(auth).getSubject(req({ cookie: "a=b" }))).toBeNull();
    expect(auth.calls[0]?.get("cookie")).toBe("a=b");
  });

  test("admin plugin role (comma-separated) is split and mapped", async () => {
    const auth = fake(sessionOf({ role: "admin,user" }));
    const subject = await betterAuthProvider(auth, { mapRole: { user: "member" } }).getSubject(
      req(),
    );
    expect(subject).toEqual({
      id: "u1",
      role: ["admin", "member"],
      name: "Ada",
      email: "ada@example.com",
    });
  });

  test("no role field (no admin plugin) → role null", async () => {
    const subject = await betterAuthProvider(fake(sessionOf({}))).getSubject(req());
    expect(subject).toMatchObject({ id: "u1", role: null });
  });

  test("organization role source uses the active member role", async () => {
    const auth = fake(
      sessionOf({ role: "user" }, { activeOrganizationId: "org_1" }),
      "owner,admin",
    );
    const provider = betterAuthProvider(auth, { roleSource: "organization" });
    expect(await provider.getSubject(req())).toMatchObject({
      role: ["owner", "admin"],
      attributes: { activeOrganizationId: "org_1" },
    });
    const noOrg = betterAuthProvider(fake(sessionOf({ role: "admin" }), "owner"), {
      roleSource: "organization",
    });
    expect(await noOrg.getSubject(req())).toMatchObject({ role: null });
  });

  test("organization role source without the organization plugin throws at setup", () => {
    expect(() => betterAuthProvider(fake(null), { roleSource: "organization" })).toThrow(
      /organization plugin/,
    );
  });

  test("canManage and attributes are passed through", async () => {
    const canManage = () => true;
    const provider = betterAuthProvider(fake(sessionOf({})), {
      canManage,
      attributes: (s) => ({ plan: s.user["plan"] ?? "free" }),
    });
    expect(provider.canManage).toBe(canManage);
    expect(await provider.getSubject(req())).toMatchObject({ attributes: { plan: "free" } });
  });

  test("asBetterAuthSession rejects malformed values", () => {
    expect(asBetterAuthSession(null)).toBeNull();
    expect(asBetterAuthSession({ user: { id: "" }, session: {} })).toBeNull();
    expect(asBetterAuthSession({ user: { id: "u" } })).toBeNull();
    expect(asBetterAuthSession({ user: { id: "u" }, session: {} })).not.toBeNull();
  });
});

describe("sessionProvider", () => {
  type AuthJsSession = { user?: { id?: string; role?: string; name?: string; email?: string } };

  test("Auth.js-style: no session, a session without id, a full session", async () => {
    let current: AuthJsSession | null = null;
    const provider = sessionProvider<AuthJsSession>({
      getSession: () => current,
      map: (s) => (s.user?.id ? { id: s.user.id, role: s.user.role, name: s.user.name } : null),
    });
    expect(await provider.getSubject(req())).toBeNull();
    current = { user: { name: "No id" } };
    expect(await provider.getSubject(req())).toBeNull();
    current = { user: { id: "u1", role: "editor", name: "Ada" } };
    expect(await provider.getSubject(req())).toEqual({ id: "u1", role: ["editor"], name: "Ada" });
  });

  test("Clerk-style: namespaced orgRole mapped, async getter receives the request", async () => {
    const seen: Request[] = [];
    const provider = sessionProvider({
      getSession: async (request: Request) => {
        seen.push(request);
        return { userId: "user_1", orgRole: "org:admin", sessionClaims: {} };
      },
      map: (a) => ({ id: a.userId, role: a.orgRole }),
      mapRole: { "org:admin": "admin", "org:member": "member" },
    });
    const request = req({ authorization: "Bearer x" });
    expect(await provider.getSubject(request)).toEqual({ id: "user_1", role: ["admin"] });
    expect(seen[0]).toBe(request);
  });

  test("a throwing getter propagates (500, never 'no session')", async () => {
    const provider = sessionProvider({
      getSession: () => {
        throw new Error("db down");
      },
      map: () => null,
    });
    await expect(provider.getSubject(req())).rejects.toThrow("db down");
  });
});
