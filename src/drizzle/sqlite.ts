/**
 * `@xtandard/permissions/drizzle/sqlite` — the SQLite Drizzle table factory for
 * the permissions KV store. Schema-only (imports just `drizzle-orm/sqlite-core`
 * through the kit).
 *
 * Keys are `text PRIMARY KEY` with SQLite's default `BINARY` collation
 * (case-sensitive); the adapters match prefixes with `GLOB`, never the
 * case-folding `LIKE`.
 *
 * @example
 * ```ts
 * import { sqlitePermissionsTable } from "@xtandard/permissions/drizzle/sqlite";
 * export const permissionsKv = sqlitePermissionsTable();
 * ```
 *
 * The table is `sqliteKvTable` from `@xtandard/kit/drizzle/sqlite`.
 *
 * @module
 */

import { sqliteKvTable, type SqliteKvTableOptions } from "@xtandard/kit/drizzle/sqlite";
import type { DrizzleKvTable } from "./table.ts";

export type { DrizzleKvTable } from "./table.ts";

/** Options for {@link sqlitePermissionsTable}: `extraColumns` and `extraIndexes`. */
export type SqlitePermissionsTableOptions = SqliteKvTableOptions;

/**
 * Build the SQLite `sqliteTable` for the permissions KV store: `key text
 * PRIMARY KEY`, `value text NOT NULL` (JSON mode). The table name defaults to
 * `"xtandard_permissions_kv"`.
 */
export function sqlitePermissionsTable(
  name = "xtandard_permissions_kv",
  opts?: SqlitePermissionsTableOptions,
): DrizzleKvTable {
  return sqliteKvTable(name, opts);
}
