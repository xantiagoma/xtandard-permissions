# Changelog

All notable changes to `@xtandard/permissions`. Versions follow ZeroVer (`0.x`); entries are
generated from conventional commits with `changelogen` (see [Releases](./docs/RELEASES.md)).

## v0.3.4

### 🔒 Security

- **panel:** CSRF check on every mutation, on by default (`@xtandard/kit` ^0.1.7). The panel had no
  CSRF defence: its router parses JSON whatever the `Content-Type`, so a cookie-session panel relied
  on `SameSite=Lax` alone and a cross-site `text/plain` or form post could grant permissions. Such a
  request (a `POST` a browser sends without a preflight, no bearer token) now gets
  `403 { code: "CSRF" }` unless it is same-origin, or its `Origin` is in `csrf.allowedOrigins` or
  allowed by the panel's `cors`. JSON, `PUT` / `PATCH` / `DELETE`, bearer / API-key and non-browser
  requests pass. New panel option `csrf: { allowedOrigins, enabled } | false` (type
  `PermissionsCsrfOptions`) on `createFetchHandler` and every adapter. The bundled UI and the React
  embed are rebuilt and send `X-Xtandard-Csrf: 1` on bodyless `POST`s, for cross-origin embeds whose
  CORS is in the host framework. See [HTTP_API.md](./docs/HTTP_API.md#csrf).

### 🚀 Enhancements

- **storage/drizzle:** `createDrizzleStorage({ run })` runs every operation through your runner, for
  row-level security (a transaction that sets the tenant first). See
  [STORAGE.md](./docs/STORAGE.md#drivers).
- **auth/delegated:** `authenticate(request, ctx, context)` receives the framework context the
  request arrived with (Elysia's with `derive`, Hono's `c`, Express's `req`), so a principal your
  framework resolved is reused. See
  [AUTH.md](./docs/AUTH.md#reusing-the-principal-your-framework-resolved).

## v0.3.3

### 🩹 Fixes

- **deps:** `@xtandard/lib` is `>=0.9.0 <1` (was `^0.9.0`, which under 0.x excludes 0.10). An app
  on a newer lib got a second copy, and the policy types (`RuleHelpers`, `AsyncRule`) of the two
  copies clashed, so its `definePermissions` catalog stopped type-checking. Package managers now
  dedupe to the app's copy.

### 🏡 Chore

- CI job `lib-latest`: typecheck, tests and the consumer test against the newest `@xtandard/lib`
  (the lockfile keeps testing 0.9.0). New consumer test `test/consumer/lib.ts`: an app's own lib
  policy helpers and types inside a catalog.

## v0.3.2

### 🩹 Fixes

- **elysia2:** an engine created from the root entry can be passed to the `/elysia2` API
  (`requirePermission`, `permissionsPanel`, `permissionsElysia`). `dist/types-elysia2` shipped its
  own copy of the engine types, so tsc failed with "not assignable" / "Two different types with this
  name exist". Built with `@xtandard/kit` ^0.1.5, whose `fix-elysia2-types` makes those declarations
  re-export the pack's.

### 🏡 Chore

- `@xtandard/kit` ^0.1.5. A consumer type test (`test/consumer/`, `bun run test:consumer`, its own CI
  job) passes a root-created engine into `/elysia2` against the built package.
- Type tests against `@xtandard/audit` 0.3.1 (devDependency, type-only): its core, its buffered
  recorder and anything typed as its `AuditRecorderLike` pass to `auditHooks`.

## v0.3.1

### 🩹 Fixes

- **bridges/audit:** changes made without an actor are recorded with `PERMISSIONS_SYSTEM_ACTOR`
  (`{ id: "system:permissions", type: "system" }`) by default. `@xtandard/audit` rejects events
  without an actor, so these were lost unless an audit context supplied one. Option
  `systemActor?: AuditActorLike | false` (`false`: leave it to the audit context), as in
  entitlements. The 0.3.0 `actor` option is a deprecated alias.
- **bridges/audit:** `AuditRecorderLike.record` takes `never`, so a core typed by its action catalog
  (`createAuditCore({ actions })`) can be passed to `auditHooks` (it was a type error).

### Migration

- If you rely on an audit context's actor for engine writes made without `actor`, pass
  `systemActor: false`.

## v0.3.0

The audit bridge ships its action catalog, so a strict `@xtandard/audit` log accepts the bridge's
events without copying their names by hand. Backwards compatible.

### 🚀 Enhancements

- **bridges/audit:** `PERMISSIONS_AUDIT_ACTIONS`: the five actions `auditHooks` records
  (`permissions.granted`, `.revoked`, `.role_changed`, `.relationship_written`,
  `.relationship_deleted`), each with a description, the `Permissions` group and its target types,
  structurally an `@xtandard/audit` `ActionSpec`. Use
  `defineActions({ ...myActions, ...PERMISSIONS_AUDIT_ACTIONS })`. `permissionsAuditActions(prefix)`
  builds it for a custom `actionPrefix`. Types `PermissionsAuditAction` and
  `PermissionsAuditActionSpec`.
- **bridges/audit:** `auditHooks(audit, { actor })`: the actor for changes made without one.
  `@xtandard/audit` requires an actor, so such changes were rejected unless an audit context
  supplied one.

### 📖 Documentation

- The audit examples call `createAuditCore` (they said `createAudit`, which `@xtandard/audit` does
  not export) and show the catalog spread.

### Migration

- If your audit log uses `defineActions`, replace the hand-copied `permissions.*` entries with
  `...PERMISSIONS_AUDIT_ACTIONS`.

## v0.2.1

### 🩹 Fixes

- **auth:** `betterAuthProvider` accepts a getter, `betterAuthProvider(() => auth)`, resolved only
  when a request or a lookup runs. The documented `externalRoles(betterAuthProvider(auth))` could
  not be used in the usual better-auth setup, where `auth` is built after the engine (the
  `permissions({ engine })` server plugin and `customSession` need it): engine ↔ auth was a cycle.
  Passing the instance still works. A getter called before `auth` exists throws a clear error.

### Migration

- If you wrote your own `lookupSubject` (reading the user table) to break the cycle, replace it with
  `...externalRoles(betterAuthProvider(() => auth, { mapRole }))`; see AUTH.md, "better-auth: the
  engine comes first".

## v0.2.0

Roles can be owned by the auth provider (ADR 0014). Backwards compatible for engine callers
(`roleSource` defaults to `"stored"`); see the migration notes for hand-built subject views.

### 🚀 Enhancements

- **engine:** `roleSource: "stored" | "external"` — who owns roles. `"external"` hands them to the
  auth provider: stored roles are ignored and `setRole()` throws the new `ExternalRolesError`
  (HTTP `409 ROLES_EXTERNAL`). `"stored"` (default) is the 0.1 behaviour (ADR 0014).
- **engine:** `lookupSubject(id)` — the provider's identity of a subject when a check or the panel
  only has its id; cached with the per-subject cache. Checks, `snapshot()`, `getSubject()` and
  `listSubjects()` report `roleSource: "stored" | "provider" | "default"` (and the subject views
  `effectiveRole`).
- **auth:** `PermissionsAuthProvider.lookupSubject?(id)`; `betterAuthProvider` implements it with
  `internalAdapter.findUserById`; `sessionProvider` / `jwtProvider` take a `lookup` option;
  `externalRoles(provider)` wires both engine options; `identityOf(principal)`.
- **server:** `/config` and `GET /api/catalog` expose `roleSource`; subject endpoints, `/api/me`, the
  playground and `/config`'s principal report the provider's role and its source.
- **ui:** roles show their source ("stored", "from auth provider", "default — provider role
  unknown"); in external mode **Change role** is hidden everywhere.
- **cli:** `serve --role-source external` / `PERMISSIONS_ROLE_SOURCE`.

### 🩹 Fixes

- **ci:** `release.yml` treats npm's 409 "previously staged / published" as already published, so
  a tag still gets its GitHub Release.

### Migration

- Apps whose auth library owns roles (e.g. better-auth's admin plugin) and that wrapped
  authorization to deny `roles:write`, or vetoed `role.set` in a `before` hook, can drop that and
  set `roleSource: "external"` plus `lookupSubject` (`...externalRoles(provider)`).
- Give the engine a `lookupSubject` (stored mode too) so the panel and checks by id see the
  provider's role instead of `defaultRole`.
- `SubjectView` / `SubjectSummary` have new required `effectiveRole` and `roleSource` fields: code
  that builds them by hand (test doubles) needs them.

## v0.1.0

The first release: an embeddable permissions service as a library, built on
[`@xtandard/kit`](https://me.xantiagoma.com/xtandard-kit/) and `@xtandard/lib/policy` (`^0.9.0`).

### 🚀 Enhancements

- **catalog:** `definePermissions()` — roles ordered least → most privileged, explicit `guestRole` /
  `defaultRole`, a closed `assignable` list, per-role synchronous permix rules with the lib's
  combinators, `ctx`, `asyncRule`, `managerRoles`, `directGrants` and labels; `fromAuthorization()`
  wraps an existing `defineAuthorization`.
- **engine:** `createPermissions()` — idempotent `grant()` / `revoke()` with reasons and optional
  expiry, `setRole()` (a stored role overrides the auth library's), subject records, an append-only
  `history()`, `check()` / `can()` with reasons and the lib's `explain()`, a synchronous `ability()`,
  `snapshot()` for client hydration, a per-subject cache invalidated on writes and storage watch
  events, `readonly`.
- **storage:** the ten kit drivers (memory, file, Redis / RedisJSON, Postgres, Drizzle pg / mysql /
  sqlite, MongoDB, SQLite, libSQL, unstorage, Cloudflare KV) with the `perm` key root and
  `xtandard_permissions_kv` defaults; one key per (subject, permission), so grants are unique on
  every driver; `withWatch` and `pgListenNotify`.
- **auth:** the `PermissionsAuthProvider` contract, `toKitAuth()`, and the `auth/better-auth` (user or
  organization role), `auth/session` (Auth.js, Clerk, Lucia-style) and `auth/jwt` (secret or JWKS)
  providers.
- **better-auth:** a server plugin (`/permissions/{me,check,list,grant,revoke,history}`, no tables) and
  a typed client plugin.
- **hooks:** `before` (veto) / `after` hooks around grants, revokes and role changes;
  `hooks/log`.
- **bridges:** `bridges/audit` (`auditHooks`) and `bridges/webhooks` (`webhooksHooks`,
  `PERMISSIONS_EVENT_TYPES`) publish `permissions.granted`, `permissions.revoked` and
  `permissions.role_changed` to `@xtandard/audit` and `@xtandard/webhooks`, with structural types.
- **server:** `createFetchHandler()` — the admin API and the runtime routes (`/api/me`,
  `/api/me/check`) on the kit's router, with an OpenAPI 3.1 document, typed errors mapped by name,
  `readonly` (423) and CORS; auth through a `provider`, kit `auth` / `authorization`, or none.
- **adapters:** Bun, Elysia 1 / 2, Express, Hono and Next.js — `permissionsPanel()` and
  `requirePermission` guards; Next.js `withPermission` and `permissionsFromHeaders`.
- **authorization:** `none`, `roles` (viewer / manager / admin), `delegated`, and
  `permissionsAuthorization()` to authorize other xtandard panels with this catalog; `auth/none`,
  `auth/basic`, `auth/delegated`.
- **cli:** `xtandard-permissions serve | check | grant | revoke | list | history | catalog`; a Docker
  image (`apps/standalone`).
- **ui:** the admin SPA (subjects, subject detail, catalog, check playground, history) on the kit's
  UI shell, and `react/embed` (`<PermissionsDashboard>`).
- **react:** `PermissionsProvider` hydrated from a snapshot, `useCan`, `<Can>`, `useAbility`,
  `useExplain`, `createPermissionsReact()`, `abilityFromSnapshot()`.
- **rebac:** relationship-based access control (ADR 0013) on `@xtandard/lib/policy/rebac`: a
  `relations` schema in `definePermissions`; `writeRelationship` / `deleteRelationship` (idempotent,
  schema-validated, history, hooks) and `readRelationships` on every driver; `checkRelation` with
  the explain path, `listObjects`, `listRelationSubjects`, `loadRelations` (synchronous facts for
  rules), `repairRelationships`; HTTP routes under `relationships:read` / `relationships:write` and
  `/api/me/relation`; `requireRelation` guards (Next: `withRelation`); `rel` CLI commands; the
  better-auth `/permissions/relation` endpoint; a Relationships view and a ReBAC playground mode in
  the panel; React `useRelation`; `permissions.relationship_written` / `_deleted` bridge events.
- **testing:** `createTestPermissions()` with a controllable clock.

### 📖 Documentation

- README, guides (getting started, catalog, checks, storage, auth, authorization, hooks, ecosystem,
  HTTP API, UI, React, relationships, deployment, architecture, testing, releases, brand), ADRs 0001–0013, and the documentation site with a TypeDoc API reference.
  Every code sample compiles (`examples/docs-snippets/`).

### 🏡 Chore

- Scaffold from the family's tooling (`vp`, kit build/test config), CI and Pages on the kit's
  reusable workflows.
