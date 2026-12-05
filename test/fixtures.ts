/**
 * The shared test catalog: four roles (least → most privileged), two
 * assignable permissions, rules that read grants through `hasPermission`.
 *
 * @module
 */

import {
  computed,
  definePermissions,
  defineRelations,
  direct,
  exclusion,
  from,
  intersection,
  union,
} from "../src/catalog.ts";

export interface Post {
  id: string;
  authorId: string;
}

export type Definition = {
  post: ["read", { name: "publish"; type: Post; required: true }, "delete"];
  billing: ["refund"];
};

export const catalog = definePermissions<Definition>()({
  roles: ["guest", "member", "editor", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  managerRoles: ["admin"],
  assignable: ["post:moderate", "billing:refund"],
  labels: {
    roles: { admin: "Administrator", editor: { label: "Editor", description: "Edits posts" } },
    permissions: { "post:moderate": "Moderate posts" },
  },
  rules: {
    guest: () => ({
      post: { read: true, publish: () => false, delete: false },
      billing: { refund: false },
    }),
    member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => ({
      post: {
        read: true,
        publish: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () =>
          hasPermission(permissions, "post:moderate"),
        ),
        delete: false,
      },
      billing: { refund: hasPermission(permissions, "billing:refund") },
    }),
    editor: () => ({
      post: { read: true, publish: () => true, delete: false },
      billing: { refund: false },
    }),
    admin: () => ({
      post: { read: true, publish: () => true, delete: true },
      billing: { refund: true },
    }),
  },
});

/** A catalog whose assignable names are paths, with `directGrants` on. */
export const directCatalog = definePermissions<{ report: ["export", "view"] }>()({
  roles: ["guest", "member"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["report.export"],
  directGrants: true,
  rules: {
    guest: () => ({ report: { export: false, view: false } }),
    member: () => ({ report: { export: false, view: true } }),
  },
});

/**
 * A Drive-like relation schema (ReBAC, ADR 0013): nested groups, nested folders, documents with
 * owners / editors / viewers, a public wildcard, a block list (exclusion) and an intersection.
 */
export const driveRelations = defineRelations({
  user: {},
  group: { member: direct("user", "group#member") },
  folder: {
    owner: direct("user"),
    parent: direct("folder"),
    editor: union(direct("user", "group#member"), computed("owner"), from("parent", "editor")),
    viewer: union(direct("user", "group#member"), computed("editor"), from("parent", "viewer")),
  },
  doc: {
    parent: direct("folder"),
    owner: direct("user"),
    editor: union(direct("user", "group#member"), computed("owner"), from("parent", "editor")),
    viewer: union(
      direct("user", "user:*", "group#member"),
      computed("editor"),
      from("parent", "viewer"),
    ),
    blocked: direct("user"),
    reader: exclusion(computed("viewer"), computed("blocked")),
    approver: intersection(computed("editor"), direct("user")),
  },
});

export type DocDefinition = { doc: [{ name: "read"; type: { id: string } }] };

/** The test catalog with the Drive relations. */
export const rebacCatalog = definePermissions<DocDefinition>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: [],
  relations: driveRelations,
  rules: {
    guest: () => ({ doc: { read: false } }),
    member: () => ({ doc: { read: false } }),
    admin: () => ({ doc: { read: true } }),
  },
});
