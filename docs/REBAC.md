# Relationships (ReBAC)

Roles and grants answer "what may this user do". Relationships answer "may Ana view **this**
document — because she is in a group that views the folder it sits in?" That is relationship-based
access control, the model of Google Zanzibar, OpenFGA and SpiceDB, here as a library: the relation
schema lives in your catalog, the relationship tuples in the same storage as your grants, and the
evaluation is `@xtandard/lib/policy/rebac` ([ADR 0013](./ADR/0013-rebac.md)). No server to run.

A runnable version of this page is [`examples/rebac`](../examples/rebac) (`bun run examples:rebac
--demo`); the snippets below are typechecked in
[`examples/docs-snippets/rebac.ts`](../examples/docs-snippets/rebac.ts).

## The schema

Each object type lists its relations and how each one is computed. Pass it to `definePermissions`
as `relations`, next to roles and rules:

```ts
import {
  computed,
  definePermissions,
  defineRelations,
  direct,
  exclusion,
  from,
  union,
} from "@xtandard/permissions";

export const relations = defineRelations({
  user: {},
  group: { member: direct("user", "group#member") }, // users, or members of other groups
  folder: {
    owner: direct("user"),
    parent: direct("folder"),
    viewer: union(direct("user", "group#member"), computed("owner"), from("parent", "viewer")),
  },
  doc: {
    parent: direct("folder"),
    owner: direct("user"),
    editor: union(direct("user", "group#member"), computed("owner")),
    viewer: union(direct("user", "user:*"), computed("editor"), from("parent", "viewer")),
    blocked: direct("user"),
    reader: exclusion(computed("viewer"), computed("blocked")),
  },
});

export const catalog = definePermissions<Definition, Ctx>()({
  roles: ["guest", "member", "admin"],
  // …guestRole, defaultRole, assignable, rules
  relations,
});
```

| Builder                                    | Meaning                                                                                 |
| ------------------------------------------ | --------------------------------------------------------------------------------------- |
| `direct("user", "group#member", "user:*")` | stored tuples: a user, every member of a group (a _userset_), every user (a _wildcard_) |
| `computed("editor")`                       | everyone with another relation on the same object                                       |
| `from("parent", "viewer")`                 | everyone who is `viewer` of the objects stored in this object's `parent`                |
| `union` / `intersection` / `exclusion`     | any / all / base but not subtract                                                       |

`defineRelations` (and `definePermissions` again) validates every reference and throws
`RelationSchemaError` on a typo. `catalog.relations` is the schema; `GET /api/catalog` serves it to
the panel.

## Relationships (tuples)

A relationship is `{ object, relation, subject }`: `object` is `type:id`, `subject` is `type:id`, a
userset `type:id#relation` or a wildcard `type:*`. Ids may hold `/`, `:`, `%` and non-ASCII; `#`
starts a userset, so it can't be in an id.

```ts
await perms.writeRelationship({ object: "group:eng", relation: "member", subject: "user:ana" });
await perms.writeRelationship({
  object: "folder:7",
  relation: "viewer",
  subject: "group:eng#member",
});
await perms.writeRelationship({ object: "doc:1", relation: "parent", subject: "folder:7" });
await perms.writeRelationship({
  object: "doc:2",
  relation: "viewer",
  subject: "user:*", // public
  actor: "admin_1",
  reason: "Public link",
});
```

- **Validated** against the schema (`isAllowedTuple`): `doc:1#viewer@folder:7` throws
  `RelationSchemaError` because `doc#viewer` stores users, not folders.
- **Idempotent**, like grants ([ADR 0003](./ADR/0003-storage-grants.md)): one key per tuple, so a
  second write returns the stored tuple with `created: false`; of N concurrent writes exactly one
  creates it (compare-and-swap drivers; others still store one key). `deleteRelationship` returns
  `removed: false` when there is nothing to delete.
