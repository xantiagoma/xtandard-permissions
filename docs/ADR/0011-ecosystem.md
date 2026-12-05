# ADR 0011 — Ecosystem bridges

**Status:** Accepted

## Decision

- `bridges/audit` and `bridges/webhooks` turn the engine's `after` hooks (`grant`, `revoke`,
  `role`) into `@xtandard/audit` events and `@xtandard/webhooks` messages, with structural types (no
  runtime import), mirroring entitlements' bridges. Event types: `permissions.granted`,
  `permissions.revoked`, `permissions.role_changed`.
- **Entitlements vs permissions:** what depends on the purchased plan goes to
  `@xtandard/entitlements`; what depends on who you are and the resource goes here. They combine by
  loading the entitlement decision first and passing it as `ctx` (rules stay synchronous):
  `ability = perms.ability(subject, { ctx: { plan: await ent.check(org, "export_pdf") } })`.
- **Product panels:** a host can authorize any xtandard panel with its catalog through the kit's
  `delegatedAuthorization`, via `permissionsAuthorization(perms, map)` which maps a panel action to a
  permission path. Documented with an example.
