/**
 * End to end against a REAL `betterAuth()` instance: memory adapter, email/password, the admin
 * plugin and the permissions server plugin, called through `auth.handler` with real session
 * cookies; the client plugin runs against the same handler.
 */
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAuthClient } from "better-auth/client";
import { admin } from "better-auth/plugins";
import { beforeAll, describe, expect, test } from "vitest";
import { betterAuthProvider } from "../src/auth-provider/better-auth.ts";
import { externalRoles } from "../src/auth-provider/contract.ts";
import { toKitAuth } from "../src/auth-provider/kit.ts";
import { permissionsClient } from "../src/better-auth/client.ts";
import { permissions } from "../src/better-auth/server.ts";
import { createFetchHandler } from "../src/server/create-fetch-handler.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog, rebacCatalog } from "./fixtures.ts";

const BASE = "http://localhost:3000";

function setup() {
  const { perms } = createTestPermissions({ catalog });
  const db: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const auth = betterAuth({
    baseURL: BASE,
    secret: "a-test-secret-for-better-auth-at-least-32-chars",
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true },
    plugins: [admin(), permissions({ engine: perms, mapRole: { user: "member" } })],
    telemetry: { enabled: false },
  });
  return { perms, auth, db };
}

type Setup = ReturnType<typeof setup>;

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

async function signUp(auth: Setup["auth"], email: string, name: string) {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ email, password: "correct-horse-battery", name }),
    }),
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as { user: { id: string } };
  return { id: body.user.id, cookie: cookieOf(response) };
}

