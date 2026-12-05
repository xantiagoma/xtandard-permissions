# better-auth × @xtandard/permissions

A real `betterAuth()` instance (memory adapter, email + password) with better-auth's **admin** plugin
and the permissions **server plugin**, its **client plugin**, and the panel and a guarded route
reading the same session ([`src/app.ts`](./src/app.ts)).

## What's here

- **`betterAuth({ plugins: [admin(), permissions({ engine, mapRole: { user: "member" } })] })`** —
  the server plugin adds `/api/auth/permissions/{me,check,list,grant,revoke,history}` and
  `auth.api.getPermissions` / `checkPermission` / `grantPermission` / …. The role is the admin
  plugin's `user.role` (better-auth's `user` → the catalog's `member`); managing needs a
  `managerRoles` role (`admin`). Grants live in the engine's storage: the plugin adds no tables.
- **`createAuthClient({ plugins: [permissionsClient<typeof perms>()] })`** —
  `authClient.permissions.me()`, `.check({ path, data })`, `.grant(…)`, `.revoke(…)`,
  `.history(…)`, typed from the server plugin (see [`src/demo.ts`](./src/demo.ts)).
- **`betterAuthProvider(auth, { mapRole })`** — the same session as a `PermissionsAuthProvider`, for
  `permissionsPanel({ provider })` at `/permissions` and `requirePermission(…, { provider })` on
  `POST /api/posts/:id/publish`.
- **`createPermissions({ ...externalRoles(betterAuthProvider(() => auth)) })`** — better-auth owns
  the roles. The engine is built before `auth` (the plugin takes it), so the provider gets a
  getter. The engine reads any user's role by id through `provider.lookupSubject` (better-auth's
  `internalAdapter.findUserById`), so the panel's subject pages show Ada as **admin, from auth
  provider**; the panel hides **Change role** and `PUT /permissions/api/subjects/:id` with a role
  answers `409 ROLES_EXTERNAL`. Change roles with the admin plugin (`auth.api.setRole`). See
  [Who owns roles](../../docs/AUTH.md#who-owns-roles).
- **`GET /`** — sign in / sign up and see your permissions.

[`src/seed.ts`](./src/seed.ts) signs up Ada and Chen and makes Ada a better-auth admin (bootstrap
only — in production use the admin plugin's `adminUserIds`, or `auth.api.setRole` as an admin).

## Run it

```bash
bun run examples:better-auth          # → http://localhost:3000 (password: correct-horse-battery)
bun run examples:better-auth --demo   # in-process, through the client plugin; exits 0
```

Everything is in memory; restart to reset. For a database, pass any better-auth adapter — the
permissions storage is separate (see [`../storage-drivers`](../storage-drivers)).

## The demo

[`src/demo.ts`](./src/demo.ts) signs both users in through better-auth's client (one cookie jar
each), then: `permissions.me()` (member vs admin), a member's checks (own post yes, Ada's no; a
grant attempt → `403 PERMISSIONS_FORBIDDEN`), the admin's `grant()`, the member's check again, the
guarded route and the panel's API with the same cookies, the panel reading Ada's better-auth role
by id (and refusing a role change with `409`), `auth.api.checkPermission` on the server, and a
`revoke()` whose history names the admin.
