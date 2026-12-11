<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/xantiagoma/xtandard-permissions/main/docs/assets/lockup-horizontal-dark.svg" />
  <img src="https://raw.githubusercontent.com/xantiagoma/xtandard-permissions/main/docs/assets/lockup-horizontal-light.svg" alt="xtandard-permissions" width="560" />
</picture>

**Roles, grants and permission checks for TypeScript apps — as a library.**

Declare roles, the permissions an admin can grant and the rules each role runs once, in code. Keep
per-user grants in your own database, check synchronously with reasons on the server and in the
browser, and plug in the auth library you already use. Your database, your process — no
authorization server to run.

[![CI](https://github.com/xantiagoma/xtandard-permissions/actions/workflows/ci.yml/badge.svg)](https://github.com/xantiagoma/xtandard-permissions/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40xtandard%2Fpermissions)](https://www.npmjs.com/package/@xtandard/permissions)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
[![docs](https://img.shields.io/badge/docs-me.xantiagoma.com-a3e635)](https://me.xantiagoma.com/xtandard-permissions/)

**Documentation: [me.xantiagoma.com/xtandard-permissions](https://me.xantiagoma.com/xtandard-permissions/)** — guides and the full API reference.

</div>

> A check is pure code over loaded facts: one cached read, then a synchronous rule. Every decision
> says _why_ — which role, which grants, and whether a constant, a predicate or a missing rule
> decided.

## Contents

- [Why another permissions tool?](#why-another-permissions-tool)
- [Quick start](#quick-start)
- [The catalog](#the-catalog)
- [Checks](#checks)
- [Features](#features)
- [Storage](#storage)
- [Auth providers](#auth-providers)
- [better-auth plugin](#better-auth-plugin)
- [React](#react)
- [Admin panel](#admin-panel)
- [CLI and Docker](#cli-and-docker)
- [Subpath exports](#subpath-exports)
- [Documentation](#documentation)
- [Project status](#project-status)
- [The xtandard ecosystem](#the-xtandard-ecosystem)
- [License](#license)

## Why another permissions tool?

Every app ends up with `if (user.role === "admin")`, then "editors can publish their own posts",
then "give Ana refund rights until Friday", then "who granted that, and why?". The typed in-process
engines (CASL, permix, accesscontrol) store nothing and ship no admin UI; Casbin has storage but no
typed catalog; the Zanzibar-style systems (OpenFGA, SpiceDB, Permify, Cerbos) are servers to run; and
better-auth's access control checks static roles with no per-user grants or history
([research](./docs/research/landscape.md)).

`@xtandard/permissions` is the missing piece: a **typed catalog in code**, **per-user grants in any
storage** (unique and idempotent on every driver), **synchronous checks with reasons** evaluated by
`@xtandard/lib/policy` and permix, **auth-library integrations** (better-auth first), and an admin
panel — embedded in your app. **Relationship-based access** ("editors of the parent folder") runs
in-process too: a relation schema in the catalog, tuples in the same storage
([Relationships](./docs/REBAC.md), [ADR 0013](./docs/ADR/0013-rebac.md)); a Zanzibar server, policy
languages and identity stay out of scope ([non-goals](./docs/ADR/0012-non-goals.md)).

## Quick start

```sh
bun add @xtandard/permissions permix   # or npm i / pnpm add
```

```ts
// permissions.ts — the catalog: import it on the server, in the browser and in the panel
import { definePermissions } from "@xtandard/permissions/catalog";

export interface Post {
  id: string;
  authorId: string;
}

export const permissions = definePermissions<{
  post: ["read", { name: "publish"; type: Post; required: true }];
}>()({
  roles: ["guest", "member", "editor", "admin"], // least → most privileged
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["post:moderate"], // what an admin can grant one user
  rules: {
    guest: () => ({ post: { read: true, publish: () => false } }),
    member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => ({
      post: {
        read: true,
        publish: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () =>
          hasPermission(permissions, "post:moderate"),
        ),
      },
    }),
    editor: () => ({ post: { read: true, publish: () => true } }),
    admin: () => ({ post: { read: true, publish: () => true } }),
  },
});
```

```ts
// server.ts
import { createPermissions } from "@xtandard/permissions";
import { createPostgresStorage } from "@xtandard/permissions/storage/postgres";
import { Pool } from "pg";
import { permissions } from "./permissions";

export const perms = createPermissions({
  catalog: permissions,
  storage: createPostgresStorage({
    client: new Pool({ connectionString: process.env.DATABASE_URL }),
  }),
});

await perms.grant({
  subject: "user_1",
  permission: "post:moderate",
  actor: "admin_1",
  reason: "On call",
});

// In a handler: the subject as your auth library reports it.
const decision = await perms.check(
  { id: session.user.id, role: session.user.role },
  "post.publish",
  post,
);
if (!decision.allowed) return Response.json({ reason: decision.reason }, { status: 403 });
```

Full walkthrough: [Getting started](./docs/GETTING_STARTED.md).

## The catalog

Roles are ordered **least → most privileged**, and the order is a contract: several roles from an auth
library resolve to the most privileged one, and the default manager is the last role. `guestRole` is
for requests without a session; `defaultRole` for a signed-in user whose role is missing or unknown —
never "the first role". `assignable` is the closed list an admin can grant, so a typo can't create a
grant nobody reads. Rules are synchronous permix rules with combinators (`or`, `and`, `fieldEquals`,
`within`, …); app facts come in as `ctx`; `asyncRule` is the escape hatch for a rule that must do I/O;
`directGrants` lets a grant named like a path allow it outright. → [Catalog](./docs/CATALOG.md)

## Checks

```ts
await perms.can(subject, "post.publish", post); // boolean
await perms.check(subject, "post.publish", post); // { allowed, role, reason, explanation }

// Many checks: load once, then everything is synchronous.
const ability = await perms.ability(subject);
const publishable = posts.filter((post) => ability.can("post.publish", post));
```

`reason` is `role-rule`, `denied-by-rule`, `rule-threw`, `unknown-path` or `grant`; `explanation` is
the role, the grants the rule saw, and whether a constant, a predicate, a throw or a missing path
decided. A rule that returns a Promise never reads as "allowed": the synchronous ability throws
`AsyncRuleError`. An empty subject id is `NoSubjectError`, never a guest. → [Checks](./docs/CHECKS.md)

## Features

- **Typed end to end** — paths, checked data, roles, permissions and `ctx` are inferred from the
  catalog.
- **Grants are data** — one key per (subject, permission): unique on every driver, idempotent
  `grant()` / `revoke()`, optional expiry, a reason, and `grantedBy` as a plain id (deleting the admin
  never breaks a grant).
- **Relationships (ReBAC)** — a Zanzibar-style relation schema in the catalog (groups, nested
  folders, public links, block lists), tuples in your storage, `checkRelation` with the path that
  decided it, `listObjects` / `listRelationSubjects`, `requireRelation` guards, a panel view and
  `useRelation`. → [Relationships](./docs/REBAC.md)
- **History** — every grant, revoke, role change and relationship, newest first, paginated.
- **Stored or external roles** — `setRole()` overrides the auth library's role per subject (the
  panel's "make admin"), or `roleSource: "external"` leaves roles to the auth library, read by id
  with `lookupSubject`. → [Who owns roles](./docs/AUTH.md#who-owns-roles)
- **Hooks** — `before` (veto) / `after` (side effects) around every write. → [Hooks](./docs/HOOKS.md)
- **Audit and webhooks** — `permissions.granted` / `.revoked` / `.role_changed` /
  `.relationship_written` / `.relationship_deleted` into
  `@xtandard/audit` and `@xtandard/webhooks`. → [Ecosystem](./docs/ECOSYSTEM.md)
- **Entitlements-aware** — pass `@xtandard/entitlements` decisions as `ctx`: "the plan pays for it
  **and** the role allows it".
- **Cache with push invalidation** — per-subject, dropped on writes and on watchable storage events
  from other instances.
- **Testing** — an in-memory engine with a controllable clock. → [Testing](./docs/TESTING.md)

## Storage

The same KV contract and ten drivers as every xtandard product: memory, file, Redis, Postgres,
Drizzle (pg / mysql / sqlite), MongoDB, SQLite (`bun:sqlite`), libSQL / Turso, unstorage and
Cloudflare KV, each wrapped with the permissions defaults and run through the kit's storage
conformance **and** a grant conformance suite. → [Storage](./docs/STORAGE.md)

| Subpath                                                               | Peer             |
| --------------------------------------------------------------------- | ---------------- |
| `storage/memory` · `storage/file`                                     | —                |
| `storage/redis`                                                       | `redis`          |
| `storage/postgres`                                                    | `pg` or PGlite   |
| `storage/drizzle` + `drizzle/pg` · `drizzle/mysql` · `drizzle/sqlite` | `drizzle-orm`    |
| `storage/mongodb`                                                     | `mongodb`        |
| `storage/sqlite`                                                      | — (`bun:sqlite`) |
| `storage/libsql`                                                      | `@libsql/client` |
| `storage/unstorage`                                                   | `unstorage`      |
| `storage/cloudflare-kv`                                               | — (a binding)    |

## Auth providers

The engine doesn't authenticate anyone: a small `PermissionsAuthProvider` says who is calling and
which role their auth library gives them.

```ts
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
import { sessionProvider } from "@xtandard/permissions/auth/session";
import { jwtProvider } from "@xtandard/permissions/auth/jwt";

betterAuthProvider(auth, { mapRole: { user: "member" } }); // or roleSource: "organization"
sessionProvider({ getSession, map: (s) => ({ id: s.user.id, role: s.user.role }) }); // Auth.js, Clerk, Lucia, …
jwtProvider({ jwks: "https://idp.example.com/.well-known/jwks.json", audience: "my-api" });
```

`toKitAuth(provider, perms)` turns any of them into the kit's auth + authorization pair for panels and
routers. If the auth library owns roles, `createPermissions({ ..., ...externalRoles(provider) })`
makes them read-only here and resolves them by id. → [Auth](./docs/AUTH.md)

## better-auth plugin

```ts
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { permissions } from "@xtandard/permissions/better-auth";

export const auth = betterAuth({
  plugins: [admin(), permissions({ engine: perms, mapRole: { user: "member" } })],
});

// Client: authClient.permissions.{me,check,list,grant,revoke,history}, typed from your catalog.
import { permissionsClient } from "@xtandard/permissions/better-auth/client";
createAuthClient({ plugins: [permissionsClient<typeof perms>()] });
```

Six endpoints under `/api/auth/permissions/*`, no extra tables (grants live in the engine's storage,
so it works with every better-auth database adapter). → [Auth: better-auth](./docs/AUTH.md#better-auth)

## React

```tsx
import { Can, PermissionsProvider, useCan } from "@xtandard/permissions/react";

<PermissionsProvider catalog={permissions} snapshot={snapshot /* perms.snapshot(subject) */}>
  <Can path="post.publish" data={post} fallback={<span>Waiting for review</span>}>
    <PublishButton post={post} />
  </Can>
</PermissionsProvider>;
```

The browser rebuilds the subject's ability from a small snapshot and the **same** catalog, so every
`useCan` / `<Can>` is a local, synchronous call — no request per check. Hydrate it from SSR
(`perms.snapshot(subject)`, or `permissionsFromHeaders` in Next.js server components), from the
panel's `GET /api/me`, or from better-auth. `createPermissionsReact<typeof permissions>()` types every
path and its data. Client gates are UX; the server check stays the authority. → [React](./docs/REACT.md)

## Admin panel

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/xantiagoma/xtandard-permissions/main/docs/assets/screenshots/ui-subject-dark.png" />
  <img src="https://raw.githubusercontent.com/xantiagoma/xtandard-permissions/main/docs/assets/screenshots/ui-subject-light.png" alt="Admin panel, subject detail: effective role, grants with who granted them, when, why and until when, and recent history" width="800" />
</picture>

Subjects with their effective role and grants; grant (with a reason and an optional expiry), revoke
and change roles; the catalog; a **check playground** that shows the full explanation; and the
history. Mount it with one line per framework, guard your own routes with the same engine:

```ts
import { permissionsPanel, requirePermission } from "@xtandard/permissions/hono";

app.route(
  "/permissions",
  permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }),
);
app.post("/refunds", requirePermission(perms, "billing.refund", { provider }), (c) =>
  c.json({ ok: true }),
);
```

Adapters for Bun, Elysia (1 and 2), Express, Hono and Next.js; the panel as a React component with
`@xtandard/permissions/react/embed`. With `provider`, your auth library says who is calling and the
catalog's `managerRoles` say who may manage; operator accounts (`basicAuth` + `rolesAuthorization`)
work too. → [UI](./docs/UI.md) · [HTTP API](./docs/HTTP_API.md) ·
[Authorization](./docs/AUTHORIZATION.md)

## CLI and Docker

```sh
npx @xtandard/permissions serve --catalog ./src/permissions.ts --port 3006   # the panel, no Docker
xtandard-permissions grant --catalog ./permissions.ts --subject user_42 \
  --permission billing:refund --expires-at 2026-12-31T00:00:00Z --reason "ticket #123"
xtandard-permissions check --catalog ./permissions.ts --subject user_42 --path billing.refund  # exit 2 when denied

docker build -f apps/standalone/Dockerfile -t xtandard-permissions .
docker run -p 3000:3000 -v $PWD/permissions.ts:/app/permissions.ts \
  -e PERMISSIONS_CATALOG=/app/permissions.ts -e STORAGE_DRIVER=postgres -e DATABASE_URL=postgres://… \
  -e AUTH_MODE=basic -e AUTH_PASSWORD_HASH='<scrypt hash>' xtandard-permissions
```

`serve`, `check`, `grant`, `revoke`, `list`, `history`, `rel` (relationships: `write`, `delete`,
`check`, `list`, `objects`, `subjects`, `repair`) and `catalog` work on the same storage as your
app; the image serves the panel and the HTTP API with your catalog mounted. → [Deployment](./docs/DEPLOYMENT.md)

## Subpath exports

| Import                                                                   | What                                                              |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `@xtandard/permissions`                                                  | `createPermissions`, the catalog DSL, schemas, errors, contracts  |
| `@xtandard/permissions/catalog`                                          | `definePermissions`, `fromAuthorization` (browser- and edge-safe) |
| `@xtandard/permissions/storage/*` · `/drizzle/*`                         | storage drivers and Drizzle tables                                |
| `@xtandard/permissions/auth/{better-auth,session,jwt}`                   | auth providers                                                    |
| `@xtandard/permissions/better-auth` · `/better-auth/client`              | the better-auth server and client plugins                         |
| `@xtandard/permissions/bridges/audit` · `/bridges/webhooks`              | `@xtandard/audit` and `@xtandard/webhooks` bridges                |
| `@xtandard/permissions/hooks/log`                                        | a logging hook                                                    |
| `@xtandard/permissions/{bun,elysia,elysia2,express,hono,next}`           | the admin panel + `requirePermission` guards                      |
| `@xtandard/permissions/auth/{none,basic,delegated}` · `/authorization/*` | panel auth and authorization, `permissionsAuthorization`          |
| `@xtandard/permissions/react` · `/react/embed`                           | hooks + `<Can>`; the embedded admin panel                         |
| `@xtandard/permissions/testing`                                          | an in-memory engine with a test clock                             |

The `xtandard-permissions` bin is the CLI.

## Documentation

[Getting started](./docs/GETTING_STARTED.md) · [Catalog](./docs/CATALOG.md) ·
[Checks](./docs/CHECKS.md) · [Relationships](./docs/REBAC.md) · [Storage](./docs/STORAGE.md) · [Auth](./docs/AUTH.md) ·
[Authorization](./docs/AUTHORIZATION.md) · [Hooks](./docs/HOOKS.md) ·
[Ecosystem](./docs/ECOSYSTEM.md) · [HTTP API](./docs/HTTP_API.md) · [UI](./docs/UI.md) ·
[React](./docs/REACT.md) · [Deployment](./docs/DEPLOYMENT.md) ·
[Architecture](./docs/ARCHITECTURE.md) · [Testing](./docs/TESTING.md) ·
[Releases](./docs/RELEASES.md) · [Brand](./docs/BRAND.md) ·
[Decisions (ADRs)](./docs/ADR/README.md)

## Project status

`0.x` (ZeroVer): the API is stabilizing; minor versions may break, patches don't. See the
[CHANGELOG](./CHANGELOG.md).

## The xtandard ecosystem

`@xtandard/permissions` is one of a family of open-source, MIT-licensed projects that share the xtandard name. They are independent of each other: use any of them on its own. The products share their building blocks through `@xtandard/kit`, a regular dependency you never install or configure yourself.

| Project                                    | What it is                                                                                                                                                                                                                | Links                                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`@xtandard/permissions`** (this package) | An embeddable permissions service: a typed catalog of roles and assignable permissions in code, per-user grants in any storage, synchronous checks with reasons, auth-library integrations and an admin panel             | [Docs](https://me.xantiagoma.com/xtandard-permissions/) · [GitHub](https://github.com/xantiagoma/xtandard-permissions) · [npm](https://www.npmjs.com/package/@xtandard/permissions)    |
| **`@xtandard/entitlements`**               | An embeddable entitlements, plans and usage-metering engine: typed catalog, atomic metering, any billing provider, admin UI and customer portal                                                                           | [Docs](https://me.xantiagoma.com/xtandard-entitlements/) · [GitHub](https://github.com/xantiagoma/xtandard-entitlements) · [npm](https://www.npmjs.com/package/@xtandard/entitlements) |
| **`@xtandard/events`**                     | An embeddable product-analytics engine: Segment-compatible ingest, identity resolution for users and accounts, trends, funnels, retention and timelines on your own Postgres or SQLite, admin panel and per-tenant widget | [Docs](https://me.xantiagoma.com/xtandard-events/) · [GitHub](https://github.com/xantiagoma/xtandard-events) · [npm](https://www.npmjs.com/package/@xtandard/events)                   |
| **`@xtandard/kit`**                        | The shared building blocks of the xtandard products: storage drivers and conformance suite, auth, HTTP plumbing, adapters, admin shell and tooling                                                                        | [Docs](https://me.xantiagoma.com/xtandard-kit/) · [GitHub](https://github.com/xantiagoma/xtandard-kit) · [npm](https://www.npmjs.com/package/@xtandard/kit)                            |
| **`@xtandard/lib`**                        | Lightweight, type-safe TypeScript utilities with a zero-dependency core                                                                                                                                                   | [Docs](https://me.xantiagoma.com/xtandard/) · [GitHub](https://github.com/xantiagoma/xtandard) · [npm](https://www.npmjs.com/package/@xtandard/lib)                                    |
| **`@xtandard/flags`**                      | A self-hosted, embeddable, OpenFeature-compatible feature-flag control plane with pluggable storage                                                                                                                       | [Docs](https://me.xantiagoma.com/xtandard-flags/) · [GitHub](https://github.com/xantiagoma/xtandard-flags) · [npm](https://www.npmjs.com/package/@xtandard/flags)                      |
| **`@xtandard/webhooks`**                   | A self-hosted, embeddable, Standard Webhooks-compliant outbound-webhooks control plane: a Svix alternative as a library                                                                                                   | [Docs](https://me.xantiagoma.com/xtandard-webhooks/) · [GitHub](https://github.com/xantiagoma/xtandard-webhooks) · [npm](https://www.npmjs.com/package/@xtandard/webhooks)             |
| **`@xtandard/audit`**                      | A self-hosted, embeddable, tamper-evident audit-log control plane for B2B SaaS: a WorkOS Audit Logs alternative as a library                                                                                              | [Docs](https://me.xantiagoma.com/xtandard-audit/) · [GitHub](https://github.com/xantiagoma/xtandard-audit) · [npm](https://www.npmjs.com/package/@xtandard/audit)                      |
| **`@xtandard/links`**                      | Self-hosted, embeddable branded short links with click analytics, conversion attribution and deep links: a Dub / Bitly alternative as a library                                                                           | [Docs](https://me.xantiagoma.com/xtandard-links/) · [GitHub](https://github.com/xantiagoma/xtandard-links) · [npm](https://www.npmjs.com/package/@xtandard/links)                      |
| **`@xtandard/xyte`**                       | A Zyte API-compatible `/v1/extract` client and server that runs on any proxy provider, or none                                                                                                                            | [Docs](https://me.xantiagoma.com/xyte/) · [GitHub](https://github.com/xantiagoma/xyte) · [npm](https://www.npmjs.com/package/@xtandard/xyte)                                           |
| **xtandard-image**                         | A self-hosted image and video processing server in Go and libvips: imgproxy-compatible URLs plus the imgix, Cloudinary, ImageKit, Cloudflare and Thumbor dialects, with a TypeScript client (`@xtandard/image`)           | [Docs](https://me.xantiagoma.com/xtandard-image/) · [GitHub](https://github.com/xantiagoma/xtandard-image) · [npm](https://www.npmjs.com/package/@xtandard/image)                      |

### Related

- [drizzle-cursor](https://github.com/xantiagoma/drizzle-cursor): cursor-based pagination for Drizzle ORM
- [drizzle-audit](https://github.com/xantiagoma/drizzle-audit): configurable audit logging for Drizzle ORM — pairs with `@xtandard/audit/drizzle-audit` to give customers a verifiable log

## License

[MIT](./LICENSE)
