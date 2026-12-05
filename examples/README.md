# Examples

Each example is a small, standalone project with a README and a `src/demo.ts` that exercises it end
to end and exits 0. They share one catalog — [`shared/catalog.ts`](./shared/catalog.ts): a
publishing app with the roles **guest** (no session) → **member** (the default) → **editor** →
**admin** (manages permissions), the assignable permissions **`post:moderate`** and
**`billing:refund`**, and data rules on ownership (members edit, publish and delete their own posts;
project owners manage their projects) — and the same demo users ([`shared/data.ts`](./shared/data.ts),
seeded by [`shared/users.ts`](./shared/users.ts)):

| User        | Auth-library role | Stored here     | Grants           |
| ----------- | ----------------- | --------------- | ---------------- |
| `usr_ada`   | admin             | —               | —                |
| `usr_bruno` | member            | role **editor** | —                |
| `usr_chen`  | member            | —               | —                |
| `usr_dana`  | member            | —               | `post:moderate`  |
| `usr_emil`  | member            | —               | `billing:refund` |

| Example                                 | What it shows                                                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [`hono/`](./hono)                       | Panel at `/permissions`, `requirePermission` on a data-rule route (`post.publish`) and a granted one (refunds).  |
| [`elysia/`](./elysia)                   | The same with Elysia 1: the typed panel plugin, `beforeHandle` guards, an Eden treaty client.                    |
| [`elysia2/`](./elysia2)                 | The same with Elysia 2 (`@xtandard/permissions/elysia2`, `@elysia/eden`).                                        |
| [`express/`](./express)                 | The same with Express 5 (panel mounted **before** the body parser).                                              |
| [`bun/`](./bun)                         | No framework: `Bun.serve` routes, `requirePermission(…)(handler)`.                                               |
| [`next/`](./next)                       | Next.js App Router: `toNextHandler` catch-all, `withPermission` route handlers, a server component → `<Can>`.    |
| [`better-auth/`](./better-auth)         | A real `betterAuth()` with the admin plugin + the permissions server and client plugins: sign up, grant, check.  |
| [`react-app/`](./react-app)             | Vite + React: `PermissionsProvider`, `useCan`, `<Can>` over the `/api/me` snapshot, `<PermissionsDashboard>`.    |
| [`jwt/`](./jwt)                         | `jwtProvider` + `toKitAuth` protecting the panel (admins write, editors read) and routes; bad tokens → 401.      |
| [`storage-drivers/`](./storage-drivers) | One grant scenario over memory / file / SQLite / libSQL / Postgres (PGlite) / unstorage (+ Redis).               |
| [`rebac/`](./rebac)                     | Relationships (ReBAC): nested teams and folders, `requireRelation`, `listObjects`, a rule over preloaded tuples. |
| [`ecosystem/`](./ecosystem)             | Entitlements × permissions through the rules' `ctx`, the audit / webhooks bridges, authorizing another panel.    |

Every server example except `rebac/` (its own Drive-like catalog) has the same routes, so their demos run the same scenario
([`shared/scenario.ts`](./shared/scenario.ts)): the panel open to the admin only (`403` for a member,
`401` without a session), the ownership rule deciding `post.publish` (and a stored role and a grant
widening it), `billing:refund` granted in the panel — idempotently — and revoked again, the
caller's snapshot from `/api/me`, and a history naming the admin as actor.

## Run from the repo root

```bash
bun install                            # once, at the repo root
bun run examples:hono                  # a server on a free port → http://localhost:3000/permissions
bun run examples:hono --demo           # its non-interactive demo; exits 0 on success
bun run examples:demos                 # every demo, one after another
```

Names: `hono`, `elysia`, `elysia2`, `express`, `bun`, `next`, `better-auth`, `react-app`, `jwt`,
`storage-drivers`, `rebac`, `ecosystem`. `bun run test` runs every demo too (`test/examples.test.ts`).

In this repo the examples run **from source** — no build, no per-example install:
[`tsconfig.json`](./tsconfig.json) maps every `@xtandard/permissions/*` import to `src/` (Bun honors
tsconfig `paths` at runtime, and `bun run typecheck:examples` checks them), and framework packages
resolve from the root `node_modules`. Exceptions: `next` installs Next.js into the example on first
run, `elysia2` runs with its own tsconfig so `elysia` resolves to Elysia 2, and `react-app`'s
`vite.config.ts` aliases the browser entry points to `src/` (Vite doesn't read tsconfig `paths`).
The admin UI is a built bundle — run `bun run build` once to see it; the APIs and demos work without
it.

The signed-in user is a stand-in for your auth: the `x-user-id` header or the `demo_user` cookie,
read by `demoAuth` ([`shared/users.ts`](./shared/users.ts)), a `sessionProvider`. The `better-auth/`
and `jwt/` examples use the real providers.

## Copying an example out

Each example's `package.json` depends on `"@xtandard/permissions": "file:../.."` plus its framework.
Copy the folder and [`shared/`](./shared) next to it, swap the dependency for the published version
(`"@xtandard/permissions": "^0.1.0"`), `bun install`, then `bun run start` / `bun run demo`. For
`next`, also drop the in-repo `paths` from its `tsconfig.json` and `turbopack.root` from
`next.config.mjs`; for `elysia2`, delete its `tsconfig.json`.

[`docs-snippets/`](./docs-snippets) is not an example: it holds the docs' code samples, typechecked
by `bun run typecheck`.
