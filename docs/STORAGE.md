# Storage

Grants, role assignments and history live in **your** storage, behind the four-method key/value
contract every xtandard product shares (ADR 0003). The ten drivers are
[`@xtandard/kit`](https://me.xantiagoma.com/xtandard-kit/)'s; each `@xtandard/permissions/storage/*`
subpath is a thin wrapper that passes the permissions defaults (the `perm` key root, the
`xtandard_permissions_kv` table) and its own import path for error messages.

## The contract

```ts
interface PermissionsStorage {
  getItem<T>(key: string): Promise<T | null>;
  setItem<T>(key: string, value: T): Promise<void>;
  removeItem(key: string): Promise<void>;
  getKeys(prefix: string): Promise<string[]>;
}
```

Optional capabilities are separate interfaces the engine feature-detects (`isCompareAndSwap`,
`isWatchable`, `isTransactional`):

- **`compareAndSwap({ key, expected, next })`** — makes `grant()` and `setRole()` safe across any
  number of instances.
- **`watch(prefix, callback)`** — change notifications; the engine drops a subject's cache entry when
  another instance writes it.

Anything that implements the four methods works, so a bespoke backend is an afternoon's work. Run the
kit's conformance suite (`@xtandard/kit/storage/testing`) against it.

## Drivers

| Subpath                                           | Factory                                        | Peers            | watch                              | CAS                       |
| ------------------------------------------------- | ---------------------------------------------- | ---------------- | ---------------------------------- | ------------------------- |
| `storage/memory`                                  | `createMemoryStorage`                          | —                | ✓                                  | ✓ (in-process)            |
| `storage/file`                                    | `createFileStorage`                            | —                | ✓ (`fs.watch`)                     | ✓ (one process only)      |
| `storage/redis`                                   | `createRedisStorage`, `createRedisJSONStorage` | `redis`          | ✓ (keyspace notifications)         | ✓ (Lua)                   |
| `storage/postgres`                                | `createPostgresStorage`                        | `pg` / PGlite    | via `withWatch` + `pgListenNotify` | ✓ (`jsonb` equality)      |
| `storage/drizzle`                                 | `createDrizzleStorage`                         | `drizzle-orm`    | via `withWatch`                    | ✓ (pg, mysql, sqlite)     |
| `drizzle/pg` · `drizzle/mysql` · `drizzle/sqlite` | `pgPermissionsTable` etc. (table factories)    | `drizzle-orm`    |                                    |                           |
| `storage/mongodb`                                 | `createMongoStorage`                           | `mongodb`        | via `withWatch`                    | ✓                         |
| `storage/sqlite`                                  | `createSqliteStorage`                          | — (`bun:sqlite`) | via `withWatch`                    | ✓                         |
| `storage/libsql`                                  | `createLibsqlStorage`                          | `@libsql/client` | via `withWatch`                    | ✓                         |
| `storage/unstorage`                               | `createUnstorageStorage`                       | `unstorage`      | via `withWatch`                    | —                         |
| `storage/cloudflare-kv`                           | `createCloudflareKvStorage`                    | — (a binding)    | via `withWatch`                    | — (eventually consistent) |

Defaults say permissions: the SQL table is `xtandard_permissions_kv`, the MongoDB database /
collection `xtandard_permissions` / `permissions_kv`, and the Postgres `NOTIFY` channel
`xtandard_permissions`. Redis and Cloudflare KV take an optional `prefix`.

```ts
import { createRedisStorage } from "@xtandard/permissions/storage/redis";
import { createPostgresStorage } from "@xtandard/permissions/storage/postgres";
import { createDrizzleStorage } from "@xtandard/permissions/storage/drizzle";
import { pgPermissionsTable } from "@xtandard/permissions/drizzle/pg";
import { createSqliteStorage } from "@xtandard/permissions/storage/sqlite";
import { createLibsqlStorage } from "@xtandard/permissions/storage/libsql";
import { createMongoStorage } from "@xtandard/permissions/storage/mongodb";
import { createFileStorage } from "@xtandard/permissions/storage/file";

// Redis: JSON strings, Lua compare-and-swap, keyspace-notification watch.
const redis = createRedisStorage({ url: process.env.REDIS_URL!, prefix: "permissions" });

// Postgres: one jsonb table (`xtandard_permissions_kv`), created on first use.
const postgres = createPostgresStorage({ client: pool });

// Drizzle: a table in your schema, migrated with drizzle-kit; no DDL from the driver.
export const permissionsKv = pgPermissionsTable();
const viaDrizzle = createDrizzleStorage({ db: drizzle(pool), table: permissionsKv });

// Drizzle with row-level security: every operation runs through your runner (SET LOCAL tenant).
const tenantScoped = createDrizzleStorage({
  db,
  table: permissionsKv,
  run: (fn) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.tenant', ${currentTenant()}, true)`);
      return fn(tx);
    }),
});