function call(auth: Setup["auth"], path: string, cookie?: string, body?: unknown) {
  const headers: Record<string, string> = { origin: BASE };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

describe("better-auth plugin, end to end", () => {
  let s: Setup;
  let adminUser: { id: string; cookie: string };
  let member: { id: string; cookie: string };

  beforeAll(async () => {
    s = setup();
    adminUser = await signUp(s.auth, "admin@example.com", "Admin");
    member = await signUp(s.auth, "member@example.com", "Member");
    const ctx = await s.auth.$context;
    await ctx.internalAdapter.updateUser(adminUser.id, { role: "admin" });
  });

  test("/permissions/me: role from the admin plugin (user → member), snapshot, canManage", async () => {
    const me = await call(s.auth, "/permissions/me", member.cookie);
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({
      subject: { id: member.id, role: "member", name: "Member", email: "member@example.com" },
      canManage: false,
      snapshot: {
        subject: { id: member.id, role: "member", roleSource: "provider" },
        permissions: [],
      },
    });
    const adminMe = (await (await call(s.auth, "/permissions/me", adminUser.cookie)).json()) as {
      subject: { role: string };
      canManage: boolean;
    };
    expect(adminMe.subject.role).toBe("admin");
    expect(adminMe.canManage).toBe(true);
  });

  test("401 without a session on every endpoint", async () => {
    for (const [path, body] of [
      ["/permissions/me", undefined],
      ["/permissions/check", { path: "post.read" }],
      ["/permissions/list", undefined],
      ["/permissions/grant", { subject: member.id, permission: "post:moderate" }],
      ["/permissions/revoke", { subject: member.id, permission: "post:moderate" }],
      ["/permissions/history", undefined],
    ] as const) {
      const response = await call(s.auth, path, undefined, body);
      expect(response.status, path).toBe(401);
    }
  });

  test("grant: 403 as member, 200 as admin, then check reflects it; revoke undoes it", async () => {
    const post = { id: "p1", authorId: "someone-else" };
    const check = async () =>
      (await (
        await call(s.auth, "/permissions/check", member.cookie, {
          path: "post.publish",
          data: post,
        })
      ).json()) as { allowed: boolean; role: string; reason: string };

    expect(await check()).toMatchObject({ allowed: false, role: "member" });

    const denied = await call(s.auth, "/permissions/grant", member.cookie, {
      subject: member.id,
      permission: "post:moderate",
    });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: "PERMISSIONS_FORBIDDEN" });

    const granted = await call(s.auth, "/permissions/grant", adminUser.cookie, {
      subject: member.id,
      permission: "post:moderate",
      reason: "moderator rota",
    });
    expect(granted.status).toBe(200);
    expect(await granted.json()).toMatchObject({
      created: true,
      grant: { subject: member.id, permission: "post:moderate", grantedBy: adminUser.id },
    });

    expect(await check()).toMatchObject({ allowed: true, role: "member", reason: "role-rule" });
    const me = (await (await call(s.auth, "/permissions/me", member.cookie)).json()) as {
      snapshot: { permissions: string[] };
    };
    expect(me.snapshot.permissions).toEqual(["post:moderate"]);

    const revoked = await call(s.auth, "/permissions/revoke", adminUser.cookie, {
      subject: member.id,
      permission: "post:moderate",
    });
    expect(await revoked.json()).toMatchObject({ removed: true });
    expect(await check()).toMatchObject({ allowed: false });
  });

  test("list and history: own for anyone, others for managers only", async () => {
    await call(s.auth, "/permissions/grant", adminUser.cookie, {
      subject: member.id,
      permission: "billing:refund",
    });
    const own = await call(s.auth, `/permissions/list?subject=${member.id}`, member.cookie);
    expect(own.status).toBe(200);
    expect(((await own.json()) as { grants: { permission: string }[] }).grants).toEqual([
      expect.objectContaining({ permission: "billing:refund" }),
    ]);
    expect((await call(s.auth, "/permissions/list", member.cookie)).status).toBe(403);
    expect(
      (await call(s.auth, `/permissions/list?subject=${adminUser.id}`, member.cookie)).status,
    ).toBe(403);
    expect((await call(s.auth, "/permissions/list", adminUser.cookie)).status).toBe(200);

    const history = await call(
      s.auth,
      `/permissions/history?subject=${member.id}&limit=2`,
      member.cookie,
    );
    expect(history.status).toBe(200);
    const page = (await history.json()) as {
      entries: { type: string }[];
      nextCursor: string | null;
    };
    expect(page.entries).toHaveLength(2);
    expect(page.entries[0]).toMatchObject({ type: "grant", actor: adminUser.id });
    expect((await call(s.auth, "/permissions/history", member.cookie)).status).toBe(403);
  });

  test("validation and engine errors are typed", async () => {
    const unknown = await call(s.auth, "/permissions/grant", adminUser.cookie, {
      subject: member.id,
      permission: "nope:nope",
    });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ code: "PERMISSIONS_UNKNOWN_PERMISSION" });
    const invalid = await call(s.auth, "/permissions/grant", adminUser.cookie, { subject: "" });
    expect(invalid.status).toBe(400);
    const badLimit = await call(s.auth, "/permissions/history?limit=0", adminUser.cookie);
    expect(badLimit.status).toBe(400);
  });

  test("check another subject: managers only", async () => {
    const asAdmin = await call(s.auth, "/permissions/check", adminUser.cookie, {
      path: "post.delete",
      subject: member.id,
    });
    expect(await asAdmin.json()).toMatchObject({
      allowed: false,
      subject: member.id,
      role: "member",
    });
    const asMember = await call(s.auth, "/permissions/check", member.cookie, {
      path: "post.delete",
      subject: adminUser.id,
    });
    expect(asMember.status).toBe(403);
  });

  test("server API (auth.api.*) with headers works too", async () => {
    const headers = new Headers({ cookie: adminUser.cookie });
    const result = await s.auth.api.checkPermission({ headers, body: { path: "post.delete" } });
    expect(result).toMatchObject({ allowed: true, role: "admin" });
    const me = await s.auth.api.getPermissions({ headers });
    expect(me.canManage).toBe(true);
  });

  test("betterAuthProvider + toKitAuth over the same instance (panel / router)", async () => {
    const { auth, authorization } = toKitAuth(
      betterAuthProvider(s.auth, { mapRole: { user: "member" } }),
      s.perms,
    );
    const request = new Request(`${BASE}/admin`, { headers: { cookie: adminUser.cookie } });
    const principal = await auth.authenticate(request);
    expect(principal).toMatchObject({ id: adminUser.id, roles: ["admin"] });
    expect(
      await authorization.authorize({ principal, action: "grants:write", resource: {}, request }),
    ).toBe(true);
    const memberRequest = new Request(`${BASE}/admin`, { headers: { cookie: member.cookie } });
    const memberPrincipal = await auth.authenticate(memberRequest);
    expect(memberPrincipal?.roles).toEqual(["member"]);
    expect(
      await authorization.authorize({
        principal: memberPrincipal,
        action: "grants:write",
        resource: {},
        request: memberRequest,
      }),
    ).toBe(false);
    expect(await auth.authenticate(new Request(`${BASE}/admin`))).toBeNull();
  });

  test("the client plugin talks to the server plugin", async () => {
    const clientFor = (cookie: string) =>
      createAuthClient({
        baseURL: BASE,
        plugins: [permissionsClient<typeof s.perms>()],
        fetchOptions: {
          customFetchImpl: async (input, init) => {
            const request = new Request(input, init);
            request.headers.set("cookie", cookie);
            request.headers.set("origin", BASE);
            return s.auth.handler(request);
          },
        },
      });
    const adminClient = clientFor(adminUser.cookie);
    const memberClient = clientFor(member.cookie);

    const me = await memberClient.permissions.me();
    expect(me.data?.subject.role).toBe("member");

    const granted = await adminClient.permissions.grant({
      subject: member.id,
      permission: "post:moderate",
    });
    expect(granted.error).toBeNull();
    expect(granted.data?.grant.permission).toBe("post:moderate");

    const check = await memberClient.permissions.check({
      path: "post.publish",
      data: { id: "p2", authorId: "x" },
    });
    expect(check.data?.allowed).toBe(true);

    const forbidden = await memberClient.permissions.revoke({
      subject: member.id,
      permission: "post:moderate",
    });
    expect(forbidden.error?.status).toBe(403);
    expect(forbidden.error?.code).toBe("PERMISSIONS_FORBIDDEN");

    const list = await adminClient.permissions.list({ query: { subject: member.id } });
    expect(list.data?.grants.map((g) => g.permission).sort()).toEqual([
      "billing:refund",
      "post:moderate",
    ]);
    const history = await memberClient.permissions.history({ query: { subject: member.id } });
    expect(history.data?.entries.length).toBeGreaterThan(0);
  });
});

