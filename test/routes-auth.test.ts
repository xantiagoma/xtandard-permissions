import { describe, expect, test, vi } from "vitest";
import { toKitAuth } from "../src/auth-provider/kit.ts";
import { basicAuth } from "../src/auth/basic.ts";
import { delegatedAuth } from "../src/auth/delegated.ts";
import { noAuth } from "../src/auth/none.ts";
import { ALL_ACTIONS, isMutatingAction } from "../src/authorization/contract.ts";
import { delegatedAuthorization } from "../src/authorization/delegated.ts";
import { noAuthorization } from "../src/authorization/none.ts";
import { permissionsAuthorization, principalIdentity } from "../src/authorization/permissions.ts";
import {
  DEFAULT_ROLE_POLICY,
  MANAGER_ACTIONS,
  READ_ACTIONS,
  rolesAuthorization,
} from "../src/authorization/roles.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog } from "./fixtures.ts";
import { as, basic, body, headerProvider, req, testPanel } from "./server-helpers.ts";

const users = [
  { username: "viewer", password: "v", roles: ["viewer"] },
  { username: "manager", password: "m", roles: ["manager"] },
  { username: "admin", password: "a", roles: ["admin"] },
];
const grantBody = { subject: "u1", permission: "post:moderate" };

describe("actions and role presets", () => {
  test("ADR 0008 / 0013 actions; grants:write, roles:write and relationships:write mutate", () => {
    expect(ALL_ACTIONS).toEqual([
      "catalog:read",
      "subjects:read",
      "grants:read",
      "history:read",
      "check:run",
      "relationships:read",
      "grants:write",
      "roles:write",
      "relationships:write",
    ]);
    expect(ALL_ACTIONS.filter(isMutatingAction)).toEqual([
      "grants:write",
      "roles:write",
      "relationships:write",
    ]);
    expect(READ_ACTIONS).toEqual(ALL_ACTIONS.slice(0, 6));
    expect(MANAGER_ACTIONS).toEqual([...READ_ACTIONS, "grants:write", "relationships:write"]);
    expect(DEFAULT_ROLE_POLICY.admin).toBe("*");
  });

  test("none / delegated providers", async () => {
    const input = {
      principal: null,
      action: "grants:write" as const,
      resource: { type: "catalog" as const },
      request: req("GET", "/"),
    };
    expect(await noAuthorization().authorize(input)).toBe(true);
    expect(await delegatedAuthorization({ authorize: () => false }).authorize(input)).toBe(false);
    expect(await noAuth().authenticate(req("GET", "/"))).toEqual({ id: "anonymous" });
    const auth = delegatedAuth({ authenticate: () => ({ id: "x" }) });
    expect(await auth.authenticate(req("GET", "/"))).toEqual({ id: "x" });
  });
});

describe("basic auth + roles authorization", () => {
  const setup = (readonly = false) =>
    testPanel({ auth: basicAuth({ users }), authorization: rolesAuthorization(), readonly });

  test("401 with the product realm without credentials", async () => {
    const { panel } = setup();
    const res = await panel.fetch(req("GET", "/api/catalog"));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain('realm="xtandard-permissions"');
    expect(
      (await panel.fetch(req("GET", "/api/catalog", undefined, basic("admin", "no")))).status,
    ).toBe(401);
  });

  test("viewer reads, manager grants, only admin sets roles", async () => {
    const { panel } = setup();
    const call = (user: string, pass: string, method: string, path: string, input?: unknown) =>
      panel.fetch(req(method, path, input, basic(user, pass)));
    expect((await call("viewer", "v", "GET", "/api/grants")).status).toBe(200);
    expect((await call("viewer", "v", "POST", "/api/check", { path: "post.read" })).status).toBe(
      200,
    );
    const denied = await call("viewer", "v", "POST", "/api/grants", grantBody);
    expect(denied.status).toBe(403);
    expect(await body(denied)).toMatchObject({ action: "grants:write" });
    const granted = await call("manager", "m", "POST", "/api/grants", grantBody);
    expect(granted.status).toBe(201);
    expect((await body(granted)).grant.grantedBy).toBe("manager");
    expect((await call("manager", "m", "PUT", "/api/subjects/u1", { role: "editor" })).status).toBe(
      403,
    );
    expect((await call("admin", "a", "PUT", "/api/subjects/u1", { role: "editor" })).status).toBe(
      200,
    );
  });

  test("config lists the caller's allowed actions", async () => {
    const { panel } = setup();
    const anonymous = await body(await panel.fetch(req("GET", "/config")));
    expect(anonymous).toMatchObject({ authenticated: false, principal: null, allowed: [] });
    const viewer = await body(
      await panel.fetch(req("GET", "/config", undefined, basic("viewer", "v"))),
    );
    expect(viewer.allowed).toEqual(READ_ACTIONS);
    const manager = await body(
      await panel.fetch(req("GET", "/api/config", undefined, basic("manager", "m"))),
    );
    expect(manager.allowed).toEqual(MANAGER_ACTIONS);
    expect(manager.principal).toEqual({
      id: "manager",
      role: "member",
      roleSource: "default",
      name: "manager",
    });
  });

  test("authorization runs before readonly: viewer 403, admin 423", async () => {
    const { panel } = setup(true);
    expect(
      (await panel.fetch(req("POST", "/api/grants", grantBody, basic("viewer", "v")))).status,
    ).toBe(403);
    expect(
      (await panel.fetch(req("POST", "/api/grants", grantBody, basic("admin", "a")))).status,
    ).toBe(423);
  });
});

