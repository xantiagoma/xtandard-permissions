# ADR 0013 — Relationship-based access control (ReBAC) in 0.1

**Status:** Accepted (scope addition from the owner; supersedes the ReBAC line of ADR 0012).
The lib API is pending (`@xtandard/lib/policy/rebac`, lib 0.9.0); this ADR fixes the split and the
storage, and is revised when that API lands.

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
