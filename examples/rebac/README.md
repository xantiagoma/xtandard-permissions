# ReBAC (Drive-like) × @xtandard/permissions

Relationship-based access control: documents in nested folders, shared with nested teams, a public
document and a block list — the relation schema lives in the catalog
([`src/catalog.ts`](./src/catalog.ts)), the tuples in the engine's storage, and the routes ask the
engine ([`src/app.ts`](./src/app.ts)).

## What's here

- **The schema** — `defineRelations({ user, team, folder, doc })` passed to `definePermissions` as
  `relations`: `doc#viewer` is a direct viewer (a user, every user `user:*`, or a team's members),
  an editor, or a viewer of the parent folder; `doc#reader` is a viewer who is not `blocked`.
- **`GET /api/docs`** — `perms.listObjects({ subject: "user:…", relation: "reader", type: "doc" })`
  filters a list.
- **`GET` / `PUT /api/docs/:id`** — `requireRelation(perms, "reader" | "editor", (c) => "doc:…",
{ provider })`: `401` without a session, `403` without the relation; the allowing decision (with
  its path) is `c.var.relation`.
- **`POST /api/docs/:id/share`** — owners share: `perms.writeRelationship(...)` with the owner as
  actor (history, hooks, audit / webhooks bridges).
- **`DELETE /api/docs/:id`** — a permix rule that reads relationships: rules stay synchronous, so the
  route preloads the tuples around the doc (`perms.loadRelations(["doc:…"])`) and passes them as
  `ctx`; the rule calls `ctx.rebac.relation("user:…", "owner", "doc:…")`.
- **`/permissions`** — the panel: the Relationships view (browse, write, delete, effective subjects
  and objects) and the ReBAC mode of the check playground with the explain path.

The demo users and the session stand-in (`x-user-id` header) are the shared ones
([`../shared/users.ts`](../shared/users.ts)).

## Run it

```bash
bun run examples:rebac          # → http://localhost:3000 (API at /api/docs, panel at /permissions)
bun run examples:rebac --demo   # the end-to-end demo, in-process via app.fetch; exits 0
```

## The demo

[`src/demo.ts`](./src/demo.ts): Emil views the travel policy through interns ⊂ writers ⊂ the
handbook's viewers (the explain path shows each hop) but is blocked from reading it; each user's
`GET /api/docs`; the guards; Dana shares the roadmap with Chen (Chen reads it, can't edit or share
it); the owner-only delete rule over preloaded tuples; the panel API listing the readers of a doc
and the history entry of the share.
