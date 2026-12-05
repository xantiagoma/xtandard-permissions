/**
 * Relationship (ReBAC tuple) conformance (ADR 0013): the engine's tuple guarantees, run against
 * every wrapped driver next to the grant conformance.
 *
 * - writes and deletes are idempotent (one key, one history entry, hooks once);
 * - N concurrent writes of one tuple leave exactly one tuple (one engine and several engines;
 *   with compare-and-swap exactly one reports `created: true`);
 * - reads by (object, relation), by object, by type and by subject (the reverse index), paginated;
 * - ids with `/`, `:`, `%` and non-ASCII round-trip; `#` in an id is rejected (it starts a userset);
 * - userset (`group:eng#member`) and wildcard (`user:*`) subjects;
 * - `checkRelation` / `listObjects` / `listRelationSubjects` agree on a Drive-like schema (nested
 *   groups, nested folders, a public wildcard, a block list (exclusion), an intersection);
 * - `repairRelationships` restores a lost reverse key.
 *
 * No `.test.ts` suffix: it only runs when imported by a driver's test.
 *
 * @module
 */

import type { ConformanceTestApi } from "@xtandard/kit/storage/testing";
import { createPermissions } from "../src/engine.ts";
import type { AfterEvent } from "../src/hooks/contract.ts";
import { reverseRelationshipKey } from "../src/keys.ts";
import { isCompareAndSwap, type PermissionsStorage } from "../src/storage/contract.ts";
import { rebacCatalog } from "./fixtures.ts";

/** Options for {@link runRelationshipContractTests}. */
export interface RelationshipContractOptions {
  /** The injected test API (`{ describe, test, expect }` from vitest or bun:test). */
  t: ConformanceTestApi;
  /** Per-test timeout (live backends). */
  timeout?: number;
  /** Concurrent writes of one tuple (default 25). */
  concurrency?: number;
}

const T0 = Date.parse("2026-12-01T00:00:00.000Z");

const errorName = async (run: () => Promise<unknown>): Promise<string | null> => {
  try {
    await run();
    return null;
  } catch (error) {
    return error instanceof Error ? error.name : String(error);
  }
};

/** The Drive-like tuples every listing case runs on. */
export const DRIVE_TUPLES: readonly { object: string; relation: string; subject: string }[] = [
  { object: "group:eng", relation: "member", subject: "user:ana" },
  { object: "group:eng", relation: "member", subject: "group:design#member" },
  { object: "group:design", relation: "member", subject: "user:bob" },
  { object: "folder:root", relation: "owner", subject: "user:olga" },
  { object: "folder:root", relation: "viewer", subject: "group:eng#member" },
  { object: "folder:sub/2", relation: "parent", subject: "folder:root" },
  { object: "doc:1", relation: "parent", subject: "folder:sub/2" },
  { object: "doc:1", relation: "blocked", subject: "user:bob" },
  { object: "doc:2", relation: "viewer", subject: "user:*" },
  { object: "doc:4", relation: "editor", subject: "group:eng#member" },
  { object: "doc:4", relation: "approver", subject: "user:ana" },
  { object: "doc:4", relation: "approver", subject: "user:dan" },
  { object: "doc:zoë:50%/x", relation: "owner", subject: "user:a/b%" },
];

