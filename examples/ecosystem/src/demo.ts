/**
 * The xtandard family around permissions (ADR 0011), with in-memory fakes of
 * the sibling packages (see fakes.ts):
 *
 * 1. **Entitlements × permissions** — what the plan pays for comes from
 *    `@xtandard/entitlements`, who you are from here. Load the entitlement
 *    first and pass it to the synchronous rules as `ctx` — in the engine, and
 *    in a `requirePermission` guard (`ctx` + `onDenied` → 402 vs 403).
 * 2. **Bridges** — `auditHooks` / `webhooksHooks` turn grants, revokes and
 *    role changes into `@xtandard/audit` events and `@xtandard/webhooks`
 *    messages (`permissions.granted`, `.revoked`, `.role_changed`).
 * 3. **Other panels** — `permissionsAuthorization` authorizes another xtandard
 *    panel (here a webhooks panel's actions) with this catalog.
 *
 *   bun run demo     # or, from the repo root: bun run examples:ecosystem --demo
 */
import { createPermissions } from "@xtandard/permissions";
import { permissionsAuthorization } from "@xtandard/permissions/authorization/permissions";
import { requirePermission } from "@xtandard/permissions/bun";
import { auditHooks } from "@xtandard/permissions/bridges/audit";
import { PERMISSIONS_EVENT_TYPES, webhooksHooks } from "@xtandard/permissions/bridges/webhooks";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { call, equal, info, ok, runDemo, step } from "../../shared/demo-kit.ts";
import { catalog, type Ctx } from "./catalog.ts";
import { fakeAudit, fakeEntitlements, fakeWebhooks } from "./fakes.ts";

/** Which organization each user belongs to (your app's data). */
const ORG_OF: Record<string, string> = {
  usr_ada: "org_acme",
  usr_chen: "org_acme",
  usr_free: "org_free",
};

