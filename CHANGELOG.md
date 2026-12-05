# Changelog

All notable changes to `@xtandard/permissions`. Versions follow ZeroVer (`0.x`); entries are
generated from conventional commits with `changelogen` (see [Releases](./docs/RELEASES.md)).

## Unreleased

The first release: an embeddable permissions service as a library, built on
[`@xtandard/kit`](https://me.xantiagoma.com/xtandard-kit/) and `@xtandard/lib/policy` (`^0.8.0`).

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
- **testing:** `createTestPermissions()` with a controllable clock.

### 📖 Documentation

- README, guides (getting started, catalog, checks, storage, auth, hooks, ecosystem, architecture,
  testing, releases, brand), ADRs 0001–0012, and the documentation site with a TypeDoc API reference.
  Every code sample compiles (`examples/docs-snippets/`).

### 🏡 Chore

- Scaffold from the family's tooling (`vp`, kit build/test config), CI and Pages on the kit's
  reusable workflows.
