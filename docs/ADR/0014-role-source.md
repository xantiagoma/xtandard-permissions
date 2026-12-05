# ADR 0014 — Role source: stored or external roles, and `lookupSubject`

**Status:** Accepted (0.2)

## Context

Many apps keep roles in their auth library: better-auth's admin plugin (`user.role`), JWT claims,
a session. In 0.1 (ADR 0004) the engine resolved a subject's role as the stored assignment, else the
role the caller's identity carried, else `defaultRole`. Two gaps followed:

- Code paths that only have an **id** (the panel's subject list and detail, `check("user_1", …)`,
  the playground) never saw the provider's role: a provider admin showed up as the default role.
- `setRole()` (and the panel's **Change role**) stored a role that then silently overrode the
  provider's. Apps that own roles elsewhere had to wrap authorization to deny `roles:write`, or veto
  `role.set` in a `before` hook, to keep the two from drifting.

## Decision

- `createPermissions({ roleSource })` says who owns roles:
  - `"stored"` (default, the 0.1 behaviour): a role set with `setRole()` wins over the provider's.
  - `"external"`: the auth provider owns roles. Stored roles are ignored by every check and view;
    `setRole()` throws `ExternalRolesError` (HTTP 409 `ROLES_EXTERNAL`), before any validation or
    hook, so nothing is written or recorded.
- `createPermissions({ lookupSubject })` resolves a subject by id when there is no session: it
  returns the provider's identity (`role`, `name`, `email`) or `null`. It runs in both modes, only
  when the identity passed carries no `role` key (`role: null` means "the provider says none": no
  lookup), and its results share the per-subject cache (same TTL, size bound and invalidation; a
  failed lookup is not cached).
- Resolution order:
  - `external`: the identity's role, else `lookupSubject(id)`'s, else `defaultRole`;
  - `stored`: the stored role, else the identity's, else `lookupSubject(id)`'s, else `defaultRole`;
  - no subject: `guestRole`.
- Every description of a subject reports which source decided its role:
  `roleSource: "stored" | "provider" | "default"` on `CheckResult` (optional; absent for a guest),
  `snapshot().subject`, `getSubject()` / `listSubjects()` (with `effectiveRole`), and the HTTP
  schemas. `/config` and `/api/catalog` expose the engine's mode.
- `PermissionsAuthProvider` gains an optional `lookupSubject(id)`. `betterAuthProvider` implements
  it server-side with `(await auth.$context).internalAdapter.findUserById(id)` (structurally typed;
  the same `splitRoles` / `mapRole` as `getSubject`; with `roleSource: "organization"` the role is
  `null`, since an organization role needs a session). `sessionProvider` and `jwtProvider` take a
  `lookup` option: a session or a token only describes its bearer. `externalRoles(provider)`
  returns `{ roleSource: "external", lookupSubject }` for a one-line wiring.
- A `toKitAuth` principal keeps the provider's raw identity (`identityOf(principal)`) so routes that
  re-resolve the caller (`/api/me`, `/config`) report the true source, not the already-resolved role.
- The panel hides **Change role** everywhere in external mode and shows each role read-only with
  its source ("from auth provider", "default — provider role unknown", "stored"). The CLI takes
  `serve --role-source external` / `PERMISSIONS_ROLE_SOURCE`.

## Consequences

- `stored` mode is unchanged for checks; the new `roleSource` / `effectiveRole` fields are
  additive. `SubjectView` / `SubjectSummary` gain required `effectiveRole` and `roleSource` fields
  (code that constructs them by hand needs them).
- `listSubjects()` may call `lookupSubject` once per listed subject without a stored role (cached).
  A failing lookup there is logged and listed as `default`, so the panel still loads; in a check it
  propagates (the check fails closed with a 500).
- With better-auth, the engine is usually built before the auth instance (the server plugin takes
  it): wire the lookup lazily, `lookupSubject: (id) => provider.lookupSubject(id)`.
- The better-auth server plugin exposes no role-change endpoint, so it maps no new error.
- Subjects the provider knows but the store doesn't are not listed: the panel lists subjects with a
  record or a grant (enumerating the provider's users is the auth library's job).