describe("better-auth plugin: /permissions/relation (ReBAC)", () => {
  test("checks the caller (user:{id}) with the path; 400 on an unknown relation; 401 without a session", async () => {
    const { perms } = createTestPermissions({ catalog: rebacCatalog });
    const auth = betterAuth({
      baseURL: BASE,
      secret: "a-test-secret-for-better-auth-at-least-32-chars",
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      emailAndPassword: { enabled: true },
      plugins: [admin(), permissions({ engine: perms, mapRole: { user: "member" } })],
      telemetry: { enabled: false },
    });
    const ana = await signUp(auth as never, "ana@example.com", "Ana");
    await perms.writeRelationship({
      object: "doc:1",
      relation: "viewer",
      subject: `user:${ana.id}`,
    });
    const allowed = await call(auth as never, "/permissions/relation", ana.cookie, {
      relation: "viewer",
      object: "doc:1",
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({
      allowed: true,
      path: ["doc:1#viewer", `user:${ana.id}`],
    });
    const denied = await call(auth as never, "/permissions/relation", ana.cookie, {
      relation: "editor",
      object: "doc:1",
    });
    expect(((await denied.json()) as { allowed: boolean }).allowed).toBe(false);
    const bad = await call(auth as never, "/permissions/relation", ana.cookie, {
      relation: "nope",
      object: "doc:1",
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { code: string }).code).toBe("PERMISSIONS_INVALID_RELATION");
    const anonymous = await call(auth as never, "/permissions/relation", undefined, {
      relation: "viewer",
      object: "doc:1",
    });
    expect(anonymous.status).toBe(401);
  });
});

describe("better-auth: external roles (ADR 0014)", () => {
  test("an admin-plugin admin shows as admin in GET /api/subjects/:id via lookupSubject", async () => {
    // The engine is built before the auth instance (the plugin needs it): wire the lookup lazily.
    let provider: ReturnType<typeof betterAuthProvider> | undefined;
    const { perms } = createTestPermissions({
      catalog,
      roleSource: "external",
      lookupSubject: (id) => provider!.lookupSubject(id),
    });
    const auth = betterAuth({
      baseURL: BASE,
      secret: "a-test-secret-for-better-auth-at-least-32-chars",
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      emailAndPassword: { enabled: true },
      plugins: [admin(), permissions({ engine: perms, mapRole: { user: "member" } })],
      telemetry: { enabled: false },
    });
    provider = betterAuthProvider(auth, { mapRole: { user: "member" } });
    const boss = await signUp(auth as never, "boss@example.com", "Boss");
    const ana = await signUp(auth as never, "ana@example.com", "Ana");
    await (await auth.$context).internalAdapter.updateUser(boss.id, { role: "admin" });
    await perms.grant({ subject: boss.id, permission: "post:moderate" });
    await perms.grant({ subject: ana.id, permission: "post:moderate" });

    const panel = createFetchHandler({ permissions: perms, provider, uiDir: "/no/such/ui" });
    const get = (path: string, cookie = ana.cookie) =>
      panel.fetch(new Request(`${BASE}${path}`, { headers: { cookie } }));
    // The admin's subject, read by the admin (a manager) through the panel.
    const detail = await get(`/api/subjects/${boss.id}`, boss.cookie);
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      id: boss.id,
      role: null,
      effectiveRole: "admin",
      roleSource: "provider",
      permissions: ["post:moderate"],
    });
    const list = (await (await get("/api/subjects", boss.cookie)).json()) as {
      subjects: { id: string; effectiveRole: string; roleSource: string; email?: string }[];
    };
    expect(list.subjects.map((x) => [x.email, x.effectiveRole, x.roleSource]).sort()).toEqual([
      ["ana@example.com", "member", "provider"],
      ["boss@example.com", "admin", "provider"],
    ]);
    // The member may not use the panel; the admin may not set roles here.
    expect((await get(`/api/subjects/${boss.id}`)).status).toBe(403);
    const put = await panel.fetch(
      new Request(`${BASE}/api/subjects/${ana.id}`, {
        method: "PUT",
        headers: { cookie: boss.cookie, "content-type": "application/json" },
        body: JSON.stringify({ role: "admin" }),
      }),
    );
    expect(put.status).toBe(409);
    expect(((await put.json()) as { code: string }).code).toBe("ROLES_EXTERNAL");
    // Checks by id see the provider's role too.
    expect(await perms.check(boss.id, "post.delete")).toMatchObject({
      allowed: true,
      roleSource: "provider",
    });
  });

  test("the documented cycle: externalRoles(betterAuthProvider(() => auth)) before betterAuth({ plugins: [permissions({ engine })] })", async () => {
    // Engine first: the auth instance doesn't exist yet, so the provider takes a getter.
    const provider = betterAuthProvider(() => auth, { mapRole: { user: "member" } });
    const { perms } = createTestPermissions({ catalog, ...externalRoles(provider) });
    const auth = betterAuth({
      baseURL: BASE,
      secret: "a-test-secret-for-better-auth-at-least-32-chars",
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      emailAndPassword: { enabled: true },
      plugins: [admin(), permissions({ engine: perms, mapRole: { user: "member" } })],
      telemetry: { enabled: false },
    });
    const boss = await signUp(auth as never, "boss@example.com", "Boss");
    const ana = await signUp(auth as never, "ana@example.com", "Ana");
    await (await auth.$context).internalAdapter.updateUser(boss.id, { role: "admin" });

    // Checks by id resolve the provider role through the lazily resolved auth.
    expect(await perms.check(boss.id, "post.delete")).toMatchObject({
      allowed: true,
      role: "admin",
      roleSource: "provider",
    });
    expect(await perms.check(ana.id, "post.delete")).toMatchObject({
      allowed: false,
      role: "member",
      roleSource: "provider",
    });
    // The plugin's own endpoints (session) and the panel (provider) agree.
    const me = (await (await call(auth as never, "/permissions/me", boss.cookie)).json()) as {
      snapshot: { subject: { role: string } };
    };
    expect(me.snapshot.subject.role).toBe("admin");
    const panel = createFetchHandler({ permissions: perms, provider, uiDir: "/no/such/ui" });
    const detail = await panel.fetch(
      new Request(`${BASE}/api/subjects/${ana.id}`, { headers: { cookie: boss.cookie } }),
    );
    expect(await detail.json()).toMatchObject({ effectiveRole: "member", roleSource: "provider" });
    await expect(perms.setRole({ subject: ana.id, role: "admin" })).rejects.toThrow(
      /managed by the auth provider/,
    );
  });

  test("a getter used before auth exists fails with a clear error", async () => {
    const notYet = (): Parameters<typeof betterAuthProvider>[0] | undefined => undefined;
    const provider = betterAuthProvider(() => notYet() as never);
    await expect(provider.lookupSubject("u1")).rejects.toThrow(/no betterAuth\(\) instance yet/);
  });
});
