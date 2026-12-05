# Elysia × @xtandard/permissions

Elysia 1.x with the **typed** panel plugin and `beforeHandle` guards ([`src/app.ts`](./src/app.ts)).

## What's here

- **`permissionsElysia({ prefix: "/permissions", permissions, provider })`** — the panel as a plugin
  that declares every route, so **Eden treaty** infers the whole HTTP API
  (`treaty(app).permissions.api.grants.post({ subject, permission })`).
- **`POST /api/posts/:id/publish`** — `beforeHandle: requirePermission(perms, "post.publish", {
provider, data: (ctx) => POSTS[ctx.params.id] })`: the ownership rule.
- **`POST /api/refunds`** — `beforeHandle: requirePermission(perms, "billing.refund", { provider })`.
  The allowing decision is `ctx.permission`.
- **`GET /`** — the demo page.

For Elysia 2, see [`../elysia2`](../elysia2) (`@xtandard/permissions/elysia2`).

## Run it

```bash
bun run examples:elysia          # → http://localhost:3000 (panel at /permissions)
bun run examples:elysia --demo   # in-process via app.handle + an Eden client; exits 0
```

## The demo

[`src/demo.ts`](./src/demo.ts) runs the shared scenario ([`../shared/scenario.ts`](../shared/scenario.ts))
through `app.handle`, then grants and checks through a typed Eden treaty client signed in as the
admin.
