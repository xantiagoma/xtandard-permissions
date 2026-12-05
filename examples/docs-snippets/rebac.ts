// REBAC: the relation schema in the catalog, tuples, checks with a path, listing, rules, guards.
import {
  computed,
  createPermissions,
  definePermissions,
  defineRelations,
  direct,
  exclusion,
  from,
  union,
  type RelationFacts,
} from "@xtandard/permissions";
import { requireRelation } from "@xtandard/permissions/hono";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import type { MiddlewareHandler } from "hono";

// 1. The schema, next to roles and rules.
export const relations = defineRelations({
  user: {},
  group: { member: direct("user", "group#member") },
  folder: {
    owner: direct("user"),
    parent: direct("folder"),
    viewer: union(direct("user", "group#member"), computed("owner"), from("parent", "viewer")),
  },
  doc: {
    parent: direct("folder"),
    owner: direct("user"),
    editor: union(direct("user", "group#member"), computed("owner")),
    viewer: union(direct("user", "user:*"), computed("editor"), from("parent", "viewer")),
    blocked: direct("user"),
    reader: exclusion(computed("viewer"), computed("blocked")),
  },
});

type Definition = { doc: [{ name: "delete"; type: { id: string }; required: true }] };
type Ctx = { rebac: RelationFacts<typeof relations> };

export const catalog = definePermissions<Definition, Ctx>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: [],
  relations,
  rules: {
    guest: () => ({ doc: { delete: () => false } }),
    // Rules stay synchronous: they read relationships preloaded into `ctx`.
    member: ({ user, ctx }) => ({
      doc: { delete: (doc) => ctx.rebac.relation(`user:${user!.id}`, "owner", `doc:${doc!.id}`) },
    }),
    admin: () => ({ doc: { delete: () => true } }),
  },
});

const perms = createPermissions({ catalog, storage: createMemoryStorage() });

// 2. Tuples: idempotent writes, validated against the schema, recorded in the history.
await perms.writeRelationship({ object: "group:eng", relation: "member", subject: "user:ana" });
await perms.writeRelationship({
  object: "folder:7",
  relation: "viewer",
  subject: "group:eng#member",
});
await perms.writeRelationship({ object: "doc:1", relation: "parent", subject: "folder:7" });
await perms.writeRelationship({
  object: "doc:2",
  relation: "viewer",
  subject: "user:*", // public
  actor: "admin_1",
  reason: "Public link",
});

// 3. Checks, with the chain of relations that decided them.
const { allowed, path } = await perms.checkRelation({
  subject: "user:ana",
  relation: "viewer",
  object: "doc:1",
});
// allowed: true
// path: ["doc:1#viewer", "folder:7#viewer (from doc:1#parent)", "group:eng#member", "user:ana"]
console.log(allowed, path);

// 4. Listing: filter a list, or see who has access.
await perms.listObjects({ subject: "user:ana", relation: "viewer", type: "doc" }); // ["doc:1", "doc:2"]
await perms.listRelationSubjects({ object: "doc:1", relation: "viewer" }); // ["user:ana"]
await perms.readRelationships({ object: "doc:1" }); // stored tuples, paginated

// 5. In rules: preload, then check synchronously.
const rebac = await perms.loadRelations(["doc:1"]);
await perms.can({ id: "ana" }, "doc.delete", { id: "1" }, { ctx: { rebac } });

// …or ask the engine from an async rule (evaluated by check() / can(), not the sync ability).
declare const engine: typeof perms; // the engine, built after the catalog
export const asyncCatalog = definePermissions<Definition>()({
  roles: ["guest", "member"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: [],
  relations,
  rules: {
    guest: () => ({ doc: { delete: () => false } }),
    member: ({ user }, { asyncRule }) => ({
      doc: {
        delete: asyncRule(
          async (doc: { id: string }) =>
            (
              await engine.checkRelation({
                subject: `user:${user!.id}`,
                relation: "owner",
                object: `doc:${doc.id}`,
              })
            ).allowed,
        ),
      },
    }),
  },
});

// 6. Guard a route: the caller (`user:{id}`) must have the relation on the object.
declare const provider: Parameters<typeof requireRelation>[3]["provider"];
export const canEdit: MiddlewareHandler = requireRelation(
  perms,
  "editor",
  (c) => `doc:${c.req.param("id")}`,
  { provider },
);
