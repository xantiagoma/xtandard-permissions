/**
 * Non-interactive demo: a real better-auth instance in-process. Sign up two
 * users, make one a better-auth admin, then — through better-auth's client
 * with the permissions **client plugin** — check as the member, grant as the
 * admin, and check again; the panel and a guarded route read the same
 * session, and the panel shows better-auth's roles read-only (external role
 * source). Exits 0 when every step holds.
 *
 *   bun run demo     # or, from the repo root: bun run examples:better-auth --demo
 */
import { createAuthClient } from "better-auth/client";
import { permissionsClient } from "@xtandard/permissions/better-auth/client";
import { call, equal, ok, runDemo, step } from "../../shared/demo-kit.ts";
import { createApp, type App } from "./app.ts";
import { PASSWORD, seed } from "./seed.ts";

const BASE = "http://localhost:3000";

/** A better-auth client over `app.fetch` with its own cookie jar (one browser). */
function browser(app: App) {
  const jar = new Map<string, string>();
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const client = createAuthClient({
    baseURL: BASE,
    plugins: [permissionsClient<App["perms"]>()],
    fetchOptions: {
      customFetchImpl: async (input, init) => {
        const request = new Request(input, init);
        request.headers.set("origin", BASE);
        if (jar.size) request.headers.set("cookie", cookie());
        const response = await app.fetch(request);
        for (const c of response.headers.getSetCookie()) {
          const [pair] = c.split(";");
          const eq = pair!.indexOf("=");
          jar.set(pair!.slice(0, eq), pair!.slice(eq + 1));
        }
        return response;
      },
    },
  });
  return { client, headers: () => ({ cookie: cookie() }) };
}

runDemo("better-auth × @xtandard/permissions", async () => {
  const app = createApp({ baseURL: BASE });
  const { ada, chen } = await seed(app, BASE);
  const adaPost = app.posts.get("p_ada")!;
  const chenPost = app.posts.get("p_chen")!;

  step("Sign in with better-auth (email + password)");
  const asAda = browser(app);
  const asChen = browser(app);
  equal(
    (await asAda.client.signIn.email({ email: "ada@example.com", password: PASSWORD })).error,
    null,
    "Ada signed in",
  );
  equal(
    (await asChen.client.signIn.email({ email: "chen@example.com", password: PASSWORD })).error,
    null,
    "Chen signed in",
  );

  step("authClient.permissions.me(): the role comes from the admin plugin (user → member)");
  const me = await asChen.client.permissions.me();
  equal(
    [me.data?.subject.role, me.data?.canManage],
    ["member", false],
    "Chen: member, not a manager",
  );
  const adminMe = await asAda.client.permissions.me();
  equal(
    [adminMe.data?.subject.role, adminMe.data?.canManage],
    ["admin", true],
    "Ada: admin, manager",
  );

  step("Check as the member: own post yes, someone else's no");
  const own = await asChen.client.permissions.check({ path: "post.publish", data: chenPost });
  equal([own.data?.allowed, own.data?.reason], [true, "role-rule"], "publish p_chen");
  const other = await asChen.client.permissions.check({ path: "post.publish", data: adaPost });
  equal([other.data?.allowed, other.data?.reason], [false, "denied-by-rule"], "publish p_ada");
  const self = await asChen.client.permissions.grant({
    subject: chen,
    permission: "post:moderate",
  });
  equal(
    [self.error?.status, self.error?.code],
    [403, "PERMISSIONS_FORBIDDEN"],
    "a member cannot grant",
  );

  step("Grant as the admin; check again as the member");
  const grant = await asAda.client.permissions.grant({
    subject: chen,
    permission: "post:moderate",
    reason: "Moderator rota",
  });
  equal(
    [grant.data?.created, grant.data?.grant.grantedBy === ada],
    [true, true],
    "authClient.permissions.grant() — created, grantedBy Ada",
  );
  const after = await asChen.client.permissions.check({ path: "post.publish", data: adaPost });
  equal(after.data?.allowed, true, "Chen may now publish Ada's post");

  step("The same session protects the panel and your own routes");
  const guarded = await call(app.fetch, "POST", "/api/posts/p_ada/publish", {
    headers: asChen.headers(),
  });
  equal(guarded.status, 200, "POST /api/posts/p_ada/publish as Chen (requirePermission)");
  equal(
    (await call(app.fetch, "POST", "/api/posts/p_ada/publish")).status,
    401,
    "no session → 401",
  );
  const panelAsAda = await call<{ subjects: Array<{ id: string }> }>(
    app.fetch,
    "GET",
    "/permissions/api/subjects",
    {
      headers: asAda.headers(),
    },
  );
  equal(panelAsAda.status, 200, "the panel's API as Ada (admin)");
  ok(
    panelAsAda.body.subjects.some((s) => s.id === chen),
    "Chen is listed, with the grant",
  );
  equal(
    (await call(app.fetch, "GET", "/permissions/api/subjects", { headers: asChen.headers() }))
      .status,
    403,
    "the panel's API as Chen → 403",
  );

  step("better-auth owns the roles: the panel reads them by id and can't change them");
  const adaInPanel = await call<{ effectiveRole: string; roleSource: string }>(
    app.fetch,
    "GET",
    `/permissions/api/subjects/${ada}`,
    { headers: asAda.headers() },
  );
  equal(
    [adaInPanel.body.effectiveRole, adaInPanel.body.roleSource],
    ["admin", "provider"],
    "GET /permissions/api/subjects/:ada → admin, from better-auth (lookupSubject)",
  );
  const makeAdmin = await call<{ code: string }>(
    app.fetch,
    "PUT",
    `/permissions/api/subjects/${chen}`,
    { headers: asAda.headers(), body: { role: "admin" } },
  );
  equal(
    [makeAdmin.status, makeAdmin.body.code],
    [409, "ROLES_EXTERNAL"],
    "PUT a role in the panel → 409 (change it with the admin plugin instead)",
  );
  const byId = await app.perms.check(chen, "post.delete", adaPost);
  equal(
    [byId.role, byId.roleSource, byId.allowed],
    ["member", "provider", true],
    "perms.check(chenId, …) → member (better-auth's user), allowed by the grant",
  );

  step("Server-side: auth.api.* with the request headers");
  const server = await app.auth.api.checkPermission({
    headers: new Headers(asChen.headers()),
    body: { path: "post.delete", data: adaPost },
  });
  equal(server.allowed, true, "auth.api.checkPermission (post:moderate → delete)");

  step("Revoke as the admin; the history names who did it");
  const revoked = await asAda.client.permissions.revoke({
    subject: chen,
    permission: "post:moderate",
  });
  equal(revoked.data?.removed, true, "authClient.permissions.revoke()");
  equal(
    (await asChen.client.permissions.check({ path: "post.publish", data: adaPost })).data?.allowed,
    false,
    "Chen is back to own posts only",
  );
  const history = await asChen.client.permissions.history({ query: { subject: chen } });
  equal(
    history.data?.entries.map((e) => `${e.type} by ${e.actor === ada ? "Ada" : e.actor}`),
    ["revoke by Ada", "grant by Ada"],
    "authClient.permissions.history() (own history)",
  );

  await app.perms.close();
});
