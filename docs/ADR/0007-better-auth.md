# ADR 0007 — better-auth integration

**Status:** Accepted

## Decision

- `@xtandard/permissions/better-auth`: `permissions({ engine, … })`, a better-auth **server plugin**
  built with better-auth's `createAuthEndpoint` + `sessionMiddleware`. It maps the better-auth session
  to a subject (`user.id`, `user.role` from the admin plugin when present) and mounts:
  `GET /permissions/me` (role + grants snapshot), `POST /permissions/check`,
  `GET /permissions/list`, `POST /permissions/grant`, `POST /permissions/revoke`,
  `GET /permissions/history`. Manage endpoints require `canManage` (default: `managerRoles`, or a
  callback). A missing session is a typed 401, never an empty id.
- `@xtandard/permissions/better-auth/client`: `permissionsClient()`, the client plugin
  (`$InferServerPlugin`) so `authClient.permissions.check(...)` etc. are typed.
- `betterAuthProvider(auth)` (in `auth/better-auth`) implements the ADR 0006 contract for the
  product's own panel/router, so one app can use both.
- Storage stays the product's (any kit driver): the plugin declares no better-auth schema, so it
  works with every better-auth database adapter and never adds a hard FK to `user`.
- Tested end to end against a real `betterAuth()` instance (email/password sign-up, cookie session,
  admin plugin roles) in `test/better-auth.e2e.test.ts`.
