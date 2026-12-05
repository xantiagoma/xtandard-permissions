// README "Quick start" / GETTING_STARTED / CATALOG: the catalog every other snippet imports.
import { definePermissions } from "@xtandard/permissions/catalog";

export interface Post {
  id: string;
  authorId: string;
  status: "draft" | "published";
}

// The permix definition: resources → actions. An action with a `type` is checked against that data
// (`required: true`: every check passes it, and its rule is a function, never a constant).
export type Definition = {
  post: [
    "read",
    { name: "publish"; type: Post; required: true },
    { name: "delete"; type: Post; required: true },
  ];
  billing: ["refund"];
};

export const permissions = definePermissions<Definition>()({
  roles: ["guest", "member", "editor", "admin"], // least → most privileged
  guestRole: "guest", // no session
  defaultRole: "member", // signed in, role missing or unknown
  managerRoles: ["admin"], // who may grant, revoke and set roles
  assignable: ["post:moderate", "billing:refund"], // what an admin can grant one subject
  labels: {
    roles: { admin: "Administrator" },
    permissions: {
      "post:moderate": { label: "Moderate posts", description: "Publish anyone's post" },
    },
  },
  rules: {
    guest: () => ({
      post: { read: true, publish: () => false, delete: () => false },
      billing: { refund: false },
    }),
    member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => ({
      post: {
        read: true,
        // Your own posts, or anyone's with the `post:moderate` grant.
        publish: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () =>
          hasPermission(permissions, "post:moderate"),
        ),
        delete: fieldEquals<Post, "authorId">(user!.id, { field: "authorId" }),
      },
      billing: { refund: hasPermission(permissions, "billing:refund") },
    }),
    editor: () => ({
      post: { read: true, publish: () => true, delete: () => false },
      billing: { refund: false },
    }),
    admin: () => ({
      post: { read: true, publish: () => true, delete: () => true },
      billing: { refund: true },
    }),
  },
});
