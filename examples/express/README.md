# Express × @xtandard/permissions

The panel and two guarded routes in an Express 5 app ([`src/app.ts`](./src/app.ts)).

## What's here

- **`/permissions`** — `app.use("/permissions", permissionsPanel({ permissions, provider, basePath }))`,
  mounted **before** `express.json()`: the panel reads the raw request body itself.
- **`POST /api/posts/:id/publish`** — `requirePermission(perms, "post.publish", { provider, data:
(req) => POSTS[req.params.id] })`: members publish their own posts; `post:moderate` publishes any.
- **`POST /api/refunds`** — `requirePermission(perms, "billing.refund", { provider })`. The allowing
  decision is on `req.permission` (and `res.locals.permission`).
- **`GET /`** — the demo page (pick a user, call the routes).

Denials answer JSON: `401 { code: "NO_SUBJECT" }` without a session, `403 { code: "FORBIDDEN",
reason }` otherwise.

## Run it

```bash
bun run examples:express          # → http://localhost:3000 (panel at /permissions)
bun run examples:express --demo   # listens on a free port and runs the scenario over HTTP; exits 0
```

Build once at the root (`bun run build`) to see the admin UI. Copied out: copy `../shared` along,
`bun install`, `bun run start` / `bun run demo`.

## The demo

[`src/demo.ts`](./src/demo.ts) starts the app on port 0 and runs the shared scenario
([`../shared/scenario.ts`](../shared/scenario.ts)) over real HTTP — the same steps as the other
adapters.
