/**
 * The end-to-end scenario every framework example's demo runs against its own
 * app — the same routes (see page.ts), so the adapters are shown to behave
 * identically: the panel only opens for managers, the ownership rule decides
 * `post.publish`, an assignable permission granted in the panel opens
 * `billing.refund` (and revoking it closes it again), and every change lands
 * in the history with the admin as actor.
 */
import { call, equal, ok, step, type FetchHandler } from "./demo-kit.ts";
import { as } from "./users.ts";

/** A decision as the guards and the API return it. */
interface Decision {
  allowed: boolean;
  path: string;
  subject: string | null;
  role: string;
  reason: string;
  code?: string;
}

/** Run the scenario against `app` (anything answering web Requests). */
export async function runAdapterScenario(
  app: FetchHandler,
  panelPath = "/permissions",
): Promise<void> {
  const api = `${panelPath}/api`;

  step("The panel is mounted, and only managers (admin) may use it");
  equal((await call(app, "GET", `${panelPath}/healthcheck`)).status, 200, "healthcheck");
  const catalog = await call<{ roles: Array<{ key: string }> }>(
    app,
    "GET",
    `${api}/catalog`,
    as("usr_ada"),
  );
  equal(
    catalog.body.roles.map((r) => r.key),
    ["guest", "member", "editor", "admin"],
    "GET /api/catalog as the admin",
  );
  equal((await call(app, "GET", `${api}/catalog`, as("usr_chen"))).status, 403, "a member → 403");
  equal((await call(app, "GET", `${api}/catalog`)).status, 401, "no session → 401");

  step("A data rule: members publish their own posts");
  const own = await call<Decision>(app, "POST", "/api/posts/p_chen/publish", as("usr_chen"));
  equal([own.status, own.body.reason], [200, "role-rule"], "Chen publishes p_chen (an own post)");
  const other = await call<Decision>(app, "POST", "/api/posts/p_dana/publish", as("usr_chen"));
  equal(
    [other.status, other.body.code, other.body.reason],
    [403, "FORBIDDEN", "denied-by-rule"],
    "Chen publishes p_dana → 403",
  );
  const guest = await call<Decision>(app, "POST", "/api/posts/p_chen/publish");
  equal([guest.status, guest.body.code], [401, "NO_SUBJECT"], "no session → 401");
  const editor = await call<Decision>(app, "POST", "/api/posts/p_dana/publish", as("usr_bruno"));
  equal(
    [editor.status, editor.body.role],
    [200, "editor"],
    "Bruno (stored role: editor) publishes anyone's post",
  );
  const moderator = await call(app, "POST", "/api/posts/p_chen/publish", as("usr_dana"));
  equal(moderator.status, 200, "Dana (granted post:moderate) publishes Chen's post");

  step("An assignable permission: billing:refund");
  equal((await call(app, "POST", "/api/refunds", as("usr_emil"))).status, 200, "Emil (granted)");
  equal((await call(app, "POST", "/api/refunds", as("usr_chen"))).status, 403, "Chen → 403");

  step("The admin grants Chen billing:refund in the panel");
  const grant = { subject: "usr_chen", permission: "billing:refund", reason: "Refund rota" };
  const created = await call<{ created: boolean; grant: { grantedBy: string } }>(
    app,
    "POST",
    `${api}/grants`,
    { ...as("usr_ada"), body: grant },
  );
  equal(
    [created.status, created.body.grant.grantedBy],
    [201, "usr_ada"],
    "POST /api/grants → 201, grantedBy the admin",
  );
  const again = await call<{ created: boolean }>(app, "POST", `${api}/grants`, {
    ...as("usr_ada"),
    body: grant,
  });
  equal([again.status, again.body.created], [200, false], "granting again is idempotent");
  const self = await call(app, "POST", `${api}/grants`, {
    ...as("usr_chen"),
    body: { subject: "usr_chen", permission: "post:moderate" },
  });
  equal(self.status, 403, "a member cannot grant (not a manager role)");
  equal((await call(app, "POST", "/api/refunds", as("usr_chen"))).status, 200, "Chen refunds now");

  step("The caller's snapshot (what <PermissionsProvider> hydrates from)");
  const me = await call<{ subject: { id: string; role: string }; permissions: string[] }>(
    app,
    "GET",
    `${api}/me`,
    as("usr_chen"),
  );
  equal(
    [me.body.subject.role, me.body.permissions],
    ["member", ["billing:refund"]],
    "GET /api/me as Chen",
  );

  step("Revoking closes it again; the history keeps both, with the actor");
  const revoked = await call<{ removed: boolean }>(
    app,
    "DELETE",
    `${api}/grants/usr_chen/${encodeURIComponent("billing:refund")}`,
    { ...as("usr_ada"), body: { reason: "Rota over" } },
  );
  equal(revoked.body.removed, true, "DELETE /api/grants/usr_chen/billing:refund");
  equal((await call(app, "POST", "/api/refunds", as("usr_chen"))).status, 403, "Chen → 403");
  const history = await call<{ entries: Array<{ type: string; actor: string | null }> }>(
    app,
    "GET",
    `${api}/history?subject=usr_chen`,
    as("usr_ada"),
  );
  equal(
    history.body.entries.map((e) => `${e.type} by ${e.actor}`),
    ["revoke by usr_ada", "grant by usr_ada"],
    "GET /api/history?subject=usr_chen (newest first)",
  );
  ok(history.status === 200, "history readable by the admin");
}
