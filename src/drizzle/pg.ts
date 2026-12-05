/**
 * `@xtandard/permissions/drizzle/pg` — the Drizzle table factory for the
 * permissions KV store on Postgres.
 *
 * Schema-only (imports just `drizzle-orm/pg-core` through the kit, never the
 * engine), so it is safe to use inside a Drizzle schema file. Adding the table
 * to your schema brings it into your normal `drizzle-kit` generate/migrate flow
 * instead of an adapter-side `CREATE TABLE`. The key column is `text COLLATE
 * "C"` so ordering and `LIKE` prefixes are bytewise and case-sensitive whatever
 * the database default collation.
 *
 * @example
 * ```ts
 * // schema.ts
 * import { pgPermissionsTable } from "@xtandard/permissions/drizzle/pg";
 * export const permissionsKv = pgPermissionsTable();
 *
 * // then: createDrizzleStorage({ db, table: permissionsKv })
 * ```
 *
 * The table is `pgKvTable` from `@xtandard/kit/drizzle/pg`, with the
 * permissions name and `COLLATE "C"` key passed explicitly.
 *
 * @module
 */

import { pgKvTable, type PgKvTableOptions } from "@xtandard/kit/drizzle/pg";
import type { DrizzleKvTable } from "./table.ts";

export type { DrizzleKvTable } from "./table.ts";

/**
 * Options for {@link pgPermissionsTable}: `schema`, `extraColumns`,
 * `extraIndexes`, and `keyCollation` (default `"C"`; `null` declares a plain
 * `text` key).
 */
export type PgPermissionsTableOptions = PgKvTableOptions;

/**
 * Build the Drizzle `pgTable` for the permissions KV store. Base columns are
 * fixed — `key text COLLATE "C" PRIMARY KEY`, `value jsonb NOT NULL` — and
 * required by `createDrizzleStorage`; `schema`/`extraColumns`/`extraIndexes`
 * extend it. The table name defaults to `"xtandard_permissions_kv"`.
 */
export function pgPermissionsTable(
  name = "xtandard_permissions_kv",
  opts?: PgPermissionsTableOptions,
): DrizzleKvTable {
  return pgKvTable(name, { keyCollation: "C", ...opts });
}
