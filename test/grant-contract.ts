/**
 * Grant conformance (ADR 0003): the engine's grant guarantees, run against
 * every wrapped driver next to the kit's storage conformance.
 *
 * - re-granting is idempotent (one record, `created: false`);
 * - N concurrent grants of one pair leave exactly one grant, from one engine
 *   **and** from several engines sharing the storage (with compare-and-swap,
 *   exactly one of them reports `created: true`);
 * - revoke is idempotent;
 * - list by subject and by permission (ids are case-sensitive and may hold
 *   `/`, `%`, `:` and non-ASCII);
 * - expired grants are excluded (and can be replaced);
 * - deleting the granting admin's subject record keeps the grant.
 *
 * No `.test.ts` suffix: it only runs when imported by a driver's test, which
 * injects its runner (`vitest` or `bun:test`).
 *
 * @module
 */

import type { ConformanceTestApi } from "@xtandard/kit/storage/testing";
import { createPermissions } from "../src/engine.ts";
import { subjectKey } from "../src/keys.ts";
import { isCompareAndSwap, type PermissionsStorage } from "../src/storage/contract.ts";
import { catalog } from "./fixtures.ts";

/** Options for {@link runGrantContractTests}. */
export interface GrantContractOptions {
  /** The injected test API (`{ describe, test, expect }` from vitest or bun:test). */
  t: ConformanceTestApi;
  /** Per-test timeout (live backends). */
  timeout?: number;
  /** Concurrent grants of one pair (default 25). */
  concurrency?: number;
}

const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const HOUR = 3_600_000;

