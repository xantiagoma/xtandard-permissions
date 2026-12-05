/**
 * The example catalog the standalone image serves when `PERMISSIONS_CATALOG` is unset. Copy it as
 * a starting point: roles (least → most privileged), assignable permissions, and per-role rules
 * that read grants and the resource.
 */
import { definePermissions } from "../../../src/catalog.ts";

interface Post {
  id: string;
  authorId: string;
}

type Definition = {
  post: ["read", { name: "publish"; type: Post; required: true }, "delete"];
  billing: ["refund"];
};

export const permissions = definePermissions<Definition>()({
  roles: ["guest", "member", "editor", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  managerRoles: ["admin"],
  assignable: ["post:moderate", "billing:refund"],
  labels: {
    roles: {
      admin: "Administrator",
      editor: { label: "Editor", description: "Publishes any post" },
    },
    permissions: { "post:moderate": "Moderate posts", "billing:refund": "Issue refunds" },
  },
  rules: {
    guest: () => ({
      post: { read: true, publish: false, delete: false },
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
      post: { read: true, publish: true, delete: false },
      billing: { refund: false },
    }),
    admin: () => ({ post: { read: true, publish: true, delete: true }, billing: { refund: true } }),
  },
});
