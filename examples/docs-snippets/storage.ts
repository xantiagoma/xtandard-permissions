// STORAGE: one driver per subpath; every one stores the same keys.
import { createPermissions, pgListenNotify, withWatch } from "@xtandard/permissions";
import { pgPermissionsTable } from "@xtandard/permissions/drizzle/pg";
import { createDrizzleStorage } from "@xtandard/permissions/storage/drizzle";
import { createFileStorage } from "@xtandard/permissions/storage/file";
import { createLibsqlStorage } from "@xtandard/permissions/storage/libsql";
import { createMongoStorage } from "@xtandard/permissions/storage/mongodb";
import { createPostgresStorage } from "@xtandard/permissions/storage/postgres";
import { createRedisStorage } from "@xtandard/permissions/storage/redis";
import { createSqliteStorage } from "@xtandard/permissions/storage/sqlite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { permissions } from "./permissions.ts";

// Redis: JSON strings, Lua compare-and-swap, keyspace-notification watch.
const redis = createRedisStorage({ url: process.env.REDIS_URL!, prefix: "permissions" });

// Postgres: one jsonb table (`xtandard_permissions_kv`), created on first use.
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const postgres = createPostgresStorage({ client: pool });

// Postgres + LISTEN/NOTIFY: every instance drops its cache on another instance's write.
const listener = new Client({ connectionString: process.env.DATABASE_URL });
await listener.connect();
const watched = withWatch(postgres, pgListenNotify(listener));

// Drizzle: a table in your schema, migrated with drizzle-kit; no DDL from the driver.
export const permissionsKv = pgPermissionsTable();
const viaDrizzle = createDrizzleStorage({ db: drizzle(pool), table: permissionsKv });

// Drizzle with row-level security: every operation runs through your runner (SET LOCAL tenant).
declare function currentTenant(): string;
const db = drizzle(pool);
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

export const perms = createPermissions({ catalog: permissions, storage: watched });
void [redis, viaDrizzle, tenantScoped, sqlite, libsql, mongo, files];
