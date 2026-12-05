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

## Implementation notes (phase 2a)

Routes (base-path-relative; `src/server/routes.ts` is the table, `/api/openapi.json` its document):

| Route                                      | Action          | Notes                                                                     |
| ------------------------------------------ | --------------- | ------------------------------------------------------------------------- |
| `GET /config`, `GET /api/config`           | (authenticated) | SPA bootstrap: `principal: { id, role } \| null`, `allowed: Action[]`     |
| `GET /api/catalog`                         | `catalog:read`  | roles / assignable with labels, guest/default/manager roles, `paths`      |
| `GET /api/subjects?search=`                | `subjects:read` | `{ subjects: SubjectSummary[] }`                                          |
| `GET /api/subjects/:id?includeExpired=`    | `subjects:read` | `SubjectView` + `effectiveRole` + active `permissions`                    |
| `PUT /api/subjects/:id`                    | `roles:write`   | `{ role?, name?, email?, reason? }`; `role: null` clears                  |
| `GET /api/grants?subject=&permission=`     | `grants:read`   | `{ grants }`; `includeExpired=true`                                       |
| `POST /api/grants`                         | `grants:write`  | `{ subject, permission, reason?, expiresAt? }` → 201 created / 200 exists |
| `DELETE /api/grants/:subject/:permission`  | `grants:write`  | reason from `{ reason }` or `?reason=`; idempotent                        |
| `GET /api/history?subject=&limit=&cursor=` | `history:read`  | `HistoryPage`                                                             |
| `POST /api/check`                          | `check:run`     | playground: `{ subject?, role?, path, data?, ctx? }` → `CheckResult`      |
| `GET /api/me`                              | runtime         | the caller's `PermissionsSnapshot`                                        |
| `POST /api/me/check`                       | runtime         | `{ path, data? }` for the caller; `ctx` only from `checkContext`          |

- **Runtime routes** are `/api/me` and `/api/me/check` (not `POST /api/check`, which is the admin
  playground). They need an authenticated principal and never reach the authorization provider;
  no session is `401 code: "NO_SUBJECT"` without a `WWW-Authenticate` challenge (apps call them
  from `fetch`, a browser prompt would be wrong). Readonly does not block them.
- `PUT /api/subjects/:id` is `roles:write` for the display fields too: there is no separate
  `subjects:write` action, and a subject record exists mainly to carry the stored role.
- Playground role mode (`role` without `subject`) checks the bare role with no record and no grants
  and reports `subject: null`. Both `subject` and `role`: the role is the provider's role, a stored
  role still wins (the engine's precedence).
- `explanation.error` is serialized as the error's message (an `Error` is `{}` in JSON).
- `/config`'s `allowed` evaluates each action on its collection resource and leaves mutating
  actions out of a readonly panel, so the SPA can gate write UI from it alone.
- `catalog.paths` walks each role's rules tree built with a placeholder subject and no grants; a
  role whose rules can't be built that way is skipped (its paths are not listed).
- Auth: `auth` + `authorization` take any kit provider (`toKitAuth(provider, perms)` plugs in);
  `provider` is the shortcut that calls `toKitAuth`. Default: anonymous, allow-all.
- `ForbiddenError` → 403 `FORBIDDEN`, `NoSubjectError` → 401 `NO_SUBJECT`, `UnknownPermissionError`
  → 400 `UNKNOWN_PERMISSION`, `UnknownRoleError` → 400 `UNKNOWN_ROLE`, `NotFoundError` → 404,
  `ReadonlyError` → 423 `READONLY`, `AsyncRuleError` → 500 `ASYNC_RULE`, validation → 400
  `VALIDATION`.
- Guards are `requirePermission(perms, path, { subject | provider, data?, ctx?, onDenied? })`
  (the engine is explicit, like entitlements' `requireEntitlement`): allowed → the `CheckResult` on
  the context (`c.var.permission`, `req.permission`, `ctx.permission`, `context.permission`);
  denied without a session → 401 `NO_SUBJECT` (a guest the rules allow passes); denied → 403
  `FORBIDDEN` with the decision. Next adds `permissionsFromHeaders(perms, provider, headers)` for
  server components (snapshot for hydration, `check`, `can`).
- Panel roles for `basicAuth` + `rolesAuthorization()`: `viewer` (reads + playground), `manager`
  (+ `grants:write`), `admin` (`*`). They are operator roles, not catalog roles.
