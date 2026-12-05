/**
 * A Drive-like catalog: roles and rules as usual, plus a **relation schema** (ReBAC). Teams nest,
 * folders nest, documents inherit from their folder, a document can be public (`user:*`) and a
 * block list removes readers (an exclusion).
 */
import {
  computed,
  definePermissions,
  defineRelations,
  direct,
  exclusion,
  from,
  union,
  type RelationFacts,
} from "@xtandard/permissions";

export const relations = defineRelations({
  user: {},
  team: { member: direct("user", "team#member") },
  folder: {
    owner: direct("user"),
    parent: direct("folder"),
    editor: union(direct("user", "team#member"), computed("owner"), from("parent", "editor")),
    viewer: union(direct("user", "team#member"), computed("editor"), from("parent", "viewer")),
  },
  doc: {
    parent: direct("folder"),
    owner: direct("user"),
    editor: union(direct("user", "team#member"), computed("owner"), from("parent", "editor")),
    viewer: union(
      direct("user", "user:*", "team#member"),
      computed("editor"),
      from("parent", "viewer"),
    ),
    blocked: direct("user"),
    reader: exclusion(computed("viewer"), computed("blocked")),
  },
});

export interface Doc {
  id: string;
}

export type Definition = { doc: [{ name: "delete"; type: Doc; required: true }] };

/** Rules stay synchronous: they read relationships preloaded with `perms.loadRelations(...)`. */
export interface Ctx {
  rebac: RelationFacts<typeof relations>;
}

export const catalog = definePermissions<Definition, Ctx>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  managerRoles: ["admin"],
  assignable: [],
  relations,
  rules: {
    guest: () => ({ doc: { delete: () => false } }),
    // Only a document's owner deletes it: a relationship, read synchronously from the facts.
    member: ({ user, ctx }) => ({
      doc: { delete: (doc) => ctx.rebac.relation(`user:${user!.id}`, "owner", `doc:${doc!.id}`) },
    }),
    admin: () => ({ doc: { delete: () => true } }),
  },
});