/** Register the relationship conformance suite for one storage factory (fresh storage per test). */
export function runRelationshipContractTests(
  name: string,
  make: () => PermissionsStorage | Promise<PermissionsStorage>,
  options: RelationshipContractOptions,
): void {
  const { t, timeout } = options;
  const n = options.concurrency ?? 25;
  const engine = (storage: PermissionsStorage, events?: AfterEvent[]) =>
    createPermissions({
      catalog: rebacCatalog,
      storage,
      now: () => T0,
      cache: false,
      ...(events ? { hooks: { after: (event: AfterEvent) => void events.push(event) } } : {}),
    });
  const drive = async (storage: PermissionsStorage) => {
    const perms = engine(storage);
    for (const tuple of DRIVE_TUPLES) await perms.writeRelationship(tuple);
    return perms;
  };
  const tuple = { object: "doc:1", relation: "viewer", subject: "user:ana" } as const;

  t.describe(`relationship conformance: ${name}`, () => {
    t.test(
      "writes are idempotent",
      async () => {
        const events: AfterEvent[] = [];
        const perms = engine(await make(), events);
        const first = await perms.writeRelationship({ ...tuple, actor: "admin_1", reason: "r" });
        const again = await perms.writeRelationship({ ...tuple, actor: "admin_2" });
        t.expect(first.created).toBe(true);
        t.expect(again.created).toBe(false);
        t.expect(again.relationship).toEqual(first.relationship);
        t.expect(first.relationship).toEqual({
          ...tuple,
          createdBy: "admin_1",
          createdAt: new Date(T0).toISOString(),
          reason: "r",
        });
        t.expect((await perms.readRelationships()).relationships).toEqual([first.relationship]);
        const history = (await perms.history({ subject: "user:ana" })).entries;
        t.expect(history.map((e) => [e.type, e.object, e.relation])).toEqual([
          ["relate", "doc:1", "viewer"],
        ]);
        t.expect(events.map((e) => e.type)).toEqual(["relationship.written"]);
      },
      timeout,
    );

    t.test(
      `${n} concurrent writes of one tuple (one engine) → exactly one tuple`,
      async () => {
        const perms = engine(await make());
        const results = await Promise.all(
          Array.from({ length: n }, (_, i) =>
            perms.writeRelationship({ ...tuple, actor: `a${i}` }),
          ),
        );
        t.expect(results.filter((r) => r.created).length).toBe(1);
        t.expect((await perms.readRelationships()).relationships.length).toBe(1);
        t.expect((await perms.history({ subject: tuple.subject })).entries.length).toBe(1);
      },
      timeout,
    );

    t.test(
      `${n} concurrent writes of one tuple (several engines) → exactly one tuple`,
      async () => {
        const storage = await make();
        const engines = Array.from({ length: 5 }, () => engine(storage));
        const results = await Promise.all(
          Array.from({ length: n }, (_, i) =>
            engines[i % engines.length]!.writeRelationship({ ...tuple, actor: `a${i}` }),
          ),
        );
        t.expect((await engines[0]!.readRelationships()).relationships.length).toBe(1);
        t.expect(
          (await engines[0]!.readRelationships({ subject: tuple.subject })).relationships.length,
        ).toBe(1);
        const created = results.filter((r) => r.created).length;
        if (isCompareAndSwap(storage)) t.expect(created).toBe(1);
        else t.expect(created >= 1).toBe(true);
      },
      timeout,
    );

    t.test(
      "deletes are idempotent",
      async () => {
        const events: AfterEvent[] = [];
        const perms = engine(await make(), events);
        t.expect((await perms.deleteRelationship(tuple)).removed).toBe(false);
        await perms.writeRelationship(tuple);
        const removed = await perms.deleteRelationship({ ...tuple, reason: "left" });
        t.expect(removed.removed).toBe(true);
        t.expect(removed.relationship?.subject).toBe("user:ana");
        t.expect((await perms.deleteRelationship(tuple)).removed).toBe(false);
        t.expect((await perms.readRelationships()).relationships).toEqual([]);
        t.expect((await perms.readRelationships({ subject: "user:ana" })).relationships).toEqual(
          [],
        );
        t.expect((await perms.checkRelation(tuple)).allowed).toBe(false);
        const types = (await perms.history({ subject: "user:ana" })).entries.map((e) => e.type);
        t.expect(types).toEqual(["unrelate", "relate"]);
        t.expect(events.map((e) => e.type)).toEqual([
          "relationship.written",
          "relationship.deleted",
        ]);
      },
      timeout,
    );

    t.test(
      "reads by (object, relation), object, type and subject, with pagination",
      async () => {
        const perms = await drive(await make());
        const refs = (page: {
          relationships: { object: string; relation: string; subject: string }[];
        }) => page.relationships.map((r) => `${r.object}#${r.relation}@${r.subject}`);
        t.expect(
          refs(await perms.readRelationships({ object: "group:eng", relation: "member" })),
        ).toEqual(["group:eng#member@group:design#member", "group:eng#member@user:ana"]);
        t.expect(refs(await perms.readRelationships({ object: "doc:4" }))).toEqual([
          "doc:4#approver@user:ana",
          "doc:4#approver@user:dan",
          "doc:4#editor@group:eng#member",
        ]);
        t.expect((await perms.readRelationships({ object: "doc" })).relationships.length).toBe(7);
        t.expect(refs(await perms.readRelationships({ subject: "user:ana" }))).toEqual([
          "doc:4#approver@user:ana",
          "group:eng#member@user:ana",
        ]);
        t.expect(
          refs(await perms.readRelationships({ subject: "user:ana", object: "group" })),
        ).toEqual(["group:eng#member@user:ana"]);
        t.expect(refs(await perms.readRelationships({ subject: "group:eng#member" }))).toEqual([
          "doc:4#editor@group:eng#member",
          "folder:root#viewer@group:eng#member",
        ]);
        t.expect(refs(await perms.readRelationships({ subject: "user:*" }))).toEqual([
          "doc:2#viewer@user:*",
        ]);
        // Pages of 5 cover every tuple exactly once, in order.
        const all = refs(await perms.readRelationships());
        t.expect(all.length).toBe(DRIVE_TUPLES.length);
        const paged: string[] = [];
        let cursor: string | undefined;
        do {
          const page = await perms.readRelationships({ limit: 5, ...(cursor ? { cursor } : {}) });
          paged.push(...refs(page));
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        t.expect(paged).toEqual(all);
      },
      timeout,
    );

    t.test(
      "ids with / : % and non-ASCII round-trip; # in an id is rejected; ids are case-sensitive",
      async () => {
        const perms = await drive(await make());
        await perms.writeRelationship({
          object: "doc:zoë:50%/x",
          relation: "viewer",
          subject: "user:Ana",
        });
        t.expect(
          (await perms.readRelationships({ object: "doc:zoë:50%/x" })).relationships.map(
            (r) => r.subject,
          ),
        ).toEqual(["user:a/b%", "user:Ana"]);
        t.expect(
          (
            await perms.checkRelation({
              subject: "user:a/b%",
              relation: "viewer",
              object: "doc:zoë:50%/x",
            })
          ).allowed,
        ).toBe(true);
        t.expect(
          (
            await perms.checkRelation({
              subject: "user:ana",
              relation: "viewer",
              object: "doc:zoë:50%/x",
            })
          ).allowed,
        ).toBe(false);
        t.expect(
          await perms.listObjects({ subject: "user:a/b%", relation: "owner", type: "doc" }),
        ).toEqual(["doc:zoë:50%/x"]);
        t.expect(
          await perms.listObjects({ subject: "user:Ana", relation: "viewer", type: "doc" }),
        ).toEqual(["doc:2", "doc:zoë:50%/x"]);
        t.expect(
          await errorName(() =>
            perms.writeRelationship({ object: "doc:a#b", relation: "viewer", subject: "user:ana" }),
          ),
        ).toBe("ValidationError");
        t.expect(
          await errorName(() =>
            perms.writeRelationship({
              object: "doc:1",
              relation: "viewer",
              subject: "folder:root",
            }),
          ),
        ).toBe("RelationSchemaError");
        t.expect(
          await errorName(() =>
            perms.writeRelationship({ object: "doc:1", relation: "nope", subject: "user:ana" }),
          ),
        ).toBe("RelationSchemaError");
      },
      timeout,
    );

    t.test(
      "checks: usersets, nested groups and folders, wildcards, exclusion, intersection",
      async () => {
        const perms = await drive(await make());
        const check = async (subject: string, relation: string, object: string) =>
          (
            await perms.checkRelation({
              subject: subject as "user:x",
              relation,
              object: object as "doc:x",
            })
          ).allowed;
        const explained = await perms.checkRelation({
          subject: "user:ana",
          relation: "viewer",
          object: "doc:1",
        });
        t.expect(explained.allowed).toBe(true);
        t.expect(explained.path[0]).toBe("doc:1#viewer");
        t.expect(explained.path.at(-1)).toBe("user:ana");
        t.expect(explained.path.includes("group:eng#member")).toBe(true);
        t.expect(await check("user:bob", "viewer", "doc:1")).toBe(true); // nested group
        t.expect(await check("user:bob", "reader", "doc:1")).toBe(false); // blocked
        t.expect(await check("user:ana", "reader", "doc:1")).toBe(true);
        t.expect(await check("user:olga", "editor", "doc:1")).toBe(true); // owner of the root folder
        t.expect(await check("user:zed", "viewer", "doc:2")).toBe(true); // wildcard
        t.expect(await check("user:zed", "viewer", "doc:1")).toBe(false);
        t.expect(await check("user:ana", "approver", "doc:4")).toBe(true);
        t.expect(await check("user:dan", "approver", "doc:4")).toBe(false); // not an editor
        t.expect(await check("group:design#member", "member", "group:eng")).toBe(true);
      },
      timeout,
    );

    t.test(
      "listObjects agrees with checks",
      async () => {
        const perms = await drive(await make());
        const list = (subject: string, relation: string, type: string) =>
          perms.listObjects({ subject: subject as "user:x", relation, type: type as "doc" });
        t.expect(await list("user:ana", "viewer", "doc")).toEqual(["doc:1", "doc:2", "doc:4"]);
        t.expect(await list("user:bob", "viewer", "doc")).toEqual(["doc:1", "doc:2", "doc:4"]);
        t.expect(await list("user:bob", "reader", "doc")).toEqual(["doc:2", "doc:4"]);
        t.expect(await list("user:ana", "approver", "doc")).toEqual(["doc:4"]);
        t.expect(await list("user:dan", "approver", "doc")).toEqual([]);
        t.expect(await list("user:dan", "viewer", "doc")).toEqual(["doc:2"]);
        t.expect(await list("user:olga", "editor", "folder")).toEqual([
          "folder:root",
          "folder:sub/2",
        ]);
        t.expect(await list("user:olga", "viewer", "doc")).toEqual(["doc:1", "doc:2"]);
        t.expect(await list("user:ana", "member", "group")).toEqual(["group:eng"]);
        t.expect(await list("user:bob", "member", "group")).toEqual(["group:design", "group:eng"]);
        t.expect(await list("group:design#member", "member", "group")).toEqual([
          "group:design",
          "group:eng",
        ]);
      },
      timeout,
    );

    t.test(
      "listRelationSubjects agrees with checks",
      async () => {
        const perms = await drive(await make());
        const list = (object: string, relation: string, type?: string) =>
          perms.listRelationSubjects({
            object: object as "doc:x",
            relation,
            ...(type ? { type: type as "user" } : {}),
          });
        t.expect(await list("doc:1", "viewer")).toEqual(["user:ana", "user:bob", "user:olga"]);
        t.expect(await list("doc:1", "reader")).toEqual(["user:ana", "user:olga"]);
        t.expect(await list("doc:2", "viewer")).toEqual(["user:*"]);
        t.expect(await list("doc:4", "approver")).toEqual(["user:ana"]);
        t.expect(await list("doc:4", "editor", "user")).toEqual(["user:ana", "user:bob"]);
        t.expect(await list("doc:4", "editor", "group")).toEqual([]);
        t.expect(await list("group:eng", "member")).toEqual(["user:ana", "user:bob"]);
      },
      timeout,
    );

    t.test(
      "repairRelationships restores a lost reverse key; preloaded facts check synchronously",
      async () => {
        const storage = await make();
        const perms = await drive(storage);
        await storage.removeItem(reverseRelationshipKey("group:eng", "member", "user:ana"));
        t.expect(
          await perms.listObjects({ subject: "user:ana", relation: "member", type: "group" }),
        ).toEqual([]);
        const report = await perms.repairRelationships();
        t.expect([report.scanned, report.restored, report.removed]).toEqual([
          DRIVE_TUPLES.length,
          1,
          0,
        ]);
        t.expect(
          await perms.listObjects({ subject: "user:ana", relation: "member", type: "group" }),
        ).toEqual(["group:eng"]);
        const facts = await perms.loadRelations(["doc:1", "doc:4"]);
        t.expect(facts.relation("user:bob", "viewer", "doc:1")).toBe(true);
        t.expect(facts.relation("user:bob", "reader", "doc:1")).toBe(false);
        t.expect(facts.check({ subject: "user:ana", relation: "approver", object: "doc:4" })).toBe(
          true,
        );
        t.expect(facts.relation("user:zed", "viewer", "doc:2")).toBe(false); // not loaded
      },
      timeout,
    );
  });
}