describe("PermissionsAuthProvider (provider option and toKitAuth)", () => {
  test("managers (catalog managerRoles) use the panel; members don't", async () => {
    const { panel } = testPanel({ provider: headerProvider() });
    expect((await panel.fetch(req("GET", "/api/grants"))).status).toBe(401);
    expect((await panel.fetch(req("GET", "/api/grants", undefined, as("u2:member")))).status).toBe(
      403,
    );
    const res = await panel.fetch(req("POST", "/api/grants", grantBody, as("boss:admin")));
    expect(res.status).toBe(201);
    expect((await body(res)).grant.grantedBy).toBe("boss");
    const config = await body(
      await panel.fetch(req("GET", "/config", undefined, as("boss:admin"))),
    );
    expect(config.principal).toEqual({
      id: "boss",
      role: "admin",
      roleSource: "provider",
      name: "User boss",
    });
    expect(config.allowed).toEqual(ALL_ACTIONS);
    const member = await body(await panel.fetch(req("GET", "/config", undefined, as("u2"))));
    expect(member.allowed).toEqual([]);
  });

  test("toKitAuth output plugs into auth + authorization; a stored role decides", async () => {
    const { perms } = createTestPermissions({ catalog });
    const kit = toKitAuth(headerProvider(), perms);
    const { panel } = testPanel({
      permissions: perms,
      auth: kit.auth,
      authorization: kit.authorization,
    });
    expect((await panel.fetch(req("GET", "/api/subjects", undefined, as("u3")))).status).toBe(403);
    await perms.setRole({ subject: "u3", role: "admin" });
    expect((await panel.fetch(req("GET", "/api/subjects", undefined, as("u3")))).status).toBe(200);
  });

  test("provider canManage overrides managerRoles; explicit authorization wins over provider", async () => {
    const provider = headerProvider({ canManage: (s) => s.id === "ops" });
    const { panel } = testPanel({ provider });
    expect((await panel.fetch(req("GET", "/api/grants", undefined, as("ops")))).status).toBe(200);
    expect((await panel.fetch(req("GET", "/api/grants", undefined, as("x:admin")))).status).toBe(
      403,
    );
    const open = testPanel({ provider, authorization: noAuthorization() }).panel;
    expect((await open.fetch(req("GET", "/api/grants", undefined, as("x")))).status).toBe(200);
  });

  test("a provider throwing is a 500, an empty id is a 401 NO_SUBJECT", async () => {
    const boom = testPanel({
      provider: {
        getSubject: () => {
          throw new Error("idp down");
        },
      },
    }).panel;
    expect((await boom.fetch(req("GET", "/api/grants"))).status).toBe(500);
    const empty = testPanel({ provider: headerProvider() }).panel;
    const res = await empty.fetch(req("GET", "/api/me", undefined, as(":admin")));
    expect(res.status).toBe(401);
    expect((await body(res)).code).toBe("NO_SUBJECT");
  });
});

