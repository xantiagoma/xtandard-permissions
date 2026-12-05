/**
 * One grant scenario, every storage driver: the same engine calls over
 * different `storage` arguments — the engine never knows which is which.
 *
 *   bun run demo     # or, from the repo root: bun run examples:storage-drivers --demo
 *
 * Always runs: memory · file · SQLite (bun:sqlite) · libSQL (file) · Postgres
 * (PGlite, in-process) · unstorage (fs-lite driver). Set REDIS_URL to add Redis.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { createStorage } from "unstorage";
import fsLite from "unstorage/drivers/fs-lite";
import {
  createPermissions,
  isCompareAndSwap,
  type PermissionsStorage,
} from "@xtandard/permissions";
import { createFileStorage } from "@xtandard/permissions/storage/file";
import { createLibsqlStorage } from "@xtandard/permissions/storage/libsql";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { createPostgresStorage } from "@xtandard/permissions/storage/postgres";
import { createRedisStorage } from "@xtandard/permissions/storage/redis";
import { createSqliteStorage } from "@xtandard/permissions/storage/sqlite";
import { createUnstorageStorage } from "@xtandard/permissions/storage/unstorage";
import { catalog } from "../../shared/catalog.ts";
import { equal, info, runDemo, step } from "../../shared/demo-kit.ts";
import { POSTS } from "../../shared/users.ts";

/** A storage, and whether a second engine over it sees the first one's data. */
interface Driver {
  name: string;
  storage: PermissionsStorage;
  persistent: boolean;
  close?: () => Promise<void> | void;
}

const dir = mkdtempSync(join(tmpdir(), "xtandard-permissions-drivers-"));
const HOUR = 3_600_000;

function drivers(): Driver[] {
  const list: Driver[] = [
    { name: "memory", storage: createMemoryStorage(), persistent: false },
    // One JSON file per key under a directory.
    { name: "file", storage: createFileStorage({ dir: join(dir, "file") }), persistent: true },
  ];

  const sqlite = createSqliteStorage({ path: join(dir, "app.sqlite") });
  list.push({
    name: "sqlite (bun:sqlite)",
    storage: sqlite,
    persistent: true,
    close: () => sqlite.close(),
  });

  const libsql = createLibsqlStorage({ url: `file:${join(dir, "app.libsql")}` });
  list.push({
    name: "libsql (file: URL)",
    storage: libsql,
    persistent: true,
    close: () => libsql.close(),
  });

  // Real Postgres SQL, in-process (WASM): the same driver as a `pg` Pool.
  const pg = new PGlite();
  list.push({
    name: "postgres (PGlite)",
    storage: createPostgresStorage({ client: pg }),
    persistent: true,
    close: () => pg.close(),
  });

  // Any unstorage driver (S3, Vercel KV, Netlify Blobs, …); here files on disk.
  const unstorage = createStorage({ driver: fsLite({ base: join(dir, "unstorage") }) });
  list.push({
    name: "unstorage (fs-lite)",
    storage: createUnstorageStorage({ storage: unstorage }),
    persistent: true,
  });

  if (process.env.REDIS_URL) {
    const redis = createRedisStorage({
      url: process.env.REDIS_URL,
      prefix: `xp-drivers-${Date.now().toString(36)}`,
    });
    list.push({ name: "redis", storage: redis, persistent: true, close: () => redis.close() });
  }
  return list;
}

/** The scenario: identical calls, identical answers, whatever the driver. */
async function scenario(d: Driver) {
  let clock = Date.parse("2026-12-01T09:00:00Z");
  const perms = createPermissions({ catalog, storage: d.storage, now: () => clock });

  // 20 concurrent grants of the same pair: one key per (subject, permission), so one grant.
  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      perms.grant({ subject: "usr_chen", permission: "post:moderate", actor: "usr_ada" }),
    ),
  );
  const created = results.filter((r) => r.created).length;
  const moderators = (await perms.list({ permission: "post:moderate" })).map((g) => g.subject);
  const canModerate = await perms.can("usr_chen", "post.publish", POSTS.p_dana);

  // A stored role, and temporary access that runs out.
  await perms.setRole({ subject: "usr_bruno", role: "editor", actor: "usr_ada" });
  await perms.grant({
    subject: "usr_emil",
    permission: "billing:refund",
    actor: "usr_ada",
    expiresAt: new Date(clock + HOUR).toISOString(),
  });
  const refundBefore = await perms.can("usr_emil", "billing.refund");
  clock += 2 * HOUR;
  perms.invalidate(); // the cache would also expire on its own (ttlMs)
  const refundAfter = await perms.can("usr_emil", "billing.refund");

  const { removed } = await perms.revoke({
    subject: "usr_chen",
    permission: "post:moderate",
    actor: "usr_ada",
  });
  const history = (await perms.history()).entries.map((e) => e.type);
  await perms.close();

  // A second engine over the same storage (a restart, or another instance).
  let restarted: string | undefined;
  if (d.persistent) {
    const again = createPermissions({ catalog, storage: d.storage, now: () => clock });
    const bruno = await again.check("usr_bruno", "post.publish", POSTS.p_dana);
    restarted = `${bruno.role} · ${(await again.history()).entries.length} history entries`;
    await again.close();
  }
  return {
    cas: isCompareAndSwap(d.storage),
    created,
    moderators,
    canModerate,
    refund: [refundBefore, refundAfter],
    removed,
    history,
    restarted,
  };
}

runDemo("Storage drivers × @xtandard/permissions", async () => {
  try {
    for (const d of drivers()) {
      step(d.name);
      try {
        const r = await scenario(d);
        equal(r.moderators, ["usr_chen"], "20 concurrent grants of one pair → one stored grant");
        if (r.cas) equal(r.created, 1, "compare-and-swap: exactly one reported created");
        else info(`no compare-and-swap: ${r.created} reported created, converged on one key`);
        equal(r.canModerate, true, "the grant reaches the rules (publish anyone's post)");
        equal(r.refund, [true, false], "temporary access: allowed, then expired");
        equal(r.removed, true, "revoked");
        equal(r.history.slice(0, 3), ["revoke", "grant", "role"], "history, newest first");
        if (r.restarted)
          equal(
            r.restarted,
            `editor · ${r.history.length} history entries`,
            "a fresh engine reads it back",
          );
        else info("(in-memory: nothing survives a restart)");
      } finally {
        await d.close?.();
      }
    }
    if (!process.env.REDIS_URL) console.log("\n(set REDIS_URL to include Redis)");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