// SQLite on bun:sqlite, libSQL / Turso, MongoDB, files.
const sqlite = createSqliteStorage({ path: "./permissions.db" });
const libsql = createLibsqlStorage({ url: "file:permissions.db" });
const mongo = createMongoStorage({ url: process.env.MONGO_URL! });
const files = createFileStorage({ dir: "./.permissions" });
```

`createDrizzleStorage({ run })` sends every operation, all its statements, through `run(fn)` with
the `db` to use, so an app with row-level security everywhere sets its tenant first (a generic
`withTenant(fn)` you already have fits as is). Without `run`, statements auto-commit on `db`.

Conventions shared by every kit driver: borrowed clients are never closed; optional peers (and
`bun:sqlite`) load lazily on first use with an error naming the package to install, so importing a
subpath never loads its peer; a failed connect or DDL is retried on the next call. Keys are case-,
accent- and byte-exact on every driver and `getKeys(prefix)` matches literally (the kit's conformance
suite checks it). The per-driver details — collations, escaping, how each compare-and-swap works — are
in the [kit's storage guide](https://me.xantiagoma.com/xtandard-kit/).

## Key layout

Every key starts with the `perm/` root (exported as `KEY_ROOT`); every id segment is
`encodeURIComponent`-ed, so any subject id or permission name is safe and can't contain the `/`
separator.

| Key                                                                           | Value           | Notes                                                                |
| ----------------------------------------------------------------------------- | --------------- | -------------------------------------------------------------------- |
| `perm/grants/{subject}/{permission}`                                          | `Grant`         | one key per pair: unique on every driver                             |
| `perm/subjects/{subject}`                                                     | `SubjectRecord` | optional: a stored role and display fields                           |
| `perm/history/{subject}/{at}-{id}`                                            | `HistoryEntry`  | append-only; the last segment sorts by time                          |
| `perm/rel/{type}/{id}/{relation}/{subject}`                                   | `Relationship`  | one key per ReBAC tuple; read per (object, relation)                 |
| `perm/relrev/{subjectType}/{subjectId}/{_\|#relation}/{type}/{id}/{relation}` | the tuple       | reverse index for `listObjects`; `repairRelationships()` rebuilds it |

```ts
interface Grant {
  subject: string;
  permission: string; // one of the catalog's assignable
  grantedBy: string | null; // the actor id: data, never a reference
  grantedAt: string; // ISO-8601
  reason?: string;
  expiresAt?: string | null; // ISO-8601; absent / null: never
}

interface SubjectRecord {
  id: string;
  role?: string; // overrides the auth provider's role
  name?: string;
  email?: string;
  updatedAt: string;
}

interface Relationship {
  object: string; // "doc:1"
  relation: string; // "viewer"
  subject: string; // "user:ana", "group:eng#member", "user:*"
  createdBy: string | null;
  createdAt: string;
  reason?: string;
}

interface HistoryEntry {
  id: string;
  type: "grant" | "revoke" | "role" | "relate" | "unrelate";
  subject: string; // relate / unrelate: the tuple's subject ("user:ana", "group:eng#member")
  object?: string; // relate / unrelate
  relation?: string; // relate / unrelate
  permission?: string; // grant / revoke
  role?: string | null; // role: the new role, null when cleared
  previousRole?: string | null;
  expiresAt?: string | null; // grant
  actor: string | null;
  reason?: string;
  at: string;
}
```

Several products can share one database: entitlements uses `ent/`, flags its own root, permissions
`perm/` — and each defaults to its own table.

## Guarantees

### One grant per (subject, permission)

Uniqueness is **structural**: a grant is a key, so there is no "duplicate row" to prevent and no
unique index to forget — on every driver, including the ones without transactions.

### `grant()` is idempotent

Re-granting an active grant returns it unchanged with `created: false`: no write, no history entry,
no hooks. An **expired** grant is replaced (`created: true`).

- **With compare-and-swap** (every driver but unstorage and Cloudflare KV), the write is an
  insert-if-absent (or a swap of the expired value). N instances granting the same pair concurrently
  produce exactly one `created: true`; the others re-read and return `created: false`. The same holds
  for `setRole()`.
- **Without compare-and-swap**, the engine serializes writes to a key within one process; across
  processes it falls back to get-then-set. Concurrent grants of the same pair still converge on one
  key, but more than one caller may see `created: true` (and its history entry and hooks). Use a CAS
  driver when several instances write.

The grant conformance suite (`test/grant-contract.ts`) checks idempotency, uniqueness under
concurrent grants, revoke idempotency, listing, expiry and the "delete the granting admin" case on
every wrapped driver.

### `revoke()` is idempotent

Revoking a missing grant returns `{ removed: false, grant: null }`: no history, no hooks. `revoke()`
validates the permission against the catalog like `grant()`.

### `grantedBy` is data

`grantedBy` is the actor's id as a plain string. Deleting the admin who granted something — or their
subject record, or the whole user in your auth library — never deletes, breaks or orphans the grant.
Subject records are optional and independent: deleting one never touches grants.

### History is append-only

Every committed grant, revoke and role change appends one `HistoryEntry`; no-ops append nothing.
`perms.history({ subject?, limit?, cursor? })` pages it newest first (`limit` 1–1000, default 50;
pass `nextCursor` back for older entries).

## Scan limits

The layout trades secondary indexes for portability. What that costs:

| Operation                            | Cost                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------- |
| `check()` / `ability()` (cache miss) | one `getItem` (record) + one prefix `getKeys` + one `getItem` per grant of that subject |
| `list({ subject })`                  | a prefix scan of one subject                                                            |
| `list({ subject, permission })`      | one `getItem`                                                                           |
| `list({ permission })`, `list()`     | a scan of **every** grant key, filtered by suffix                                       |
| `listSubjects()`                     | a scan of every subject record and every grant key                                      |
| `history()` (all subjects)           | a scan of every history key, sorted in memory, then one page read                       |

Fine for thousands of grants and subjects. If you list by permission across hundreds of thousands of
grants, keep the panel's global views for operators and query by subject in product code; a secondary
index is a 0.2 candidate (ADR 0003).

## Watch and multiple instances

The check cache (5 s per subject by default) is dropped on this engine's writes. To also drop it on
**another** instance's writes, use a watchable storage: memory, file and Redis watch natively; wrap
anything else with `withWatch` and a change signal you already have.

```ts
import { createPermissions, pgListenNotify, withWatch } from "@xtandard/permissions";
import { Client } from "pg";

// Postgres + LISTEN/NOTIFY: every instance drops its cache on another instance's write.
const listener = new Client({ connectionString: process.env.DATABASE_URL });
await listener.connect();
const watched = withWatch(postgres, pgListenNotify(listener));

const perms = createPermissions({ catalog: permissions, storage: watched });
```

`pgListenNotify` only `LISTEN`s: your migration owns the trigger that `pg_notify`s the channel
(`xtandard_permissions` by default) with the changed key as payload. Without watch, another instance's
grant is visible within the cache TTL; `cache: { ttlMs }` tunes it and `cache: false` turns it off.