describe("runtime routes (/api/me, /api/me/check)", () => {
  test("need only an authenticated subject: authorize is never called", async () => {
    const authorize = vi.fn(async () => false);
    const { panel, perms } = testPanel({
      provider: headerProvider(),
      authorization: { authorize },
    });
    await perms.grant({ subject: "u1", permission: "post:moderate" });
    const me = await panel.fetch(req("GET", "/api/me", undefined, as("u1")));
    expect(me.status).toBe(200);
    expect(await body(me)).toEqual({
      subject: { id: "u1", role: "member", roleSource: "default" },
      permissions: ["post:moderate"],
    });
    const check = await panel.fetch(
      req(
        "POST",
        "/api/me/check",
        { path: "post.publish", data: { id: "p", authorId: "x" } },
        as("u1"),
      ),
    );
    expect(await body(check)).toMatchObject({ allowed: true, subject: "u1", reason: "role-rule" });
    expect(authorize).not.toHaveBeenCalled();
    // The admin routes still go through it.
    expect((await panel.fetch(req("GET", "/api/grants", undefined, as("u1")))).status).toBe(403);
    expect(authorize).toHaveBeenCalled();
  });

  test("401 without a session, no Basic challenge", async () => {
    const { panel } = testPanel({
      auth: basicAuth({ users }),
      authorization: rolesAuthorization(),
    });
    for (const [method, path, input] of [
      ["GET", "/api/me", undefined],
      ["POST", "/api/me/check", { path: "post.read" }],
    ] as const) {
      const res = await panel.fetch(req(method, path, input));
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBeNull();
      expect((await body(res)).code).toBe("NO_SUBJECT");
    }
  });

  test("the caller's role is the provider's unless a role is stored; readonly doesn't block", async () => {
    const { panel, perms } = testPanel({ provider: headerProvider(), readonly: true });
    const me = async (user: string) =>
      body(await panel.fetch(req("GET", "/api/me", undefined, as(user))));
    expect((await me("u1:editor")).subject.role).toBe("editor");
    await perms.setRole({ subject: "u1", role: "admin" }).catch(() => {});
    const res = await panel.fetch(req("POST", "/api/me/check", { path: "post.read" }, as("u1")));
    expect(res.status).toBe(200);
  });

  test("checkContext feeds ctx; the body can't", async () => {
    const { definePermissions } = await import("../src/catalog.ts");
    const { createFetchHandler } = await import("../src/server/create-fetch-handler.ts");
    const { createTestPermissions } = await import("../src/testing.ts");
    const planned = definePermissions<{ export: ["pdf"] }, { plan: string }>()({
      roles: ["guest", "member"],
      guestRole: "guest",
      defaultRole: "member",
      assignable: [],
      rules: {
        guest: () => ({ export: { pdf: false } }),
        member: ({ ctx }) => ({ export: { pdf: ctx.plan === "pro" } }),
      },
    });
    const { perms } = createTestPermissions({ catalog: planned });
    const make = (plan?: string) =>
      createFetchHandler({
        permissions: perms,
        provider: headerProvider(),
        uiDir: "/no/such/ui",
        ...(plan ? { checkContext: () => ({ plan }) } : {}),
      });
    const ask = async (p: ReturnType<typeof make>) =>
      body(
        await p.fetch(
          req("POST", "/api/me/check", { path: "export.pdf", ctx: { plan: "pro" } }, as("u1")),
        ),
      );
    expect((await ask(make("pro"))).allowed).toBe(true);
    expect((await ask(make("free"))).allowed).toBe(false);
  });
});

describe("permissionsAuthorization (another panel's actions → this catalog)", () => {
  const setup = () => {
    const { perms } = createTestPermissions({ catalog });
    const request = req("GET", "/");
    const authz = permissionsAuthorization<
      "post:read" | "post:delete" | "other",
      { id: string; authorId: string }
    >(perms, { "post:read": "post.read", "post:delete": { path: "post.delete" } });
    return { perms, request, authz };
  };

  test("maps actions to paths; unmapped and anonymous are denied", async () => {
    const { authz, request } = setup();
    const resource = { id: "p", authorId: "a" };
    const decide = (
      principal: { id: string; roles?: string[] } | null,
      action: "post:read" | "post:delete" | "other",
    ) => authz.authorize({ principal, action, resource, request });
    expect(await decide({ id: "u1" }, "post:read")).toBe(true);
    expect(await decide({ id: "u1" }, "post:delete")).toBe(false);
    expect(await decide({ id: "u1", roles: ["admin"] }, "post:delete")).toBe(true);
    expect(await decide({ id: "u1", roles: ["admin"] }, "other")).toBe(false);
    expect(await decide(null, "post:read")).toBe(false);
  });

  test("function maps pass the resource as data; grants count; toKitAuth subjects", async () => {
    const { perms, request } = setup();
    const authz = permissionsAuthorization<"publish", { id: string; authorId: string }>(
      perms,
      ({ resource }) => ({
        path: "post.publish",
        data: resource,
      }),
    );
    const mine = { id: "p", authorId: "u1" };
    const theirs = { id: "p", authorId: "u2" };
    const decide = (id: string, resource: typeof mine) =>
      authz.authorize({ principal: { id }, action: "publish", resource, request });
    expect(await decide("u1", mine)).toBe(true);
    expect(await decide("u1", theirs)).toBe(false);
    await perms.grant({ subject: "u1", permission: "post:moderate" });
    expect(await decide("u1", theirs)).toBe(true);

    const kit = toKitAuth(headerProvider(), perms);
    const principal = await kit.auth.authenticate(
      req("GET", "/", undefined, { "x-user": "boss:admin" }),
    );
    expect(principalIdentity(principal!)).toEqual({ id: "boss", role: "admin", name: "User boss" });
  });

  test("subject override and ctx", async () => {
    const { perms, request } = setup();
    const authz = permissionsAuthorization(
      perms,
      { go: "post.delete" },
      {
        subject: () => ({ id: "x", role: "admin" }),
        ctx: () => undefined,
      },
    );
    expect(
      await authz.authorize({ principal: { id: "y" }, action: "go", resource: null, request }),
    ).toBe(true);
    const nobody = permissionsAuthorization(perms, { go: "post.read" }, { subject: () => null });
    expect(
      await nobody.authorize({ principal: { id: "y" }, action: "go", resource: null, request }),
    ).toBe(false);
  });
});
