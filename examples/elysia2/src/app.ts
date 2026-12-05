/**
 * The Elysia 2 app: the **typed** panel plugin at /permissions (every
 * route declared, so Eden treaty infers the whole HTTP API), and
 * `beforeHandle` guards on a route decided by a data rule (publish a post:
 * yours, or any with `post:moderate`) and one by an assignable permission
 * (refunds). `index.ts` listens; `demo.ts` drives it with `app.handle` and an
 * Eden client.
 */
import { Elysia } from "elysia";
import {
  createPermissions,
  type CheckResult,
  type PermissionsStorage,
} from "@xtandard/permissions";
import { permissionsElysia, requirePermission } from "@xtandard/permissions/elysia2";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { catalog } from "../../shared/catalog.ts";
import { granted, renderDemoPage } from "../../shared/page.ts";
import { demoAuth, POSTS, seedDemo } from "../../shared/users.ts";

/** The decision the guard attached to the context. */
const decisionOf = (ctx: unknown) => (ctx as { permission: CheckResult }).permission;

/** Build the app over `storage` (default: in memory) and seed the demo state. */
export async function createApp(options: { storage?: PermissionsStorage } = {}) {
  // One engine for the panel and your own routes: one cache, one set of hooks.
  const perms = createPermissions({ catalog, storage: options.storage ?? createMemoryStorage() });
  await seedDemo(perms);

  const app = new Elysia()
    .get(
      "/",
      () =>
        new Response(renderDemoPage({ framework: "Elysia 2", panelPath: "/permissions" }), {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    )
    // Typed plugin: admin UI + JSON API under /permissions; `provider` is your auth.
    .use(permissionsElysia({ prefix: "/permissions", permissions: perms, provider: demoAuth }))
    // A data rule: the guard hands the loaded post to the rule (members: their own posts).
    // (Elysia 2 takes the hook before the handler.)
    .post(
      "/api/posts/:id/publish",
      {
        beforeHandle: requirePermission(perms, "post.publish", {
          provider: demoAuth,
          data: (ctx) => POSTS[(ctx.params as { id: string }).id],
        }),
      },
      (ctx) => granted(decisionOf(ctx)),
    )
    // An assignable permission: members refund only once an admin grants `billing:refund`.
    .post(
      "/api/refunds",
      { beforeHandle: requirePermission(perms, "billing.refund", { provider: demoAuth }) },
      (ctx) => granted(decisionOf(ctx)),
    );

  return { app, perms };
}

/** The app's type, for an Eden treaty client: `treaty<App>("localhost:3000")`. */
export type App = Awaited<ReturnType<typeof createApp>>["app"];