runDemo("The xtandard ecosystem × @xtandard/permissions", async () => {
  const ent = fakeEntitlements({ org_acme: "pro", org_free: "free" });
  const audit = fakeAudit();
  const webhooks = fakeWebhooks();
  // The webhooks catalog only accepts known event types: register ours once.
  for (const type of PERMISSIONS_EVENT_TYPES) await webhooks.upsertEventType(type);

  const hookErrors: string[] = [];
  const perms = createPermissions({
    catalog,
    storage: createMemoryStorage(),
    hooks: [
      auditHooks(audit, { tenant: "acme" }),
      webhooksHooks(webhooks, { application: "acme-app" }),
    ],
    // `after` hooks never undo a write: their errors land here.
    onHookError: (error) => void hookErrors.push((error as Error).message),
  });

  /** Load the entitlement first; the rules then read it synchronously. */
  const factsFor = async (userId: string): Promise<{ ctx: Ctx }> => {
    const plan = await ent.check(ORG_OF[userId] ?? "", "export_pdf");
    return { ctx: { plan: { pdfExport: plan.allowed } } };
  };

  step("Entitlements × permissions: the plan AND the role / grant decide");
  await perms.grant({ subject: "usr_chen", permission: "report:export", actor: "usr_ada" });
  await perms.grant({ subject: "usr_free", permission: "report:export", actor: "usr_ada" });
  const chen = await perms.ability("usr_chen", await factsFor("usr_chen"));
  equal(chen.can("report.exportPdf"), true, "Chen: Pro plan + granted report:export");
  const free = await perms.ability("usr_free", await factsFor("usr_free"));
  equal(free.can("report.exportPdf"), false, "a Free-plan member with the grant: the plan says no");
  const ada = await perms.check(
    { id: "usr_ada", role: "admin" },
    "report.exportPdf",
    undefined,
    await factsFor("usr_ada"),
  );
  equal([ada.allowed, ada.role], [true, "admin"], "Ada (admin) on Pro: no grant needed");
  const why = free.check("report.exportPdf");
  equal([why.reason, why.role], ["denied-by-rule", "member"], "the decision, with its reason");
  equal(
    why.explanation.permissions,
    ["report:export"],
    "…though the rule saw the grant (the plan decided)",
  );

  step("The same in a guard: `ctx` loads the plan, `onDenied` answers 402 when the plan is why");
  const userOf = (req: Request) => req.headers.get("x-user-id");
  const canExport = requirePermission(perms, "report.exportPdf", {
    subject: (req) => userOf(req),
    ctx: async (req) => (await factsFor(userOf(req) ?? "")).ctx,
    onDenied: async (denial, req) => {
      const plan = await ent.check(ORG_OF[userOf(req) ?? ""] ?? "", "export_pdf");
      return plan.allowed
        ? Response.json(denial.body, { status: denial.status })
        : Response.json(
            { error: "Upgrade to export PDFs", unlockedBy: plan.unlockedBy },
            { status: 402 },
          );
    },
  })(async () => Response.json({ ok: true, url: "/exports/report.pdf" }));
  const headers = (user: string) => ({ headers: { "x-user-id": user } });
  equal(
    (await call(canExport, "POST", "/api/reports/export", headers("usr_chen"))).status,
    200,
    "Chen → 200",
  );
  const upgrade = await call<{ unlockedBy: string[] }>(
    canExport,
    "POST",
    "/api/reports/export",
    headers("usr_free"),
  );
  equal([upgrade.status, upgrade.body.unlockedBy], [402, ["pro"]], "Free plan → 402 + unlockedBy");
  await perms.revoke({ subject: "usr_chen", permission: "report:export", actor: "usr_ada" });
  equal(
    (await call(canExport, "POST", "/api/reports/export", headers("usr_chen"))).status,
    403,
    "Chen without the grant → 403 (the plan is fine, the permission is not)",
  );

  step("Bridges: every committed change → an audit event and a webhook");
  equal(
    audit.events.map((e) => `${e.action} ${e.targets?.map((t) => t.id).join(" ")}`),
    [
      "permissions.granted usr_chen report:export",
      "permissions.granted usr_free report:export",
      "permissions.revoked usr_chen report:export",
    ],
    "audit.record(…) per grant / revoke, the subject and permission as targets",
  );
  ok(
    audit.events.every((e) => e.tenant === "acme" && e.actor?.id === "usr_ada"),
    "tenant and actor on every event",
  );
  await perms.setRole({
    subject: "usr_chen",
    role: "admin",
    actor: "usr_ada",
    reason: "Team lead",
  });
  equal(
    audit.events.at(-1)?.description,
    "Role set to admin",
    "role changes too (permissions.role_changed)",
  );
  equal(
    webhooks.messages.map((m) => m.eventType),
    [
      "permissions.granted",
      "permissions.granted",
      "permissions.revoked",
      "permissions.role_changed",
    ],
    'webhooks.publish("acme-app", …) for the same four changes',
  );
  ok(
    webhooks.messages.every((m) => m.idempotencyKey),
    "each with an idempotency key",
  );
  await perms.grant({ subject: "usr_free", permission: "report:export", actor: "usr_ada" });
  equal(webhooks.messages.length, 4, "a re-grant is a no-op: no hook, no webhook");
  audit.fail = true;
  const { created } = await perms.grant({
    subject: "usr_ada",
    permission: "report:export",
    actor: "usr_ada",
  });
  equal(
    [created, hookErrors],
    [true, ["audit log unavailable"]],
    "a failing audit log never undoes the grant",
  );

  step("Authorize another xtandard panel (here: webhooks) with this catalog");
  // Pass it as `authorization` to that panel, with the same `auth` your app uses.
  type WebhooksAction = "endpoint:read" | "endpoint:write" | "endpoint:delete";
  const authorization = permissionsAuthorization<WebhooksAction>(
    perms,
    { "endpoint:read": "integrations.view", "endpoint:write": "integrations.manage" },
    { ctx: () => ({ plan: { pdfExport: false } }) satisfies Ctx },
  );
  const request = new Request("http://localhost/webhooks/api/endpoints");
  const may = (id: string, action: WebhooksAction) =>
    authorization.authorize({ principal: { id, roles: [] }, action, resource: {}, request });
  equal(await may("usr_free", "endpoint:read"), true, "a member reads the webhooks panel");
  equal(await may("usr_free", "endpoint:write"), false, "…but cannot change endpoints");
  equal(await may("usr_chen", "endpoint:write"), true, "Chen (stored role: admin) can");
  equal(await may("usr_chen", "endpoint:delete"), false, "an unmapped action is denied");

  await perms.close();
});
