# ADR 0006 — Auth provider contract

**Status:** Accepted

## Context

The engine needs three answers from the host's auth: who is calling (subject id), what role their
auth library says they have, and whether they may manage grants. The libraries expose this
differently:

- **better-auth:** `auth.api.getSession({ headers })` → `{ session, user }`; the admin plugin adds
  `user.role` (possibly comma-separated, e.g. `"admin,user"`); the organization plugin keeps
  per-organization member roles and `session.activeOrganizationId`.
- **Auth.js:** `auth()` / `getSession()` → `session.user` (`name`, `email`, `image`); a role exists
  only if the app adds it in the `jwt`/`session` callbacks.
- **Clerk:** `auth()` / `authenticateRequest()` → `{ userId, orgId, orgRole, sessionClaims }`; app
  roles usually live in `publicMetadata` surfaced through custom session claims.

The common shape is "request → (id, raw role, display fields) or nothing".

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

- `toKitAuth(provider, catalog)` adapts it to the kit's `AuthProvider` + `AuthorizationProvider`
  so the panel and the router use it unchanged.
- Implementations in 0.1: `auth/better-auth` (first), `auth/session` (a generic
  `getSession(request)` + `map(session)`, which also covers Auth.js, Lucia-style and Clerk in a few
  lines, each documented as a recipe), and `auth/jwt` (Bearer/cookie JWT verified with `jose`,
  HS256 secret or JWKS, claim mapping). The kit's `auth/{none,basic,delegated}` stay available for
  the panel.
- No runtime import of any auth library outside its own subpath; types are structural.

## Consequences

Writing a provider for another library is one function. The contract is documented in
`docs/AUTH.md` with the three recipes.
