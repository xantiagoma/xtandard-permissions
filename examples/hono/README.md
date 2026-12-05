# Hono × @xtandard/permissions

The panel mounted in a Hono app and two guarded routes — the whole integration surface in one file
([`src/app.ts`](./src/app.ts)).

## What's here

- **`/permissions`** — `permissionsPanel({ permissions, provider, basePath: "/permissions" })`: the
  admin UI and the JSON API (OpenAPI at `/permissions/api/openapi.json`), composed with
  `app.route("/permissions", panel)`. `provider` is your auth: managers (the catalog's
  `managerRoles`, here `admin`) may use it; `GET /permissions/api/me` answers any signed-in user.
- **`POST /api/posts/:id/publish`** — `requirePermission(perms, "post.publish", { provider, data })`:
  the guard hands the loaded post to the rule, so members publish their **own** posts (and anyone's
  with `post:moderate`). Denied → `403 { code: "FORBIDDEN", reason, … }`; no session → `401`.
- **`POST /api/refunds`** — `requirePermission(perms, "billing.refund", { provider })`: members refund
  once an admin grants them `billing:refund` in the panel. The decision is `c.var.permission`.
- **`GET /`** — a page to pick a user (the `demo_user` cookie stands in for your session) and call
  the routes.

The catalog, the demo users and the session stand-in are shared by every example
([`../shared/catalog.ts`](../shared/catalog.ts), [`../shared/users.ts`](../shared/users.ts)).

## Run it

From the repo root (runs from source, picks a free port):

```bash
bun run examples:hono          # → http://localhost:3000 (panel at /permissions)
bun run examples:hono --demo   # the end-to-end demo, in-process via app.fetch; exits 0
```

The admin UI is served from the built bundle — run `bun run build` once at the root to see it (the
API works without it); pick Ada (the admin) on the page first. Copied out of the repo:
`bun install`, then `bun run start` / `bun run demo` (and copy `../shared` along).

## The demo

[`src/demo.ts`](./src/demo.ts) builds the app in memory and runs the shared scenario
([`../shared/scenario.ts`](../shared/scenario.ts)): the panel open to the admin only (`403` for a
member, `401` without a session), the ownership rule deciding `post.publish`, a stored role and a
grant widening it, `billing:refund` granted in the panel (idempotently) and revoked again, the
caller's snapshot from `/api/me`, and the history naming the admin as actor.
