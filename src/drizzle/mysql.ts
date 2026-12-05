/**
 * `@xtandard/permissions/drizzle/mysql` — the MySQL Drizzle table factory for
 * the permissions KV store. Schema-only (imports just `drizzle-orm/mysql-core`
 * through the kit).
 *
 * The key column is `varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`:
 * MySQL's default `utf8mb4_0900_ai_ci` is case- and accent-insensitive, which
 * would make `perm/grants/Ann/…` and `perm/grants/ann/…` the same primary key.
 *
 * @example
 * ```ts
 * import { mysqlPermissionsTable } from "@xtandard/permissions/drizzle/mysql";
 * export const permissionsKv = mysqlPermissionsTable();
 * ```
 *
 * The table is `mysqlKvTable` from `@xtandard/kit/drizzle/mysql`.
 *
 * @module
 */

import { mysqlKvTable, type MysqlKvTableOptions } from "@xtandard/kit/drizzle/mysql";
import type { DrizzleKvTable } from "./table.ts";

export type { DrizzleKvTable } from "./table.ts";
export type { MysqlKeyCollation } from "@xtandard/kit/drizzle/mysql";

/**
 * Options for {@link mysqlPermissionsTable}: `keyLength` (default `512`),
 * `keyCollation` (default `"utf8mb4_bin"`; pass `"utf8mb4_0900_bin"` on MySQL
 * 8.0+ or `"utf8mb4_nopad_bin"` on MariaDB for a NO PAD key), `extraColumns`
 * and `extraIndexes`.
 */
export type MysqlPermissionsTableOptions = MysqlKvTableOptions;

/**
 * Build the MySQL `mysqlTable` for the permissions KV store: `key varchar
 * … COLLATE utf8mb4_bin PRIMARY KEY`, `value json NOT NULL`. The table name
 * defaults to `"xtandard_permissions_kv"`.
 */
export function mysqlPermissionsTable(
  name = "xtandard_permissions_kv",
  opts?: MysqlPermissionsTableOptions,
): DrizzleKvTable {
  return mysqlKvTable(name, opts);
}
