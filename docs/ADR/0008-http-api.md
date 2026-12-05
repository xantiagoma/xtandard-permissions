# ADR 0008 — HTTP API on the kit router

**Status:** Accepted

## Decision

- `createFetchHandler({ permissions, auth, authorization, basePath, readonly })` is the kit's
  `createPanelHandler` + declarative `createRouter`; the OpenAPI document comes from the same route
  table (`/api/openapi.json`).
- Actions (`defineActions`): `catalog:read`, `subjects:read`, `grants:read`, `history:read`,
  `check:run` (read), and `grants:write`, `roles:write` (mutating). Default role policy:
  `admin: "*"`, `manager: reads + grants:write`, `viewer: reads`.
- Runtime routes for apps: `GET /api/me` (the caller's snapshot) and `POST /api/check` (the caller's
  own check) need only an authenticated subject.
- Readonly status 423 (like audit and entitlements), `code: "READONLY"`.
- Error map: `NoSubjectError` 401, `ForbiddenError` 403, `UnknownPermissionError`/`UnknownRoleError`
  /`ValidationError` 400, `NotFoundError` 404, `AsyncRuleError` 500 (a programming error).
- Adapters (`bun`, `elysia`, `elysia2`, `hono`, `express`, `next`) export `permissionsPanel(...)` and a
  `requirePermission(path, data?)` guard, like the siblings.
