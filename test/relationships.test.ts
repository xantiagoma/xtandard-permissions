import { describe, expect, test } from "vitest";
import { definePermissions, direct, RelationSchemaError } from "../src/catalog.ts";
import { createPermissions, type PermissionsOptions } from "../src/engine.ts";
import { HookDeniedError } from "../src/hooks/contract.ts";
import { reverseRelationshipKey } from "../src/keys.ts";
import { createMemoryStorage } from "../src/storage/memory.ts";
import { catalog, driveRelations, rebacCatalog, type DocDefinition } from "./fixtures.ts";
import { DRIVE_TUPLES } from "./relationship-contract.ts";

const engine = (
  options: Omit<Partial<PermissionsOptions<DocDefinition>>, "catalog" | "storage"> = {},
) => createPermissions({ catalog: rebacCatalog, storage: createMemoryStorage(), ...options });

describe("catalog relations", () => {
  test("are exposed (validated) and null when absent", () => {
    expect(rebacCatalog.relations).toBe(driveRelations);
    expect(catalog.relations).toBeNull();
  });

  test("an invalid schema throws RelationSchemaError at definePermissions", () => {
    expect(() =>
      definePermissions()({
        roles: ["guest", "member"],
        guestRole: "guest",
        defaultRole: "member",
        assignable: [],
        relations: { doc: { viewer: direct("nobody") } },
        rules: { guest: () => ({}), member: () => ({}) },
      }),
    ).toThrow(RelationSchemaError);
  });

  test("an engine without relations refuses ReBAC calls", async () => {
    const perms = createPermissions({ catalog, storage: createMemoryStorage() });
    await expect(
      perms.writeRelationship({ object: "doc:1", relation: "viewer", subject: "user:a" }),
    ).rejects.toThrow(RelationSchemaError);
  });
});

describe("relationship writes", () => {
  test("a before hook can deny; nothing is stored", async () => {
    const perms = engine({
      hooks: {
        before: (event) => {
          if (event.type === "relationship.write") throw new HookDeniedError("no");
        },
      },
    });
    await expect(
      perms.writeRelationship({ object: "doc:1", relation: "viewer", subject: "user:a" }),
    ).rejects.toThrow("no");
    expect((await perms.readRelationships()).relationships).toEqual([]);
    expect(await perms.storage.getKeys("perm/")).toEqual([]);
  });

  test("readonly engines refuse writes", async () => {
    const perms = engine({ readonly: true });
    await expect(
      perms.writeRelationship({ object: "doc:1", relation: "viewer", subject: "user:a" }),
    ).rejects.toMatchObject({ name: "ReadonlyError" });
    await expect(
      perms.deleteRelationship({ object: "doc:1", relation: "viewer", subject: "user:a" }),
    ).rejects.toMatchObject({ name: "ReadonlyError" });
  });

  test("an idempotent re-write heals a missing reverse key", async () => {
    const perms = engine();
    const tuple = { object: "group:eng", relation: "member", subject: "user:ana" };
    await perms.writeRelationship(tuple);
    await perms.storage.removeItem(
      reverseRelationshipKey(tuple.object, tuple.relation, tuple.subject),
    );
    expect((await perms.writeRelationship(tuple)).created).toBe(false);
    expect(
      await perms.listObjects({ subject: "user:ana", relation: "member", type: "group" }),
    ).toEqual(["group:eng"]);
  });

  test("a delete of a tuple the schema no longer allows still works", async () => {
    const storage = createMemoryStorage();
    const perms = createPermissions({ catalog: rebacCatalog, storage });
    await perms.writeRelationship({ object: "doc:1", relation: "owner", subject: "user:a" });
    const narrowed = definePermissions()({
      roles: ["guest", "member"],
      guestRole: "guest",
      defaultRole: "member",
      assignable: [],
      relations: { user: {}, doc: { viewer: direct("user") } },
      rules: { guest: () => ({}), member: () => ({}) },
    });
    const later = createPermissions({ catalog: narrowed, storage });
    expect(
      (await later.deleteRelationship({ object: "doc:1", relation: "owner", subject: "user:a" }))
        .removed,
    ).toBe(true);
  });
});

describe("checks", () => {
  test("unknown relations and malformed refs are rejected", async () => {
    const perms = engine();
    await expect(
      perms.checkRelation({ subject: "user:a", relation: "nope", object: "doc:1" }),
    ).rejects.toThrow(RelationSchemaError);
    await expect(
      perms.checkRelation({ subject: "nocolon" as "user:a", relation: "viewer", object: "doc:1" }),
    ).rejects.toMatchObject({ name: "ValidationError" });
  });

  test("maxDepth bounds checks (RelationDepthError) and listings (cut)", async () => {
    const perms = engine({ relations: { maxDepth: 2 } });
    for (const tuple of DRIVE_TUPLES) await perms.writeRelationship(tuple);
    await expect(
      perms.checkRelation({ subject: "user:bob", relation: "viewer", object: "doc:1" }),
    ).rejects.toMatchObject({ name: "RelationDepthError" });
    expect(
      await perms.listObjects({ subject: "user:bob", relation: "viewer", type: "doc" }),
    ).toEqual(["doc:2"]);
  });

  test("an aborted signal cancels the read", async () => {
    const perms = engine();
    const controller = new AbortController();
    controller.abort();
    await expect(
      perms.checkRelation(
        { subject: "user:a", relation: "viewer", object: "doc:1" },
        { signal: controller.signal },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  test("concurrent checks share in-flight reads", async () => {
    const storage = createMemoryStorage();
    let scans = 0;
    const counting = {
      ...storage,
      getKeys: (prefix: string) => (scans++, storage.getKeys(prefix)),
    };
    const perms = createPermissions({ catalog: rebacCatalog, storage: counting });
    await perms.writeRelationship({ object: "doc:1", relation: "viewer", subject: "user:a" });
    scans = 0;
    const query = { subject: "user:a", relation: "viewer", object: "doc:1" } as const;
    const results = await Promise.all(Array.from({ length: 10 }, () => perms.checkRelation(query)));
    expect(results.every((r) => r.allowed)).toBe(true);
    expect(scans).toBe(1);
  });

  test("preloaded facts work inside permix rules (synchronously)", async () => {
    type Def = { doc: [{ name: "read"; type: { id: string }; required: true }] };
    type Ctx = { rebac: { relation(s: string, r: string, o: string): boolean } };
    const docs = definePermissions<Def, Ctx>()({
      roles: ["guest", "member"],
      guestRole: "guest",
      defaultRole: "member",
      assignable: [],
      relations: driveRelations,
      rules: {
        guest: () => ({ doc: { read: () => false } }),
        member: ({ user, ctx }) => ({
          doc: {
            read: (doc) => ctx.rebac.relation(`user:${user!.id}`, "reader", `doc:${doc!.id}`),
          },
        }),
      },
    });
    const perms = createPermissions({ catalog: docs, storage: createMemoryStorage() });
    for (const tuple of DRIVE_TUPLES) await perms.writeRelationship(tuple);
    const rebac = await perms.loadRelations(["doc:1"]);
    expect(await perms.can("ana", "doc.read", { id: "1" }, { ctx: { rebac } })).toBe(true);
    expect(await perms.can("bob", "doc.read", { id: "1" }, { ctx: { rebac } })).toBe(false);
    const ability = await perms.ability("ana", { ctx: { rebac } });
    expect(ability.check("doc.read", { id: "1" }).allowed).toBe(true);
  });
});
