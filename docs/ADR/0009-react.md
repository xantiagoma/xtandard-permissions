# ADR 0009 — React hooks and SSR hydration

**Status:** Accepted

## Decision

- `@xtandard/permissions/react`: `PermissionsProvider({ catalog, snapshot | fetchSnapshot })`,
  `useCan(path, data?)`, `useAbility()`, `<Can path data fallback>`.
- A **snapshot** is `{ subject: { id, role }, permissions: TPermission[] }`. Because rules are
  synchronous code in the shared catalog, the browser rebuilds the same `Ability` from the snapshot
  and evaluates locally, with no round trip per check. The server produces it with
  `permissions.snapshot(subject)` (SSR) or `GET /api/me`.
- The client is a convenience for UI gating only; the server check is the authority.
- `@xtandard/permissions/react/embed`: the admin panel as a React component (kit `ui/embed`).
