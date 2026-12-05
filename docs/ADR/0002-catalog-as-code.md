# ADR 0002 — Catalog as code

**Status:** Accepted

## Context

A permissions system needs three things to be typed and shared between server and browser: the
roles, the permissions an admin may assign to someone, and what each role may do. The origin
implementation wrote the assignable list twice (once for the rules, once for the grant endpoint),
typed permissions as `string`, and treated "the first non-guest role" as the default for unknown
role values, which is only safe if roles happen to be ordered least → most privileged.

## Decision

`definePermissions<TDefinition, TCtx>()({ roles, guestRole, defaultRole, assignable, rules, managerRoles,
labels, directGrants })` in `src/catalog.ts`. It calls `defineAuthorization` from
`@xtandard/lib/policy/permix` (which owns role parsing, the assignable list, sync-only rule helpers,
`createAbility` and `explain`) and adds only what the product needs on top: `managerRoles`,
human labels/descriptions for the panel, and the `directGrants` switch (ADR 0005). An existing
`Authorization` can be wrapped with `fromAuthorization(authorization, meta)`. The rule user type is
fixed to the product's `PermissionsSubject` (`{ id, role, name?, email?, attributes? }`) so the
engine can pass the effective role (ADR 0004).

- `roles` is a `const` tuple ordered **least → most privileged**; the order is a documented
  contract (used to pick a subject's effective role when a provider reports several).
- `guestRole` (no session) and `defaultRole` (signed in, unknown or missing role) are **explicit**
  options; nothing is inferred from position.
- `assignable` is the single `const` list of assignable permissions; `TPermission` is derived from
  it, so `grant({ permission: "typo" })` and `has("typo")` are type errors, and the engine validates
  it again at runtime (grant **and** revoke).
- `rules` maps each role to a **synchronous** rule factory evaluated with `@xtandard/lib/policy/permix`.
  The factory receives `{ user, role, permissions, ctx }` and the lib's sync-only helpers. Role
  lookup (in the lib) uses `Object.hasOwn`, never `in`.
- `managerRoles` is the default answer to "who may grant/revoke"; an auth provider can override it.

## Consequences

- One source of truth for types, runtime validation, the admin panel's catalog view and the CLI.
- Changing the catalog is a code change and a deploy, by design (the stored data is only grants,
  role assignments and history).
