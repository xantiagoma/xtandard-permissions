# HTTP API

The admin panel's API, the runtime routes your app calls for the current user, and the framework
adapters that mount them (ADR 0008). It is the kit's panel handler around a declarative route table:
the same table drives routing, authorization, validation and the OpenAPI document served at
`{basePath}/api/openapi.json`. The better-auth plugin is a separate, smaller HTTP surface
([AUTH.md](./AUTH.md#better-auth)).

## The handler

```ts
import { createFetchHandler } from "@xtandard/permissions";
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";

// Your auth library decides who is calling; the catalog's managerRoles decide who manages.
const panel = createFetchHandler({
  permissions: perms,
  provider: betterAuthProvider(auth, { mapRole: { user: "member" } }),
  basePath: "/permissions",
});
Bun.serve({ port: 3000, fetch: panel.fetch });
```

`createFetchHandler` returns `{ fetch, engine, openapi(), close() }`. Every adapter wraps it, the
CLI's `serve` runs it and so does the Docker image.

| Option                           | Default            | What                                                                                                             |
| -------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `permissions`                    | built from options | The engine. Or pass `catalog` + `storage` (and any `createPermissions` option) to build one.                     |
| `basePath`                       | `""`               | Mount prefix, e.g. `"/permissions"`.                                                                             |
| `provider` + `providerOptions`   | —                  | A `PermissionsAuthProvider`, adapted with [`toKitAuth`](./AUTH.md#using-a-provider-with-the-panel-and-router).   |
| `auth` + `authorization`         | from `provider`    | Any kit providers (they win over `provider`), e.g. `basicAuth` + `rolesAuthorization`.                           |
| `readonly`                       | the engine's       | Refuse grants and role changes with `423`.                                                                       |
| `roleSource`, `lookupSubject`    | `"stored"`, none   | Engine options: who owns roles, and the provider's role by id ([AUTH.md](./AUTH.md#who-owns-roles)).             |
| `checkContext(request, subject)` | —                  | The rules' `ctx` for `POST /api/me/check` (never taken from the body).                                           |
| `cors`                           | off                | Answer preflights and decorate responses (a cross-origin embed).                                                 |
| `csrf`                           | on                 | Block forged cross-site mutations ([CSRF](#csrf)); `{ allowedOrigins }` trusts an embedding origin, `false` off. |
| `title`, `logoUrl`, `uiDir`      | —                  | The SPA's title and logo; where the built UI is served from.                                                     |

Auth plugs in three ways:

```ts
import { basicAuth, hashPassword } from "@xtandard/permissions/auth/basic";
import { rolesAuthorization } from "@xtandard/permissions/authorization/roles";

// Operator accounts (HTTP Basic) with panel roles: viewer, manager, admin.
createFetchHandler({
  permissions: perms,
  basePath: "/permissions",
  auth: basicAuth({
    users: [{ username: "ops", passwordHash: await hashPassword("s3cret"), roles: ["manager"] }],
  }),
  authorization: rolesAuthorization(),
});

// Nothing: anonymous and allow-all — local development only.
createFetchHandler({ permissions: perms });
```

Who may do what is [AUTHORIZATION.md](./AUTHORIZATION.md).

### CSRF

A cookie-session panel is a CSRF target: a page on another site can post a form to it and the
browser attaches the cookies. So the panel checks every request that is not `GET`, `HEAD` or
`OPTIONS` before the API runs, **on by default** (the kit's check, since permissions 0.3.4). It
answers `403 { code: "CSRF" }` to a request a cross-site page can send without a CORS preflight (a
`POST` with no `Content-Type`, a form one or `text/plain`, and no bearer token), unless the browser
says it is same-origin (`Sec-Fetch-Site`), or its `Origin` is the request host, in
`csrf.allowedOrigins`, or allowed by the panel's `cors`. JSON requests, `PUT` / `PATCH` / `DELETE`,
bearer tokens and API keys, and clients that send no `Origin` (curl, a backend) pass. `Basic`
credentials are checked like cookies, because browsers replay them.

```ts
// Trust an origin that embeds the panel, or let `cors` trust it.
createFetchHandler({
  permissions: perms,
  basePath: "/permissions",
  csrf: { allowedOrigins: ["https://app.example.com"] }, // or (origin) => boolean
});
createFetchHandler({
  permissions: perms,
  basePath: "/permissions",
  cors: { origin: ["https://app.example.com"], credentials: true }, // also trusted by the check
});
```

- **Same origin** (the panel mounted in your app): nothing to do.
- **Behind a reverse proxy:** nothing to do for current browsers; for older ones, pass the public
  host as `Host` or `X-Forwarded-Host`.
- **A cross-origin embed with cookies:** set the panel's `cors` (above). If your framework handles
  CORS instead, the bundled UI and the React embed send `X-Xtandard-Csrf: 1` on bodyless `POST`s,
  so they pass once the preflight allows that header; or list the origin in `csrf.allowedOrigins`.
  The React hooks (`/api/me`, `/api/me/check`) send JSON and pass.
- **Scripts and services:** send JSON or a bearer token; a request with no `Origin` is never
  blocked.
- **Off:** `csrf: false` (or `{ enabled: false }`), only when something else guards mutations.

The full rules and recipes are in the
[kit's server guide](https://me.xantiagoma.com/xtandard-kit/).

## Routes

Paths are relative to `basePath`. Every admin route is authorized with one action and a resource;
the actor of every write is the authenticated principal, never a body field.

| Method + path                                             | Action                | What                                                                          |
| --------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------- |
| `GET /healthcheck`                                        | —                     | `{ ok: true }` for probes                                                     |
| `GET /api/openapi.json`                                   | —                     | this API as OpenAPI 3.1                                                       |
| `GET /api/catalog`                                        | `catalog:read`        | roles (ordered, labelled), assignable permissions, every rule path            |
| `GET /api/subjects?search=`                               | `subjects:read`       | every subject with a record or a grant, sorted by id                          |
| `GET /api/subjects/:id?includeExpired=`                   | `subjects:read`       | record, grants, effective role (+ `roleSource`) and active permissions        |
| `PUT /api/subjects/:id`                                   | `roles:write`         | `{ role?, name?, email?, reason? }` — `role: null` clears the stored role     |
| `GET /api/grants?subject=&permission=&includeExpired=`    | `grants:read`         | grants by subject, by permission, both, or all                                |
| `POST /api/grants`                                        | `grants:write`        | `{ subject, permission, reason?, expiresAt? }` — `201` created, `200` existed |
| `DELETE /api/grants/:subject/:permission`                 | `grants:write`        | optional `{ reason }` (or `?reason=`) — `removed: false` when absent          |
| `GET /api/history?subject=&limit=&cursor=`                | `history:read`        | newest first; pass `nextCursor` back for older entries                        |
| `POST /api/check`                                         | `check:run`           | the playground: `{ subject?, role?, path, data?, ctx? }` → the decision       |
| `GET /api/relationships?object=&relation=&subject=`       | `relationships:read`  | stored [relationships](./REBAC.md), paginated (`limit`, `cursor`)             |
| `POST /api/relationships`                                 | `relationships:write` | `{ object, relation, subject, reason? }` — `201` created, `200` existed       |
| `DELETE /api/relationships`                               | `relationships:write` | the tuple in the body (or the query), optional `reason`                       |
| `POST /api/relationships/check`                           | `relationships:read`  | `{ subject, relation, object }` → `{ allowed, path }`                         |
| `GET /api/relationships/objects?subject=&relation=&type=` | `relationships:read`  | `{ objects }`: where the subject has the relation                             |
| `GET /api/relationships/subjects?object=&relation=&type=` | `relationships:read`  | `{ subjects }`: who has the relation (usersets expanded)                      |
| `GET /api/me`                                             | (a session)           | the caller's [snapshot](./CHECKS.md#snapshots-client-hydration)               |
| `POST /api/me/check`                                      | (a session)           | `{ path, data? }` → the caller's decision                                     |
| `POST /api/me/relation`                                   | (a session)           | `{ relation, object }` → the caller's (`user:{id}`) `{ allowed, path }`       |
| `GET /config`                                             | (a session)           | SPA bootstrap: title, readonly, the principal and the actions it may run      |

- **The playground** checks a subject (its grants, and its stored role or the provider's from
  `lookupSubject`), a bare `role` (no subject, no grants), both (the role is the provider's; a stored
  role still wins unless `roleSource` is `"external"`) or neither (a guest). A denial is `200` with
  `allowed: false`.
- **Role sources** (ADR 0014): subject rows and details carry `effectiveRole` and
  `roleSource: "stored" | "provider" | "default"` (what decided it), as do `/api/me`, the check
  results and `/config`'s `principal`. `/config` and `GET /api/catalog` report the engine's
  `roleSource` (`"stored"` or `"external"`). With `"external"`, `PUT /api/subjects/:id` with a `role`
  (even `null`) is `409 ROLES_EXTERNAL` and writes nothing; name / email updates still work.
- **The runtime routes** (`/api/me`, `/api/me/check`) need only an authenticated principal and never
  reach the authorization provider. `/api/me/check` is advisory — `data` comes from the caller — so
  enforce on the server with the engine or a guard.

## Errors

Errors are JSON `{ error, code, … }`, mapped **by name** (so a class from another bundle still maps):

| Error                                          | Status             | `code`                                |
| ---------------------------------------------- | ------------------ | ------------------------------------- |
| `ValidationError`, malformed JSON              | 400                | `VALIDATION`                          |
| `UnknownPermissionError` / `UnknownRoleError`  | 400                | `UNKNOWN_PERMISSION` / `UNKNOWN_ROLE` |
| `NoSubjectError`, no session                   | 401                | `NO_SUBJECT`                          |
| `ForbiddenError`, an action not authorized     | 403                | `FORBIDDEN`                           |
| `HookDeniedError` (a `before` hook)            | its `status` (403) | `HOOK_DENIED`                         |
| `NotFoundError`                                | 404                | `NOT_FOUND`                           |
| `ExternalRolesError`, a role change, external  | 409                | `ROLES_EXTERNAL`                      |
| `ReadonlyError`, a write on a readonly panel   | 423                | `READONLY`                            |
| `RelationSchemaError` (ReBAC)                  | 400                | `INVALID_RELATION`                    |
| `RelationDepthError` (a chain past `maxDepth`) | 422                | `RELATION_DEPTH`                      |
| `AsyncRuleError` (a bug in a rule)             | 500                | `ASYNC_RULE`                          |

## Framework adapters

`@xtandard/permissions/{bun,elysia,elysia2,express,hono,next}` each export `permissionsPanel(options)`
(the handler mounted the framework's way; same options as above) and a `requirePermission` guard
for your own routes. The guard resolves the subject (your `subject(ctx)` resolver, or a `provider`),
decides the path with the engine (awaiting `asyncRule`s), and answers denials as JSON: **401**
`NO_SUBJECT` for a guest, **403** `FORBIDDEN` otherwise, with the decision. Allowed, it hands the
decision on. Options: `subject` or `provider`, `data(ctx)` (what the rule reads), `ctx(ctx)` (the
rules' context), `onDenied(denial, ctx)` (a redirect, an HTML page).

```ts
// Hono
app.route(
  "/permissions",
  hono.permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }),
);
app.post("/refunds", hono.requirePermission(perms, "billing.refund", { provider }), (c) =>
  c.json({ ok: true, reason: c.var.permission.reason }),
);

// Express (mount the panel before body parsers)
app.use(
  "/permissions",
  express.permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }),
);
app.post(
  "/refunds",
  express.requirePermission(perms, "billing.refund", { provider }),
  (req, res) => {
    res.json({ ok: true }); // req.permission / res.locals.permission hold the decision
  },
);

// Elysia 1.x (Elysia 2.x: @xtandard/permissions/elysia2)
new Elysia()
  .mount(
    "/permissions",
    elysia.permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }),
  )
  .post("/refunds", () => ({ ok: true }), {
    beforeHandle: elysia.requirePermission(perms, "billing.refund", { provider }),
  });

// Bun
const panel = bun.permissionsPanel({ permissions: perms, provider, basePath: "/permissions" });
const canPublish = bun.requirePermission(perms, "post.publish", {
  provider,
  data: async (request) => loadPost(new URL(request.url).searchParams.get("id")!),
});
Bun.serve({
  routes: {
    "/permissions/*": panel.fetch,
    "/api/publish": canPublish(async (request, decision) =>
      Response.json({ reason: decision.reason }),
    ),
  },
});
```

| Adapter   | Panel                                                                                           | Guard                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `bun`     | `panel.fetch` for `Bun.serve`                                                                   | `requirePermission(…)(handler)` → `(request, decision)`                                        |
| `hono`    | a `Hono` sub-app for `app.route`                                                                | middleware; `c.var.permission`                                                                 |
| `express` | an Express handler for `app.use`                                                                | middleware; `req.permission`, `res.locals.permission`                                          |
| `elysia`  | a handler for `.mount`; `permissionsElysia({ prefix, … })` declares every route for Eden treaty | `beforeHandle`; `ctx.permission`                                                               |
| `elysia2` | the same for Elysia 2.x                                                                         | the same                                                                                       |
| `next`    | `toNextHandler(panel)` → route exports                                                          | `withPermission(handler, { engine, path, … })`; `permissionsFromHeaders` for server components |

Next.js (App Router):

```ts
// lib/permissions.ts
export const panel = permissionsPanel({ permissions: perms, provider, basePath: "/permissions" });

// app/permissions/[[...path]]/route.ts
export const { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } = toNextHandler(panel);

// app/api/refund/route.ts
export const POST = withPermission(async () => Response.json({ ok: true }), {
  engine: perms,
  path: "billing.refund",
  provider,
});
```

Server components use `permissionsFromHeaders` ([REACT.md](./REACT.md#nextjs-helpers)). The guards'
type parameter checks `path` against your catalog.
