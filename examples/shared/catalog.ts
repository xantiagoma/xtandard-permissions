/**
 * The catalog every example shares — one `definePermissions()` file, imported
 * by servers, guards, the React app and the demos alike
 * (`@xtandard/permissions/catalog` depends only on `@xtandard/lib/policy`, so
 * this file also runs in the browser).
 *
 * A small publishing app:
 *
 * - **Roles** (least → most privileged): `guest` (no session), `member` (the
 *   default for a signed-in user), `editor`, `admin` (manages permissions).
 * - **Assignable permissions** an admin grants per user: `post:moderate`
 *   (publish / delete anyone's posts) and `billing:refund`.
 * - **Data rules**: a member edits, publishes and deletes **their own** posts
 *   (`fieldEquals(user.id, { field: "authorId" })`), and manages the projects
 *   they own.
 */
import { definePermissions } from "@xtandard/permissions/catalog";

/** A blog post: the rules read `authorId`. */
export interface Post {
  id: string;
  title: string;
  authorId: string;
}

/** A project: the rules read `ownerId`. */
export interface Project {
  id: string;
  name: string;
  ownerId: string;
}

/** Every resource and action the app checks (`"post.publish"`, `"billing.refund"`, …). */
export type Definition = {
  post: [
    "read",
    "create",
    { name: "edit"; type: Post; required: true },
    { name: "publish"; type: Post; required: true },
    { name: "delete"; type: Post; required: true },
  ];
  project: [
    { name: "view"; type: Project; required: true },
    { name: "manage"; type: Project; required: true },
  ];
  billing: ["view", "refund"];
};

export const catalog = definePermissions<Definition>()({
  roles: ["guest", "member", "editor", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  managerRoles: ["admin"],
  assignable: ["post:moderate", "billing:refund"],
  labels: {
    roles: {
      guest: { label: "Guest", description: "No session: reads posts." },
      member: { label: "Member", description: "Writes and publishes their own posts." },
      editor: { label: "Editor", description: "Edits and publishes every post." },
      admin: { label: "Administrator", description: "Everything, and manages permissions." },
    },
    permissions: {
      "post:moderate": {
        label: "Moderate posts",
        description: "Publish and delete anyone's posts.",
      },
      "billing:refund": { label: "Issue refunds", description: "Refund invoices." },
    },
  },
  rules: {
    guest: () => ({
      post: {
        read: true,
        create: false,
        edit: () => false,
        publish: () => false,
        delete: () => false,
      },
      project: { view: () => false, manage: () => false },
      billing: { view: false, refund: false },
    }),
    member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => {
      const own = fieldEquals<Post, "authorId">(user!.id, { field: "authorId" });
      const moderator = hasPermission(permissions, "post:moderate");
      const refunds = hasPermission(permissions, "billing:refund");
      return {
        post: {
          read: true,
          create: true,
          edit: own,
          publish: or<Post>(own, () => moderator),
          delete: or<Post>(own, () => moderator),
        },
        project: {
          view: () => true,
          manage: fieldEquals<Project, "ownerId">(user!.id, { field: "ownerId" }),
        },
        billing: { view: refunds, refund: refunds },
      };
    },
    editor: ({ user, permissions }, { fieldEquals, hasPermission }) => ({
      post: {
        read: true,
        create: true,
        edit: () => true,
        publish: () => true,
        delete: () => hasPermission(permissions, "post:moderate"),
      },
      project: {
        view: () => true,
        manage: fieldEquals<Project, "ownerId">(user!.id, { field: "ownerId" }),
      },
      billing: {
        view: hasPermission(permissions, "billing:refund"),
        refund: hasPermission(permissions, "billing:refund"),
      },
    }),
    admin: () => ({
      post: { read: true, create: true, edit: () => true, publish: () => true, delete: () => true },
      project: { view: () => true, manage: () => true },
      billing: { view: true, refund: true },
    }),
  },
});

/** The catalog's type — `RoleOf<Catalog>`, `PermissionOf<Catalog>`, `createPermissionsReact<Catalog>()`, … */
export type Catalog = typeof catalog;
