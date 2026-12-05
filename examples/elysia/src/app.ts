/**
 * The Elysia (1.x) app: the **typed** panel plugin at /permissions (every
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
import { permissionsElysia, requirePermission } from "@xtandard/permissions/elysia";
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
        new Response(renderDemoPage({ framework: "Elysia", panelPath: "/permissions" }), {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    )
    // Typed plugin: admin UI + JSON API under /permissions; `provider` is your auth.
    .use(permissionsElysia({ prefix: "/permissions", permissions: perms, provider: demoAuth }))
    // A data rule: the guard hands the loaded post to the rule (members: their own posts).
    .post("/api/posts/:id/publish", (ctx) => granted(decisionOf(ctx)), {
      beforeHandle: requirePermission(perms, "post.publish", {
        provider: demoAuth,
        data: (ctx) => POSTS[(ctx.params as { id: string }).id],
      }),
    })
    // An assignable permission: members refund only once an admin grants `billing:refund`.
    .post("/api/refunds", (ctx) => granted(decisionOf(ctx)), {
      beforeHandle: requirePermission(perms, "billing.refund", { provider: demoAuth }),
    });

  return { app, perms };
}

/** The app's type, for an Eden treaty client: `treaty<App>("localhost:3000")`. */
export type App = Awaited<ReturnType<typeof createApp>>["app"];
