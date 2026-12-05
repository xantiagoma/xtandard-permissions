# HTTP API

> **Draft — lands with the server (phase 2a).** This page follows
> [ADR 0008](./ADR/0008-http-api.md); routes, options and the adapter exports are finalized when the
> server merges. Until then, the HTTP surface that ships is the
> [better-auth plugin](./AUTH.md#better-auth).
>
> <!-- TODO(lead): replace with the merged route table, options and a typechecked mount example. -->

The panel's HTTP API is the kit's panel handler with a declarative route table; the OpenAPI document
is generated from the same table and served at `GET /api/openapi.json`.

```ts
createFetchHandler({ permissions: perms, auth, authorization, basePath, readonly });
```

`auth` and `authorization` are the kit's providers — build both from your auth library with
[`toKitAuth(provider, perms)`](./AUTH.md#using-a-provider-with-the-panel-and-router).

## Routes (planned)

| Method + path                             | Action          | What                                                             |
| ----------------------------------------- | --------------- | ---------------------------------------------------------------- |
| `GET /healthcheck`                        | —               | `{ ok: true }` for probes                                        |
| `GET /api/openapi.json`                   | —               | the OpenAPI document                                             |
| `GET /api/catalog`                        | `catalog:read`  | roles (ordered, labelled), assignable permissions, manager roles |
| `GET /api/subjects`                       | `subjects:read` | known subjects with their stored role and grant count            |
| `GET /api/subjects/:id`                   | `subjects:read` | one subject: record, effective role, grants                      |
| `PUT /api/subjects/:id`                   | `roles:write`   | set or clear the stored role, display fields                     |
| `GET /api/grants`                         | `grants:read`   | grants by subject and / or permission                            |
| `POST /api/grants`                        | `grants:write`  | grant (reason, optional expiry); idempotent                      |
| `DELETE /api/grants/:subject/:permission` | `grants:write`  | revoke; idempotent                                               |
| `GET /api/history`                        | `history:read`  | grant / revoke / role history, newest first, paginated           |
| `POST /api/check`                         | `check:run`     | the check playground: subject (or role) + path + data → decision |
| `GET /api/me`                             | (a subject)     | the caller's snapshot                                            |
| `POST /api/me/check`                      | (a subject)     | the caller's own check                                           |

The runtime routes (`/api/me`, `/api/me/check`) need only an authenticated subject and never reach the
authorization provider.

## Errors

Errors map to HTTP **by name** (the kit's `isNamed`), so an error class from another bundle still maps:

| Error                                                           | Status                   |
| --------------------------------------------------------------- | ------------------------ |
| `NoSubjectError`                                                | 401                      |
| `ForbiddenError`, `HookDeniedError` (its own `status`)          | 403                      |
| `UnknownPermissionError`, `UnknownRoleError`, `ValidationError` | 400                      |
| `NotFoundError`                                                 | 404                      |
| `ReadonlyError` (a readonly panel or engine)                    | 423 (`code: "READONLY"`) |
| `AsyncRuleError` (a programming error in a rule)                | 500                      |

## Adapters (planned)

`@xtandard/permissions/{bun,elysia,elysia2,hono,express,next}` export `permissionsPanel(...)` (the
panel mounted for that framework) and a `requirePermission(path, data?)` guard, like the siblings'
adapters.