/** Register the grant conformance suite for one storage factory (fresh, empty storage per test). */
export function runGrantContractTests(
  name: string,
  make: () => PermissionsStorage | Promise<PermissionsStorage>,
  options: GrantContractOptions,
): void {
  const { t, timeout } = options;
  const n = options.concurrency ?? 25;
  const engine = (storage: PermissionsStorage, now: () => number = () => T0) =>
    createPermissions({ catalog, storage, now, cache: false });

  t.describe(`grant conformance: ${name}`, () => {
    t.test(
      "re-granting is idempotent",
      async () => {
        const perms = engine(await make());
        const first = await perms.grant({
          subject: "u1",
          permission: "post:moderate",
          actor: "admin_1",
        });
        const again = await perms.grant({
          subject: "u1",
          permission: "post:moderate",
          actor: "admin_2",
        });
        t.expect(first.created).toBe(true);
        t.expect(again.created).toBe(false);
        t.expect(again.grant).toEqual(first.grant);
        t.expect((await perms.list({ subject: "u1" })).length).toBe(1);
        t.expect((await perms.history({ subject: "u1" })).entries.length).toBe(1);
      },
      timeout,
    );

    t.test(
      `${n} concurrent grants of one pair (one engine) → exactly one grant`,
      async () => {
        const perms = engine(await make());
        const results = await Promise.all(
          Array.from({ length: n }, (_, i) =>
            perms.grant({ subject: "u1", permission: "post:moderate", actor: `a${i}` }),
          ),
        );
        t.expect(results.filter((r) => r.created).length).toBe(1);
        const grants = await perms.list();
        t.expect(grants.length).toBe(1);
        t.expect(results.every((r) => r.grant.grantedAt === grants[0]!.grantedAt)).toBe(true);
      },
      timeout,
    );

    t.test(
      `${n} concurrent grants of one pair (several engines) → exactly one grant`,
      async () => {
        const storage = await make();
        const engines = Array.from({ length: 5 }, () => engine(storage));
        const results = await Promise.all(
          Array.from({ length: n }, (_, i) =>
            engines[i % engines.length]!.grant({
              subject: "u1",
              permission: "post:moderate",
              actor: `a${i}`,
            }),
          ),
        );
        t.expect((await engines[0]!.list()).length).toBe(1);
        const created = results.filter((r) => r.created).length;
        // Without compare-and-swap, engines in different processes can each believe they created it
        // (the stored grant is still one key); with it, exactly one wins.
        if (isCompareAndSwap(storage)) t.expect(created).toBe(1);
        else t.expect(created >= 1).toBe(true);
      },
      timeout,
    );

    t.test(
      "revoke is idempotent",
      async () => {
        const perms = engine(await make());
        t.expect((await perms.revoke({ subject: "u1", permission: "post:moderate" })).removed).toBe(
          false,
        );
        await perms.grant({ subject: "u1", permission: "post:moderate" });
        t.expect((await perms.revoke({ subject: "u1", permission: "post:moderate" })).removed).toBe(
          true,
        );
        t.expect((await perms.revoke({ subject: "u1", permission: "post:moderate" })).removed).toBe(
          false,
        );
        t.expect(await perms.list()).toEqual([]);
        const types = (await perms.history({ subject: "u1" })).entries.map((e) => e.type);
        t.expect(types).toEqual(["revoke", "grant"]);
      },
      timeout,
    );

    t.test(
      "list by subject and by permission",
      async () => {
        const perms = engine(await make());
        const subjects = ["Ann", "ann", "a/b", "50%:x", "zoë"];
        for (const subject of subjects) await perms.grant({ subject, permission: "post:moderate" });
        await perms.grant({ subject: "ann", permission: "billing:refund" });
        const pairs = (gs: { subject: string; permission: string }[]) =>
          gs.map((g) => `${g.subject}|${g.permission}`);
        t.expect(pairs(await perms.list({ subject: "ann" }))).toEqual([
          "ann|billing:refund",
          "ann|post:moderate",
        ]);
        t.expect(pairs(await perms.list({ subject: "Ann" }))).toEqual(["Ann|post:moderate"]);
        t.expect(pairs(await perms.list({ subject: "a/b" }))).toEqual(["a/b|post:moderate"]);
        t.expect((await perms.list({ permission: "post:moderate" })).map((g) => g.subject)).toEqual(
          [...subjects].sort(),
        );
        t.expect(pairs(await perms.list({ permission: "billing:refund" }))).toEqual([
          "ann|billing:refund",
        ]);
        t.expect((await perms.list()).length).toBe(subjects.length + 1);
        t.expect((await perms.listSubjects()).map((s) => s.id)).toEqual([...subjects].sort());
      },
      timeout,
    );

    t.test(
      "expired grants are excluded and can be replaced",
      async () => {
        let now = T0;
        const perms = engine(await make(), () => now);
        await perms.grant({ subject: "u1", permission: "post:moderate", expiresAt: T0 + HOUR });
        t.expect((await perms.list({ permission: "post:moderate" })).length).toBe(1);
        t.expect(await perms.can("u1", "post.publish", { id: "p", authorId: "x" })).toBe(true);
        now = T0 + HOUR;
        t.expect(await perms.list({ permission: "post:moderate" })).toEqual([]);
        t.expect(await perms.list({ subject: "u1" })).toEqual([]);
        t.expect((await perms.list({ subject: "u1", includeExpired: true })).length).toBe(1);
        t.expect(await perms.can("u1", "post.publish", { id: "p", authorId: "x" })).toBe(false);
        const renewed = await perms.grant({ subject: "u1", permission: "post:moderate" });
        t.expect(renewed.created).toBe(true);
        t.expect((await perms.list({ subject: "u1" })).length).toBe(1);
      },
      timeout,
    );

    t.test(
      "deleting the granting admin's subject record keeps the grant",
      async () => {
        const storage = await make();
        const perms = engine(storage);
        await perms.upsertSubject({ id: "admin_1", name: "Admin" });
        await perms.setRole({ subject: "admin_1", role: "admin" });
        const { grant } = await perms.grant({
          subject: "u1",
          permission: "post:moderate",
          actor: "admin_1",
        });
        await storage.removeItem(subjectKey("admin_1"));
        t.expect((await perms.getSubject("admin_1")).record).toBeNull();
        t.expect(await perms.list({ subject: "u1" })).toEqual([grant]);
        t.expect(grant.grantedBy).toBe("admin_1");
      },
      timeout,
    );
  });
}
