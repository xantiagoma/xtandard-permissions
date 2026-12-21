# Auth integration

`@xtandard/permissions` does not authenticate anyone. It asks your auth library **who is calling**
and **what role it gives them**, through a small contract (ADR 0006), and ships three
implementations of it plus a better-auth plugin (ADR 0007). The better-auth, session, JWT,
delegated and custom-provider samples on this page compile: they live in
[`examples/docs-snippets/`](../examples/docs-snippets/).

| You use                             | Import                                     | What you get                                        |
| ----------------------------------- | ------------------------------------------ | --------------------------------------------------- |
| better-auth                         | `@xtandard/permissions/better-auth`        | a server plugin: `/api/auth/permissions/*`          |
| better-auth (client)                | `@xtandard/permissions/better-auth/client` | `authClient.permissions.*`, typed                   |
| better-auth, for the panel / router | `@xtandard/permissions/auth/better-auth`   | `betterAuthProvider(auth)`                          |
| Auth.js, Clerk, Lucia, your own     | `@xtandard/permissions/auth/session`       | `sessionProvider({ getSession, map })`              |
| a JWT (Bearer header or cookie)     | `@xtandard/permissions/auth/jwt`           | `jwtProvider({ secret \| jwks, … })` (peer: `jose`) |

## The contract

```ts
interface PermissionsAuthProvider {
  /** `null` = no session. Throwing = a server error (500), never "no session". */
  getSubject(request: Request): Promise<SubjectIdentity | null> | SubjectIdentity | null;
  /** May this subject grant, revoke, set roles? Default: its effective role is in `managerRoles`. */
  canManage?(subject: PermissionsSubject, request: Request): boolean | Promise<boolean>;
  /** A subject by id, without a request (ADR 0014): the engine's `lookupSubject`. */
  lookupSubject?(id: string): Promise<SubjectIdentity | null> | SubjectIdentity | null;
}

interface SubjectIdentity {
  id: string; // never empty
  role?: string | readonly string[] | null; // raw: "admin", "admin,user", ["admin", "editor"]
  name?: string;
  email?: string;
  attributes?: Record<string, unknown>; // visible to rules as user.attributes
}
```

The **effective role** of a subject is, in order:

