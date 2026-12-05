/**
 * The shared test catalog: four roles (least → most privileged), two
 * assignable permissions, rules that read grants through `hasPermission`.
 *
 * @module
 */

import { definePermissions } from "../src/catalog.ts";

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
