/**
 * `PermissionsProvider`, `useCan`, `useAbility`, `useExplain`, `<Can>`, `useRelation` (ReBAC,
 * server-backed and cached) and
 * `createPermissionsReact<typeof catalog>()` for gating your product UI with the
 * shared catalog: the provider rebuilds the subject's ability from a snapshot
 * (`perms.snapshot(subject)` on the server, or the panel's `GET /api/me`) and
 * every check runs locally. Plain React (a peer), no other dependencies.
 *
 * **Client-side gates are UX only** — enforce on the server with `check()` or
 * the adapters' `requirePermission` guards.
 *
 * @module react
 */

export * from "./react/index.tsx";
