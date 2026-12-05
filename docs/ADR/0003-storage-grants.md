# ADR 0003 — Storage: kit KV drivers, key-per-grant, idempotent grants

**Status:** Accepted

## Context

The mission requires every DB/ORM the siblings support, through `@xtandard/kit` storage drivers
(memory, file, sqlite, libsql, postgres, drizzle pg/mysql/sqlite, mongodb, redis, unstorage,
cloudflare-kv). Grants must be idempotent and unique per (subject, permission) on every driver, and
deleting a granting admin must not break or delete grants. The origin implementation used a table
without a unique index (check-then-insert duplicated rows under concurrency) and a `grantedBy`
foreign key without `onDelete`.

Not every kit driver has compare-and-swap (libsql and unstorage do not), so a "one document per
subject with a grants map" layout would lose concurrent updates there.

## Decision

- Wrap the kit drivers (`src/storage/*`) with the `perm` key root and product table/collection
  defaults (`xtandard_permissions_kv`), like the siblings.
- **One key per grant:** `perm/grants/{subject}/{permission}`. Uniqueness is structural on every
  driver. `grant()` uses CAS insert-if-absent where available; otherwise get-then-set, where
  concurrent grants of the same pair converge on the same key. Re-granting returns the existing
  grant with `created: false`.
- `grantedBy` is a plain string (actor id), never a reference. Subject records are optional and
  independent; deleting one never touches grants.
- Role assignments live in `perm/subjects/{subject}`; history is append-only under
  `perm/history/{subject}/{iso}-{random}`.
- A **grant conformance suite** (`test/grant-contract.ts`) runs on every wrapped driver next to the
  kit's storage conformance: idempotency, uniqueness under N concurrent grants, revoke idempotency,
  list by subject / by permission, expired grants, and "delete the granting admin's record".

## Consequences

- Listing by permission is a key scan with suffix filtering. Fine for thousands of grants;
  a secondary index is a 0.2 candidate.
- Grants never need migrations beyond the kit's own.
