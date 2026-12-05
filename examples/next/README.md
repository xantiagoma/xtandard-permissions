# Next.js (App Router) × @xtandard/permissions

The panel as a catch-all route, guarded route handlers, and a server component that hydrates a
client component from the user's snapshot — no `next` import from the library
([`lib/permissions.ts`](./lib/permissions.ts)).

## What's here

- **[`lib/permissions.ts`](./lib/permissions.ts)** — one engine and one `permissionsPanel(…)` per
  process, kept on `globalThis` so dev hot reloads don't build a second one. Pins `uiDir`: bundlers
  rewrite `import.meta.url`, so the panel is told where the built admin UI lives.
- **[`app/permissions/[[...path]]/route.ts`](./app/permissions/[[...path]]/route.ts)** —
  `export const { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } = toNextHandler(panel)`.
- **[`app/api/posts/[id]/publish/route.ts`](./app/api/posts/[id]/publish/route.ts)** —
  `withPermission(handler, { engine, path: "post.publish", provider, data })`: the handler receives
  `{ permission }`; denials answer `401` / `403` JSON.
- **[`app/api/refunds/route.ts`](./app/api/refunds/route.ts)** — the same guard on `billing.refund`.
- **[`app/page.tsx`](./app/page.tsx)** — a server component: `permissionsFromHeaders(perms, provider,
headers)` resolves the caller, `perms.snapshot(…)` is handed to
  **[`app/post-actions.tsx`](./app/post-actions.tsx)**, a client component where
  `<PermissionsProvider snapshot>` and `<Can>` decide locally (the ownership rule included).

The signed-in user is the `x-user-id` header / `demo_user` cookie (route handlers) or `?user=` (the
page) — your session in a real app (`await headers()` from `next/headers`).

## Run it

```bash
bun run examples:next          # from the repo root: installs next on first use, then next dev
bun run examples:next --demo   # calls the route handlers and renders the page under Bun; exits 0
```

In this repo, [`tsconfig.json`](./tsconfig.json) `paths` point the package at its source and
[`next.config.mjs`](./next.config.mjs) widens Turbopack's root to the repository, so `next dev`
needs no build of the library (only `bun run build` for the admin UI bundle). Copied out: delete
those `paths` and `turbopack.root`, copy `../shared` along, `bun install`, `bun run dev`.

## The demo

App Router route handlers are plain `(Request, context) => Response` functions, so
[`src/demo.ts`](./src/demo.ts) imports them, routes requests to them like Next would, runs the
shared scenario ([`../shared/scenario.ts`](../shared/scenario.ts)), then renders the server component
with `react-dom/server` and checks which `<Can>` gates opened for Chen (own post) and Dana
(`post:moderate`: all posts).
