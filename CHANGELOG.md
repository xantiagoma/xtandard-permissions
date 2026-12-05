# Changelog

All notable changes to `@xtandard/permissions`. Versions follow ZeroVer (`0.x`); entries are
generated from conventional commits with `changelogen` (see [Releases](./docs/RELEASES.md)).

## Unreleased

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
