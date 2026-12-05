# ADR 0006 — Auth provider contract

**Status:** Accepted (refined 2026-12-04 after reading better-auth 1.7, Auth.js v5 and Clerk)

## Context

The engine needs three answers from the host's auth: who is calling (subject id), what role their
auth library says they have, and whether they may manage grants. The libraries expose this
differently:

- **better-auth 1.7:** `auth.api.getSession({ headers })` → `{ session, user } | null`. The admin
  plugin adds `user.role`, a **comma-separated string** (`"admin,user"`; its own default role is
  `"user"`, which is usually not a catalog role). The organization plugin keeps per-organization
  member roles (also comma-separated, default `"member"`/`"owner"`/`"admin"`), exposes the active
  organization as `session.activeOrganizationId` and the caller's role in it through
  `auth.api.getActiveMemberRole({ headers })` → `{ role }`.
- **Auth.js v5:** `auth()` (Next.js) or an `Auth(request, config)` call on the `session` action
  (every other framework; it is what `@auth/express`'s `getSession` does) → `session.user` (`name`,
  `email`, `image`; `id` only when the `session` callback copies it). A role exists only if the app
  copies it in the `jwt` / `session` callbacks.
- **Clerk:** `clerkClient.authenticateRequest(request, { authorizedParties })` → a request state
  with `isAuthenticated` and `toAuth()` → `{ userId, orgId, orgRole, sessionClaims }`. `orgRole` is
  namespaced (`"org:admin"`); app roles usually live in `publicMetadata`, surfaced in
  `sessionClaims` through a session-token template (the token holds ~1.2 KB of custom claims).

The common shape is "request → (id, raw role, display fields) or nothing". Two things vary that the
contract has to absorb: roles arrive as a comma list, an array or a namespaced string, and the role
is sometimes per-organization rather than per-user.

## Decision

```ts
interface PermissionsAuthProvider {
  /** Who is calling? `null` = no session (guest role for checks, 401 for manage routes). Throw = 500. */
  getSubject(request: Request): Promise<SubjectIdentity | null> | SubjectIdentity | null;
  /** May this subject grant/revoke/set roles? Default: its effective role is in `managerRoles`. */
  canManage?(subject: PermissionsSubject, request: Request): boolean | Promise<boolean>;
}
interface SubjectIdentity {
  id: string; // never empty: an empty id is NoSubjectError
  role?: string | readonly string[] | null; // raw; the catalog parses it (ADR 0004)
  name?: string;
  email?: string;
  attributes?: Record<string, unknown>;
}
```

- **Raw roles are normalized by one helper, `splitRoles(raw)`**: a string is split on commas and
  trimmed, an array is flattened the same way, empties are dropped. Every implementation passes its
  library's raw value through it before the catalog's `effectiveRole` (several → most privileged
  known, unknown → `defaultRole`). Each implementation takes a `mapRole(raw)` option for renames
  (`"user" → "member"`, `"org:admin" → "admin"`).
- **`toKitAuth(provider, perms)`** takes the **engine**, not just the catalog (refined): the
  effective role is the stored role (`setRole`) when there is one, so it needs storage. It returns
  `{ auth, authorization }`:
  - `auth`: the kit `AuthProvider`. Principal = `{ id, name, email, roles: [effectiveRole],
    metadata: { subject } }`, where `subject` is the resolved `PermissionsSubject`.
  - `authorization`: a kit `AuthorizationProvider` for the panel's actions. No principal → deny.
    Mutating actions (`grants:write`, `roles:write`, overridable with `isMutating`) → `canManage`.
    Read actions → `canRead`, which **defaults to `canManage`**: the panel lists every subject's
    grants, so a plain member must not read it. The runtime routes (`/api/me`, `/api/me/check`)
    need only a principal and do not go through `authorize`.
  - `canManage` resolution: the provider's `canManage` if given, else `catalog.isManagerRole(role)`.
- **Implementations in 0.1**, each in its own subpath with structural types and no runtime import of
  the auth library:
  - `auth/better-auth`: `betterAuthProvider(auth, { mapRole?, canManage?, roleSource? })`.
    `roleSource: "user"` (default) reads the admin plugin's `user.role`; `"organization"` asks
    `auth.api.getActiveMemberRole` and exposes `activeOrganizationId` in `attributes` (the subject is
    still the user, ADR 0004; organizations as subjects stay deferred).
  - `auth/session`: `sessionProvider({ getSession(request), map(session) })`, the generic one.
    Documented recipes: Auth.js (Next `auth()` and the framework-agnostic `Auth()` call), Clerk
    (`authenticateRequest` + `toAuth()`, `orgRole` or a metadata claim), Lucia-style
    (`validateSessionToken(cookie)`).
  - `auth/jwt`: `jwtProvider({ secret | jwks, issuer?, audience?, algorithms?, cookie?, map? })`.
    The token is read from `Authorization: Bearer` first, then the named cookie. Verified with
    `jose` (optional peer, imported lazily through the kit's `importPeer`): `secret` → HS256 by
    default, `jwks` → a URL (`createRemoteJWKSet`) or an inline key set (`createLocalJWKSet`).
    **An invalid, expired or wrongly-signed token is "no session" (`null`)**, not an error: a bad
    token must never be a 500, and it must never be a guest with an id. The default `map` reads
    `sub`, `role` / `roles`, `name`, `email`.
  - The kit's `auth/{none,basic,delegated}` stay available for the panel.
- A provider that returns an identity with an empty id is a bug in the host: `toKitAuth` throws
  `NoSubjectError` instead of authenticating `""`.

## Consequences

Writing a provider for another library is one function. The contract and the three recipes are
documented in `docs/AUTH.md`. Clerk's `orgRole` and better-auth's organization roles map onto the
same per-user subject in 0.1; a host that needs per-organization grants keys subjects itself
(`${orgId}:${userId}`) until organizations are first-class.