- **Recorded**: `createdBy` / `createdAt` / `reason` on the tuple, `relate` / `unrelate` history
  entries (under the tuple's subject), the `relationship.write` / `relationship.written` and
  `relationship.delete` / `relationship.deleted` [hooks](./HOOKS.md), and the
  `permissions.relationship_written` / `_deleted` audit and webhooks [events](./ECOSYSTEM.md).
- **Read** with `readRelationships({ object?, relation?, subject?, limit?, cursor? })`: by object
  (`doc:1`, or a bare type `doc`), relation and/or exact subject, sorted, paginated.

Storage is the same key-value contract as everything else ([Storage](./STORAGE.md)): a forward key
per tuple, `perm/rel/{type}/{id}/{relation}/{subject}`, read by `(object, relation)` with one prefix
scan, plus a reverse key, `perm/relrev/{subjectType}/{subjectId}/{_|#relation}/…`, for listing.
`repairRelationships()` (CLI `rel repair`) restores reverse keys after a crash between the two
writes or a partial copy.

## Checks

```ts
const { allowed, path } = await perms.checkRelation({
  subject: "user:ana",
  relation: "viewer",
  object: "doc:1",
});
// allowed: true
// path: ["doc:1#viewer", "folder:7#viewer (from doc:1#parent)", "group:eng#member", "user:ana"]
```

`path` is the lib's explanation: the hops from the object to the subject. Branches are evaluated in
order and stop at the first match, each `(object, relation)` is read once per check, and concurrent
checks share in-flight reads. A chain that loops grants nothing; one longer than `maxDepth`
(`createPermissions({ relations: { maxDepth } })`, default 25) throws `RelationDepthError`. An
unknown type or relation throws `RelationSchemaError`.

## Listing

```ts
await perms.listObjects({ subject: "user:ana", relation: "viewer", type: "doc" }); // ["doc:1", "doc:2"]
await perms.listRelationSubjects({ object: "doc:1", relation: "viewer" }); // ["user:ana"]
```

- **`listObjects`** — "which docs can Ana see?", for filtering a list. It walks the schema backwards
  (the lib's `relationEdges`) from the tuples that name the subject (the reverse index), through
  usersets, `computed` relations and `from` parents. Candidates reached through an `intersection` or
  an `exclusion` are confirmed with a check.
- **`listRelationSubjects`** — "who can see doc:1?": expands the relation forwards; usersets are
  expanded to their members, wildcards come back as `user:*`. `type` filters the subject type.

**Limits.** Both are bounded by `maxDepth` and run on the key-value store: a walk is a few prefix
scans per hop. That is fine for app-scale data (thousands of tuples per subject); a materialized
index (Zanzibar's Leopard) is a later optimization. Paginate the surrounding list yourself, or check
per item with `checkRelation` when you already have a page.

## In permix rules

Rules stay synchronous ([ADR 0005](./ADR/0005-check-semantics.md)), and tuples aren't loaded with the
subject. Preload the relationships a request needs, then check inside the rule:

```ts
type Ctx = { rebac: RelationFacts<typeof relations> };

// in the catalog's rules:
member: ({ user, ctx }) => ({
  doc: { delete: (doc) => ctx.rebac.relation(`user:${user!.id}`, "owner", `doc:${doc!.id}`) },
}),

// per request:
const rebac = await perms.loadRelations(["doc:1"]);
await perms.can({ id: "ana" }, "doc.delete", { id: "1" }, { ctx: { rebac } });
```

`loadRelations(objects)` loads every tuple of those objects and of everything they reach (groups,
parent folders) into the lib's `createMemoryTuples`, and returns synchronous `check`, `explain`,
`relation(subject, relation, object)` and `tuples()`. An object that wasn't loaded has no tuples, so
a check against it denies.

For a rule that can't know its objects in advance, wrap it in `asyncRule` and call
`perms.checkRelation` — evaluated by the engine's `check()` / `can()`, refused by the synchronous
ability (see [Checks](./CHECKS.md)).

## HTTP, guards, CLI, panel and React

- **HTTP** ([HTTP API](./HTTP_API.md)): `GET` / `POST` / `DELETE /api/relationships`,
  `POST /api/relationships/check` (with the path), `GET /api/relationships/objects`,
  `GET /api/relationships/subjects`, under the actions `relationships:read` (viewers) and
  `relationships:write` (managers, mutating); `POST /api/me/relation` answers for the caller
  (`user:{id}`, or the server's `relationSubject` option). Schema violations are
  `400 INVALID_RELATION`, a too-deep chain `422 RELATION_DEPTH`.
- **Guards**: `requireRelation(perms, relation, object, { provider })` in every adapter (`/bun`,
  `/hono`, `/express`, `/elysia`, `/elysia2`; Next's `withRelation`): `object` is fixed or read from
  the request (`` (c) => `doc:${c.req.param("id")}` ``), the caller is `user:{id}` unless
  `subjectRef` maps it, `401` without a session, `403` without the relation.

  ```ts
  app.put(
    "/docs/:id",
    requireRelation(perms, "editor", (c) => `doc:${c.req.param("id")}`, { provider }),
    handler,
  );
  ```

- **better-auth**: the server plugin's `POST /permissions/relation` (`auth.api.checkRelation`)
  checks the session's user.
- **CLI**: `xtandard-permissions rel write|delete|check|list|objects|subjects|repair` (`rel check`
  exits 2 when denied).
- **Panel**: a Relationships view (browse by object or subject, write with schema-aware pickers and a
  reason, delete with a reason, the effective subjects / objects) and a Relation mode in the check
  playground that shows the path. The tab appears for catalogs with `relations`.
- **React**: `useRelation(relation, object, { subject? })` asks the server (the tuples aren't shipped
  to the browser) and caches the answer in the provider ([React](./REACT.md)).

## Not in scope

A Zanzibar **server** — consistency tokens (zookies), a distributed watch, Leopard indexes, a schema
DSL — stays out ([ADR 0012](./ADR/0012-non-goals.md)). Relationships here are as consistent as your
storage, and listing is a walk, not an index.