1. the role stored with `perms.setRole()` (the admin panel), if any — unless the engine's
   `roleSource` is `"external"` (see [Who owns roles](#who-owns-roles));
2. the role the provider reports — with the identity, else from `lookupSubject(id)` — parsed by the
   catalog: a comma list or an array is split, unknown roles are ignored, several known roles → the
   most privileged one;
3. the catalog's `defaultRole` when none is known.

Checks, snapshots and the panel report which one decided: `roleSource: "stored" | "provider" |
"default"`. A request without a subject checks as the `guestRole` and gets a 401 on anything that
needs a subject.

Every bundled provider takes `mapRole`, which renames the library's roles before the catalog sees
them — a map (`{ user: "member", "org:admin": "admin" }`; unmapped roles pass through) or a function
(return `null` to drop a role) — and `canManage`, which overrides the manager check.

## Who owns roles

If your auth library already stores roles (better-auth's admin plugin, a JWT claim, a session
field), tell the engine, and give it a way to read them by id:

```ts
import { createPermissions, externalRoles } from "@xtandard/permissions";
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";

const provider = betterAuthProvider(auth, { mapRole: { user: "member" } });
const perms = createPermissions({ catalog, storage, ...externalRoles(provider) });
// = { roleSource: "external", lookupSubject: provider.lookupSubject }
```

- **`roleSource: "external"`**: the provider owns roles. Stored roles are ignored, `setRole()`
  throws `ExternalRolesError` (HTTP `409 ROLES_EXTERNAL`) and the panel shows roles read-only.
  `"stored"` (the default) keeps the 0.1 behaviour: a role set in the panel wins over the provider's.
- **`lookupSubject(id)`**: who is `id`, according to the provider? The caller's role comes from the
  request, but a check by id (`perms.check("user_1", …)`), the playground and the panel's subject
  pages have no session to read: without a lookup they see `defaultRole`. It runs in both modes, only
  when the identity carries no `role`, and its answers share the engine's per-subject cache.

| Provider             | `lookupSubject`                                                                    |
| -------------------- | ---------------------------------------------------------------------------------- |
| `betterAuthProvider` | built in: `(await auth.$context).internalAdapter.findUserById(id)`, same `mapRole` |
| `sessionProvider`    | your `lookup: (id) => …` option (a user table, the library's admin API)            |
| `jwtProvider`        | your `lookup: (id) => …` option (a token only describes its bearer)                |
| your own             | implement `lookupSubject(id)` on the provider                                      |

### better-auth: the engine comes first

In the usual better-auth setup the engine exists **before** the auth instance: the server plugin
(`permissions({ engine })`, and a `customSession` that calls the engine) takes it, while
`externalRoles(betterAuthProvider(auth))` would need `auth`. Pass a getter instead of the instance:
`betterAuthProvider(() => auth)` resolves it only when a request or a lookup runs, by which time
`auth` exists.

```ts
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { createPermissions, externalRoles } from "@xtandard/permissions";
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
import { permissions } from "@xtandard/permissions/better-auth";

// 1. The provider and the engine, before `auth` exists.
export const provider = betterAuthProvider(() => auth, { mapRole: { user: "member" } });
export const perms = createPermissions({ catalog, storage, ...externalRoles(provider) });

// 2. The auth instance, with the plugin that needs the engine.
export const auth = betterAuth({
  // database, emailAndPassword, …
  plugins: [admin(), permissions({ engine: perms, mapRole: { user: "member" } })],
});

// 3. The panel and your routes use the same provider.
// createFetchHandler({ permissions: perms, provider })
```

Calling the getter before `auth` is assigned (e.g. a check at import time) throws a clear error
instead of reading `undefined`. Passing the instance (`betterAuthProvider(auth)`) still works when
`auth` already exists.

A lookup that throws fails the check (a 500, never an allow); the panel's subject list logs it and
shows the subject's default role. With `roleSource: "organization"`, `betterAuthProvider`'s lookup
returns no role: an organization role needs the session's active organization.

### Using a provider with the panel and router

`toKitAuth(provider, perms)` adapts a provider to the kit's `AuthProvider` + `AuthorizationProvider`,
which `createFetchHandler`, the adapters and the panel take unchanged:

```ts
import { betterAuthProvider, toKitAuth } from "@xtandard/permissions/auth/better-auth";

const { auth, authorization } = toKitAuth(betterAuthProvider(betterAuthInstance), perms);
createFetchHandler({ permissions: perms, auth, authorization });

// The same, done by the handler: pass the provider (and toKitAuth's options).
createFetchHandler({ permissions: perms, provider: betterAuthProvider(betterAuthInstance) });
```

The framework guards take the provider too: `requirePermission(perms, "billing.refund", { provider })`
([HTTP_API.md](./HTTP_API.md#framework-adapters)).

- The principal is `{ id, name, email, roles: [effectiveRole], metadata: { subject, identity } }`
  (`identity` is what the provider reported; `identityOf(principal)` reads it).
- Mutating panel actions (`grants:write`, `roles:write`) need `canManage`. Read actions (catalog,
  subjects, grants, history, the check playground) need `canRead`, which defaults to `canManage`:
  the panel lists every subject's grants. Pass `toKitAuth(provider, perms, { canRead })` to open the
  read side wider.
- The runtime routes (`/api/me`, `/api/me/check`) only need a subject.
- `kit.subject(request)` resolves the caller with its effective role, and `kit.canManage(subject,
request)` gives the manage decision, for your own routes.

### Reusing the principal your framework resolved

When your framework already knows the user (an Elysia `derive`, a Hono middleware, passport),
`delegatedAuth` from `@xtandard/permissions/auth/delegated` hands it to the panel instead of a
provider. `authenticate(request, ctx, context)` receives the framework context the request arrived
with: the adapters attach it (`permissionsElysia`, Elysia 1 and 2: Elysia's handler context with
what `derive` / `resolve` added; `hono.permissionsPanel`: `c`; `express.permissionsPanel`: `req`).
It is `undefined` for `Bun.serve`, `Elysia.mount` and Next.js, so read the request there. `context`
is `{ adapter, ctx }`, for one resolver serving several frameworks; type `ctx` with the generic.

```ts
import type { Principal } from "@xtandard/permissions";
import { delegatedAuth } from "@xtandard/permissions/auth/delegated";
import { rolesAuthorization } from "@xtandard/permissions/authorization/roles";

const authorization = rolesAuthorization(); // principal.roles: viewer / manager / admin

// Elysia: derive the user once, on the app, before the permissions plugin.
new Elysia()
  .derive(async ({ headers }) => ({ user: await sessionUser(headers.cookie) }))
  .use(
    elysia.permissionsElysia({
      permissions: perms,
      prefix: "/permissions",
      auth: delegatedAuth<{ user: Principal | null }>({
        authenticate: (_request, ctx) => ctx?.user ?? null,
      }),
      authorization,
    }),
  );

// Hono: a middleware sets it; the panel reads `c.get("user")`.
type Env = { Variables: { user: Principal | null } };
honoApp.route(
  "/permissions",
  hono.permissionsPanel({
    permissions: perms,
    basePath: "/permissions",
    auth: delegatedAuth<Context<Env>>({ authenticate: (_request, c) => c?.get("user") ?? null }),
    authorization,
  }),
);

// Express: passport's `req.user`, or `res.locals`.
express.permissionsPanel({
  permissions: perms,
  basePath: "/permissions",
  auth: delegatedAuth<ExpressRequest & { user?: Principal }>({
    authenticate: (_request, req) => req?.user ?? req?.res?.locals.user ?? null,
  }),
  authorization,
});
```

With Elysia, register `derive` on the app before `.use(…)` (or with `{ as: "global" }`) so it
reaches the plugin's routes. A resolver that takes only `request` keeps working. If you build the
`Request` for the panel yourself, attach the context with `setRequestContext` from
`@xtandard/kit/adapters/node`.

## better-auth

### Server plugin

```ts
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { permissions } from "@xtandard/permissions/better-auth";
import { perms } from "./permissions"; // createPermissions({ catalog, storage })

export const auth = betterAuth({
  emailAndPassword: { enabled: true },
  plugins: [
    admin(), // optional: gives users a `role` ("user" by default, "admin", or "admin,user")
    permissions({ engine: perms, mapRole: { user: "member" } }),
  ],
});
```

| Endpoint                   | Server API                       | Who may call                                     |
| -------------------------- | -------------------------------- | ------------------------------------------------ |
| `GET /permissions/me`      | `auth.api.getPermissions`        | any session                                      |
| `POST /permissions/check`  | `auth.api.checkPermission`       | any session; `subject` other than yours: manager |
| `GET /permissions/list`    | `auth.api.listPermissionGrants`  | your own grants; anything else: manager          |
| `POST /permissions/grant`  | `auth.api.grantPermission`       | manager                                          |
| `POST /permissions/revoke` | `auth.api.revokePermission`      | manager                                          |
| `GET /permissions/history` | `auth.api.listPermissionHistory` | your own history; anything else: manager         |

- `/permissions/me` returns `{ subject, canManage, snapshot }`. `snapshot` is what the React
  provider hydrates from, so a server component can pass it down without a second request.
- No session → `401 UNAUTHORIZED`. Not a manager → `403 PERMISSIONS_FORBIDDEN`. Unknown permission →
  `400 PERMISSIONS_UNKNOWN_PERMISSION`. Read-only engine → `423 PERMISSIONS_READONLY`.
- The actor of a grant or revoke is the caller's user id.
- The plugin adds no tables. Grants live in the engine's storage, so it works with every better-auth
  database adapter and never puts a foreign key on `user`.
- Options: `canManage(subject, request)`, `mapRole`, and `mapSubject(session, request)` to build the
  subject yourself (for example from an organization role: call `auth.api.getActiveMemberRole`
  there).

### Client plugin

```ts
import { createAuthClient } from "better-auth/react";
import { permissionsClient } from "@xtandard/permissions/better-auth/client";
import type { perms } from "./server/permissions";

export const authClient = createAuthClient({ plugins: [permissionsClient<typeof perms>()] });

const { data } = await authClient.permissions.check({ path: "post.publish" });
await authClient.permissions.grant({ subject: userId, permission: "post:moderate" });
const { data: mine } = await authClient.permissions.list({ query: { subject: myId } });
```

`permissionsClient<typeof perms>()` carries your catalog's role and permission types into the
responses. It imports nothing from the server at runtime.

### Provider (panel and router)

`betterAuthProvider(auth, { mapRole?, canManage?, roleSource?, attributes? })` reads
`auth.api.getSession({ headers })`:

- `roleSource: "user"` (default): the admin plugin's `user.role`.
- `roleSource: "organization"`: the caller's member role in `session.activeOrganizationId` (needs the
  organization plugin; without an active organization the role is `defaultRole`). The subject is
  still the user; `activeOrganizationId` is in `attributes`. (This option picks where better-auth's
  role comes from; the engine's `roleSource` decides who owns roles.)
- `provider.lookupSubject(id)` reads the user server-side (no headers) for the engine's
  `lookupSubject`: see [Who owns roles](#who-owns-roles).

## Auth.js

Auth.js has no role until your callbacks add one:

```ts
// auth.ts
export const { auth, handlers } = NextAuth({
  callbacks: {
    jwt({ token, user }) {
      if (user) token.role = user.role;
      return token;
    },
    session({ session, token }) {
      session.user.id = token.sub!;
      session.user.role = token.role;
      return session;
    },
  },
});
```

Next.js (`auth()` reads the request itself):

```ts
import { sessionProvider } from "@xtandard/permissions/auth/session";
import { auth } from "@/auth";

export const provider = sessionProvider({
  getSession: () => auth(),
  map: (s) =>
    s.user?.id
      ? { id: s.user.id, role: s.user.role, name: s.user.name, email: s.user.email }
      : null,
});
```

Any other framework (`@auth/core`; this is what `@auth/express`'s `getSession` does):

```ts
import { Auth } from "@auth/core";

export const provider = sessionProvider({
  getSession: async (request) => {
    const url = new URL("/auth/session", request.url); // your Auth.js basePath
    const response = await Auth(new Request(url, { headers: request.headers }), authConfig);
    const data = await response.json();
    return data && Object.keys(data).length ? data : null;
  },
  map: (s) => (s.user?.id ? { id: s.user.id, role: s.user.role } : null),
});
```

## Clerk

```ts
import { createClerkClient } from "@clerk/backend";

const clerk = createClerkClient({ secretKey, publishableKey });

export const provider = sessionProvider({
  getSession: async (request) => {
    const state = await clerk.authenticateRequest(request, { authorizedParties: [origin] });
    return state.isAuthenticated ? state.toAuth() : null;
  },
  // orgRole is "org:admin" / "org:member"; an app role usually comes from publicMetadata through a
  // session-token claim (Dashboard → Sessions → customize: { "metadata": "{{user.public_metadata}}" }).
  map: (a) => ({ id: a.userId, role: a.orgRole ?? a.sessionClaims?.metadata?.role }),
  mapRole: { "org:admin": "admin", "org:member": "member" },
});
```

Keep the role claim small: Clerk's session cookie leaves room for about 1.2 KB of custom claims.

## Lucia-style session tables

```ts
export const provider = sessionProvider({
  getSession: (request) => {
    const token = parseCookies(request.headers.get("cookie"))["session"];
    return token ? validateSessionToken(token) : null; // → { session, user } | null
  },
  map: ({ user }) => ({ id: user.id, role: user.role, email: user.email }),
});
```

## JWT

```ts
import { jwtProvider } from "@xtandard/permissions/auth/jwt";

// Your own HS256 tokens, from the Authorization header or the `token` cookie:
jwtProvider({ secret: process.env.JWT_SECRET!, issuer: "my-app", cookie: "token" });

// An identity provider's tokens, verified against its key set:
jwtProvider({
  jwks: "https://idp.example.com/.well-known/jwks.json",
  issuer: "https://idp.example.com/",
  audience: "my-api",
  roleClaim: "https://my-app.example.com/roles",
});
```

- Needs the optional peer `jose` (loaded on first use; a clear error names it if it is missing).
- `secret` accepts `HS256` only unless you pass `algorithms`. `jwks` is a URL (fetched and cached by
  `jose`) or an inline `{ keys: [...] }`.
- The default mapping: `sub` → id, `role` (or `roles`, or `roleClaim`) → role, `name`, `email`. Pass
  `map(claims, request)` to read anything else; return `null` to treat a valid token as anonymous.
- An invalid, expired or wrongly-signed token is **no session** (401 / guest), never a 500. A JWKS
  endpoint that times out is a 500: it says nothing about the caller.
- `lookup: (id) => …` gives the provider a `lookupSubject` (roles split and mapped like the claims'),
  for subjects other than the token's bearer: see [Who owns roles](#who-owns-roles).

## Writing your own provider

```ts
const provider: PermissionsAuthProvider = {
  async getSubject(request) {
    const user = await myAuth.userFromRequest(request);
    return user ? { id: user.id, role: user.roles, email: user.email } : null;
  },
  canManage: (subject) => subject.role === "admin" || subject.attributes?.["staff"] === true,
};
```

Return `null` for "no session". Throw only for real failures. Never return an empty id: `toKitAuth`
treats it as a bug (`NoSubjectError`).

The helpers the bundled providers use are exported from the root and every `auth/*` subpath:
`splitRoles(raw)` (a comma list or an array → trimmed roles) and `normalizeRoles(raw, mapRole)`
(split, then rename through a `RoleMapper`; `null` when nothing is left).
