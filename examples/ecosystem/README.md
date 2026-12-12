# The xtandard ecosystem × @xtandard/permissions

How permissions sits next to its siblings (ADR 0011), with in-memory fakes of the sibling packages
so nothing extra is installed ([`src/fakes.ts`](./src/fakes.ts)).

## What's here

1. **Entitlements × permissions.** What the plan pays for comes from `@xtandard/entitlements`; who
   you are from here. Rules stay synchronous, so the entitlement is loaded first and passed as the
   rules' `ctx` ([`src/catalog.ts`](./src/catalog.ts): `exportPdf: ctx.plan.pdfExport &&
hasPermission(permissions, "report:export")`):

   ```ts
   const plan = await ent.check(org, "export_pdf");
   const ability = await perms.ability(user, { ctx: { plan: { pdfExport: plan.allowed } } });
   ability.can("report.exportPdf");
   ```

   The same in a guard: `requirePermission(perms, "report.exportPdf", { ctx, onDenied })`, where
   `onDenied` answers `402` + `unlockedBy` when the plan is the reason and `403` otherwise.

2. **Bridges.** `auditHooks(audit, { tenant })` (`@xtandard/permissions/bridges/audit`) and
   `webhooksHooks(webhooks, { application })` (`…/bridges/webhooks`) turn every committed grant,
   revoke and role change into `@xtandard/audit` events and `@xtandard/webhooks` messages
   (`permissions.granted`, `.revoked`, `.role_changed`; register `PERMISSIONS_EVENT_TYPES` first).
   A re-grant fires nothing; a failing audit log is reported to `onHookError` and never undoes the
   write.

3. **Authorizing another xtandard panel** with this catalog: `permissionsAuthorization(perms, {
"endpoint:read": "integrations.view", "endpoint:write": "integrations.manage" })` is a kit
   `AuthorizationProvider` to pass to, e.g., the webhooks panel; unmapped actions are denied.

## Run it

```bash
bun run examples:ecosystem --demo   # from the repo root; exits 0
```

With the real packages: `createEntitlements(…)` for `ent`, `createAuditCore(…)` for `audit`,
`createWebhooksCore(…)` for `webhooks` — the shapes in [`src/fakes.ts`](./src/fakes.ts) are the parts
used. A strict audit log needs the bridge's actions in its catalog:
`defineActions({ ...myActions, ...PERMISSIONS_AUDIT_ACTIONS })`.
