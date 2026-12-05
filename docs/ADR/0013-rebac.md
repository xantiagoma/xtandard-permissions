# ADR 0013 — Relationship-based access control (ReBAC) in 0.1

**Status:** Accepted (scope addition from the owner; supersedes the ReBAC line of ADR 0012).
Implemented on `@xtandard/lib` 0.9.0 (`/policy/rebac`); see [Revision](#revision-implementation)
for where the implementation refines this text. User guide: [REBAC.md](../REBAC.md).

## Context

Role rules plus per-subject grants answer "what may this user do"; they can't answer "may this
user view _this_ document because they are a member of a group that is the editor of its parent
folder". OpenFGA, SpiceDB and Permify answer that with a Zanzibar-style model, but as servers. The
owner wants it embedded, for 0.1.

## Decision

Split like the rest of the product: **the lib evaluates, the product stores and serves.**

- **`@xtandard/lib/policy/rebac` (t1r, lib 0.9.0)**: a zero-dependency typed relation schema
  (object types; direct relations including usersets such as `group#member`; computed relations;
  tuple-to-userset such as `viewer from parent`; union / intersection / exclusion), an adaptive
  `check(subject, relation, object)` over an **injected tuple reader**
  `(object, relation) => MaybePromise<subjects>`, cycle detection, a depth limit, `explain`, and an
  in-memory tuple index. The product never reimplements evaluation.
- **`@xtandard/permissions` owns the state and the surfaces:**
  - **Relationship-tuple store** on every kit driver. One key per tuple,
    `perm/rel/{objectType}/{objectId}/{relation}/{subject}` (subject = `type:id` or
    `type:id#relation`), so writes are idempotent and unique on every driver, like grants
    (ADR 0003). A reverse key `perm/relrev/{subjectType}/{subjectId}/...` serves `listObjects`.
    Both keys are written per tuple; a reader that finds a forward key without its reverse repairs
    it. The tuple carries `createdBy` / `createdAt` as data and goes to history.
  - **Tuple conformance suite** run on every wrapped driver: idempotent write/delete, N concurrent
    writes of one tuple → one tuple, read by (object, relation), reverse lookups, ids with `/`,
    `#`, `:`, `%` and non-ASCII.
  - **The reader** the lib's `check` plugs into, with the per-check memoization the lib allows.
  - **`listObjects(subject, relation, type)`** and **`listSubjects(object, relation)`** for
    filtering lists (bounded by the depth limit; a scan over the reverse index in 0.1).
  - **Catalog:** the relation schema is declared in `definePermissions` next to roles and rules,
    and role rules can consult relationships only through facts loaded before the check (rules stay
    synchronous, ADR 0005); the engine exposes `checkRelation()` as its own async entry point and a
    `relation(...)` fact helper for rules.
  - **HTTP + OpenAPI:** `GET/POST/DELETE /api/relationships`, `POST /api/relationships/check`
    (with explain), `GET /api/relationships/objects`, `GET /api/relationships/subjects`; actions
    `relationships:read`, `relationships:write` (mutating).
  - **Admin panel:** a Relationships view (browse by object / subject, write / delete with
    reason) and a ReBAC mode in the check playground showing the explain path.
  - **React:** `useRelation(subject?, relation, object)` (server-backed, cached), since the tuple set
    is not shipped to the browser.
  - **Hooks + bridges:** `relationship.write` / `relationship.delete` before/after hooks, audit and
    webhooks events `permissions.relationship_written` / `permissions.relationship_deleted`.

## Consequences

- ADR 0012 no longer lists ReBAC as a non-goal; a Zanzibar **server** (zookies/consistency tokens,
  distributed watch, Leopard indexes) still is.
- `listObjects` over KV is a reverse-index scan plus expansion; fine for app-scale data, documented
  as such. A materialized index is a later optimization.

## Revision (implementation)

The lib API landed as `defineRelations` / `direct` / `computed` / `from` / `union` /
`intersection` / `exclusion`, `createRelationChecker(schema, { read, maxDepth })` (`check`,
`explain` → `{ allowed, path }`), `relationEdges` / `incomingEdges` (`exact: false` under an
intersection or exclusion), `isAllowedTuple` and `createMemoryTuples`. The product side refines the
decision above as follows:

- **Keys.** Forward: `perm/rel/{objectType}/{objectId}/{relation}/{subject}`, the whole subject
  reference (`user:ana`, `group:eng#member`, `user:*`) as one encoded segment. Reverse:
  `perm/relrev/{subjectType}/{subjectId}/{subjectRel}/{objectType}/{objectId}/{relation}`, where
  `{subjectRel}` is `_` for a plain subject or a wildcard and the encoded `#relation` (`%23…`) for a
  userset, so it can't collide with a relation named `_`. Every segment is `encodeURIComponent`ed.
- **Write order and repair.** A write sets the forward key (insert-if-absent with compare-and-swap,
  else get-then-set under the in-process lock), then the reverse key; a delete removes the reverse
  key first. A crash leaves a forward key without its reverse (listing misses the tuple, checks
  still see it), never an orphan reverse key. Checks read forward keys only, so the repair is not on
  the read path: an idempotent re-write heals the reverse key, and `repairRelationships()` (CLI
  `rel repair`) restores every missing one and drops orphans.
- **Ids.** `#` starts a userset in the lib's reference syntax, so an id can't contain it
  (`ValidationError`); `/`, `:`, `%` and non-ASCII are fine.
- **Names.** The engine already had `listSubjects()` (subjects with grants), so the ReBAC listing is
  `listRelationSubjects({ object, relation, type? })`. History types are `relate` / `unrelate`, keyed
  by the tuple's subject. Hook and bridge events carry `subject` (the tuple's) like the others.
- **Reader.** The lib memoizes each `(object, relation)` within a check; across concurrent checks
  the engine coalesces identical in-flight `getKeys` scans (the storage contract has no multi-get).
- **Listing.** `listObjects` walks `relationEdges` backwards from the reverse index (plain subject,
  its `type:*` wildcard, then usersets, `computed` and `from` hops), bounded by `maxDepth`, and
  confirms candidates reached through an inexact edge with a check. `listRelationSubjects` expands
  forwards, expanding usersets, and confirms candidates under an intersection or exclusion.
- **Rules.** The `relation(...)` fact helper is `perms.loadRelations(objects)`: it loads every tuple
  of those objects and of what they reach into `createMemoryTuples` and returns synchronous
  `check` / `explain` / `relation(subject, relation, object)`; rules receive it through `ctx`.
  `asyncRule` + `checkRelation` is the documented alternative.
- **HTTP.** `POST /api/relationships/check`, `/objects` and `/subjects` are `relationships:read`;
  `DELETE /api/relationships` takes the tuple in the body or the query. The runtime
  `POST /api/me/relation` checks the caller as `user:{id}` (the `relationSubject` option maps it).
  `RelationSchemaError` → 400 `INVALID_RELATION`, `RelationDepthError` → 422 `RELATION_DEPTH`. The
  default role policy gives viewers `relationships:read` and managers `relationships:write`.
- **Guards.** `requireRelation(perms, relation, object, { subject | provider, subjectRef? })` in
  every adapter; Next's is `withRelation`. The better-auth plugin adds `POST /permissions/relation`.
- **React.** `useRelation(relation, object, { subject? })` (the subject last and optional, since it is
  usually the caller), cached per provider and cleared by `refresh()` or a change of subject.
