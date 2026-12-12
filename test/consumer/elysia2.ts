/**
 * A consumer of the BUILT package (`bun run test:consumer`, after `bun run build`): a catalog and an
 * engine created from the root entries, passed into the `/elysia2` API. Fails with "Two different
 * types with this name exist" when `dist/types-elysia2` ships its own copy of the engine types.
 * `@xtandard/permissions` resolves to this repo's `exports` (self-reference), `elysia` to Elysia 2.
 */

import { Elysia } from "elysia";
import { createPermissions, type AnyPermissions } from "@xtandard/permissions";
import { definePermissions } from "@xtandard/permissions/catalog";
import {
  permissionsElysia,
  permissionsPanel,
  requirePermission,
  type PermissionsElysiaOptions,
} from "@xtandard/permissions/elysia2";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";

const catalog = definePermissions<{ post: ["read", "publish"] }>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["post:publish"],
  rules: {
    guest: () => ({ post: { read: true, publish: false } }),
    member: () => ({ post: { read: true, publish: false } }),
    admin: () => ({ post: { read: true, publish: true } }),
  },
});
const perms = createPermissions({ catalog, storage: createMemoryStorage() });

export const app = new Elysia()
  .mount("/panel", permissionsPanel({ permissions: perms, basePath: "/panel" }))
  .use(permissionsElysia({ permissions: perms, prefix: "/permissions" }))
  .get(
    "/publish",
    {
      beforeHandle: requirePermission(perms, "post.publish", {
        subject: ({ request }) => request.headers.get("x-user"),
      }),
    },
    () => "ok",
  );

// The options are really typed (an unresolved declaration would make them `any`).
type IsAny<T> = 0 extends 1 & T ? true : false;
export const notAny: IsAny<PermissionsElysiaOptions> = false;
export const engine: AnyPermissions = perms;
// @ts-expect-error: `permissions` must be an engine.
permissionsPanel({ permissions: 42 });
// @ts-expect-error: a typo in the path is a type error (the engine's catalog types survive).
requirePermission(perms, "post.publsh", { subject: () => null });
