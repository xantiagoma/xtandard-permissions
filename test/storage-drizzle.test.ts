import { createClient } from "@libsql/client";
import { getTableName } from "drizzle-orm";
import { drizzle as drizzleLibsql } from "drizzle-orm/libsql";
import { text } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, test } from "vitest";
import { mysqlPermissionsTable } from "../src/drizzle/mysql.ts";
import { pgPermissionsTable } from "../src/drizzle/pg.ts";
import { sqlitePermissionsTable } from "../src/drizzle/sqlite.ts";
import { isWatchable } from "../src/storage/contract.ts";
import { createDrizzleStorage, detectDrizzleDialect } from "../src/storage/drizzle.ts";
import { pglite, uniqueTable } from "./pglite.ts";
import { runGrantContractTests } from "./grant-contract.ts";
import { runRelationshipContractTests } from "./relationship-contract.ts";
import { runStorageContractTests } from "./storage-contract.ts";

/** A fresh KV table in the shared PGlite. */
async function pgTable() {
  const name = uniqueTable("kv");
  await pglite().exec(
    `CREATE TABLE ${name} (key text COLLATE "C" PRIMARY KEY, value jsonb NOT NULL)`,
  );
  return pgPermissionsTable(name);
}

/**
 * The shared contract suite over a Postgres Drizzle database (in-process
 * PGlite) and a SQLite one (libSQL `:memory:`). The test creates the table
 * (mirroring a consumer's migration — the adapter issues no DDL); this also
 * proves real Drizzle dbs satisfy the adapter's structural `db` type.
 */
const t = { describe, test, expect };
const capabilities = { compareAndSwap: true, watch: false };

runStorageContractTests(
  "drizzle (pg/pglite)",
  async () => createDrizzleStorage({ db: drizzle(pglite()), table: await pgTable() }),
  { t, capabilities },
);

/** The libSQL client behind each sqlite storage, for writing legacy rows directly. */
const sqliteClients = new WeakMap<object, ReturnType<typeof createClient>>();

runStorageContractTests(
  "drizzle (sqlite/libsql)",
  async () => {
    const client = createClient({ url: ":memory:" });
    await client.execute("CREATE TABLE permissions_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    const storage = createDrizzleStorage({
      db: drizzleLibsql(client),
      table: sqlitePermissionsTable("permissions_kv"),
    });
    sqliteClients.set(storage, client);
    return storage;
  },
  {
    t,
    capabilities,
    // Rows written before canonical JSON (key order as the caller gave it).
    seedLegacy: async (storage, key, rawJson) => {
      await sqliteClients.get(storage)!.execute({
        sql: "INSERT OR REPLACE INTO permissions_kv (key, value) VALUES (?, ?)",
        args: [key, rawJson],
      });
    },
  },
);

runGrantContractTests(
  "drizzle (pg/pglite)",
  async () => createDrizzleStorage({ db: drizzle(pglite()), table: await pgTable() }),
  { t },
);
runRelationshipContractTests(
  "drizzle (pg/pglite)",
  async () => createDrizzleStorage({ db: drizzle(pglite()), table: await pgTable() }),
  { t },
);
runGrantContractTests(
  "drizzle (sqlite/libsql)",
  async () => {
    const client = createClient({ url: ":memory:" });
    await client.execute("CREATE TABLE permissions_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    return createDrizzleStorage({
      db: drizzleLibsql(client),
      table: sqlitePermissionsTable("permissions_kv"),
    });
  },
  { t },
);
runRelationshipContractTests(
  "drizzle (sqlite/libsql)",
  async () => {
    const client = createClient({ url: ":memory:" });
    await client.execute("CREATE TABLE permissions_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    return createDrizzleStorage({
      db: drizzleLibsql(client),
      table: sqlitePermissionsTable("permissions_kv"),
    });
  },
  { t },
);

describe("createDrizzleStorage", () => {
  test("detects the dialect from the db, or refuses", () => {
    expect(detectDrizzleDialect(drizzle(pglite()))).toBe("pg");
    expect(detectDrizzleDialect(drizzleLibsql(createClient({ url: ":memory:" })))).toBe("sqlite");
    expect(() => detectDrizzleDialect({})).toThrow(/dialect/);
    expect(() =>
      createDrizzleStorage({ db: {}, table: sqlitePermissionsTable() }).getItem("k"),
    ).toThrow(/@xtandard\/permissions\/storage\/drizzle/);
    expect(() => detectDrizzleDialect(null)).toThrow(/dialect/);
  });

  test("an explicit dialect skips detection", async () => {
    const storage = createDrizzleStorage({
      db: drizzle(pglite()),
      table: await pgTable(),
      dialect: "pg",
    });
    await storage.setItem("perm/k", { n: 1 });
    await storage.setItem("perm/k", { n: 2 });
    expect(await storage.getItem("perm/k")).toEqual({ n: 2 });
    expect(isWatchable(storage)).toBe(false);
  });
});

describe("table factories — shape", () => {
  test("all three dialects expose the required columns", () => {
    for (const t of [pgPermissionsTable(), mysqlPermissionsTable(), sqlitePermissionsTable()]) {
      expect(t.key).toBeDefined();
      expect(t.value).toBeDefined();
    }
  });

  test("default table names say permissions", () => {
    for (const t of [pgPermissionsTable(), mysqlPermissionsTable(), sqlitePermissionsTable()]) {
      expect(getTableName(t)).toBe("xtandard_permissions_kv");
    }
  });

  test("keys are case-sensitive by construction (collations)", () => {
    expect(pgPermissionsTable().key.getSQLType()).toBe('text COLLATE "C"');
    expect(mysqlPermissionsTable().key.getSQLType()).toBe(
      "varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin",
    );
    expect(mysqlPermissionsTable("kv", { keyLength: 191 }).key.getSQLType()).toContain(
      "varchar(191)",
    );
    expect(mysqlPermissionsTable("kv", { keyCollation: "utf8mb4_0900_bin" }).key.getSQLType()).toBe(
      "varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin",
    );
  });

  test("schema, extraColumns and extraIndexes extend the tables", () => {
    const t = pgPermissionsTable("kv", {
      schema: "auth",
      extraColumns: () => ({ tenantId: text("tenant_id") }),
    });
    expect((t as unknown as Record<string, unknown>).tenantId).toBeDefined();
    expect(() => mysqlPermissionsTable("kv", { extraIndexes: () => [] })).not.toThrow();
    expect(() => sqlitePermissionsTable("kv", { extraIndexes: () => [] })).not.toThrow();
  });
});
