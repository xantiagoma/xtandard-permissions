/**
 * The demo catalog behind `bun run demo`, the e2e server and the screenshots: a
 * small publishing app with four roles and four assignable permissions. Imports
 * only the catalog module, so the browser host page (e2e/embed-host.tsx) can
 * bundle it too.
 *
 * @module
 */

import { definePermissions } from "../src/catalog.ts";

export interface Post {
  id: string;
  authorId: string;
  status?: "draft" | "published";
}

export interface Comment {
  id: string;
  authorId: string;
}

export type DemoDefinition = {
  post: [
    "read",
    "create",
    { name: "edit"; type: Post; required: true },
    { name: "publish"; type: Post; required: true },
    { name: "delete"; type: Post; required: true },
  ];
  comment: ["create", { name: "delete"; type: Comment; required: true }];
  billing: ["view", "refund"];
  reports: ["export"];
};

export const demoCatalog = definePermissions<DemoDefinition>()({
  roles: ["guest", "member", "editor", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  managerRoles: ["admin"],
  assignable: ["post:moderate", "billing:refund", "reports:export", "beta:access"],
  labels: {
    roles: {
      guest: { label: "Guest", description: "No session: reads published posts." },
      member: { label: "Member", description: "Writes and publishes their own posts." },
      editor: { label: "Editor", description: "Edits and publishes every post." },
      admin: { label: "Administrator", description: "Everything, including billing." },
    },
    permissions: {
      "post:moderate": {
        label: "Moderate posts",
        description: "Publish and delete anyone's posts and comments.",
      },
      "billing:refund": {
        label: "Issue refunds",
        description: "Refund invoices from the billing page.",
      },
      "reports:export": {
        label: "Export reports",
        description: "Download CSV exports of the analytics.",
      },
      "beta:access": {
        label: "Beta features",
        description: "Early access to features behind the beta flag.",
      },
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
      comment: { create: false, delete: () => false },
      billing: { view: false, refund: false },
      reports: { export: false },
    }),
    member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => {
      const moderator = hasPermission(permissions, "post:moderate");
      return {
        post: {
          read: true,
          create: true,
          edit: fieldEquals<Post, "authorId">(user!.id, { field: "authorId" }),
          publish: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () => moderator),
          delete: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () => moderator),
        },
        comment: {
          create: true,
          delete: or<Comment>(fieldEquals(user!.id, { field: "authorId" }), () => moderator),
        },
        billing: {
          view: hasPermission(permissions, "billing:refund"),
          refund: hasPermission(permissions, "billing:refund"),
        },
        reports: { export: hasPermission(permissions, "reports:export") },
      };
    },
    editor: ({ permissions }, { hasPermission }) => ({
      post: {
        read: true,
        create: true,
        edit: () => true,
        publish: () => true,
        delete: () => hasPermission(permissions, "post:moderate"),
      },
      comment: { create: true, delete: () => true },
      billing: { view: false, refund: hasPermission(permissions, "billing:refund") },
      reports: { export: true },
    }),
    admin: () => ({
      post: { read: true, create: true, edit: () => true, publish: () => true, delete: () => true },
      comment: { create: true, delete: () => true },
      billing: { view: true, refund: true },
      reports: { export: true },
    }),
  },
});
