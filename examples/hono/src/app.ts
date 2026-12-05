/**
 * The Hono app: the permissions panel at /permissions (admin UI + HTTP API +
 * OpenAPI), a route guarded by a data rule (publish a post: yours, or any with
 * `post:moderate`) and one guarded by an assignable permission (refunds).
 * `index.ts` serves it; `demo.ts` drives it in-process through `app.fetch`.
 */
import { Hono } from "hono";
import { createPermissions, type PermissionsStorage } from "@xtandard/permissions";
import { permissionsPanel, requirePermission } from "@xtandard/permissions/hono";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { catalog } from "../../shared/catalog.ts";
import { granted, renderDemoPage } from "../../shared/page.ts";
import { demoAuth, POSTS, seedDemo } from "../../shared/users.ts";

/** Build the app over `storage` (default: in memory) and seed the demo state. */
export async function createApp(options: { storage?: PermissionsStorage } = {}) {
  // One engine for the panel and your own routes: one cache, one set of hooks.
  const perms = createPermissions({ catalog, storage: options.storage ?? createMemoryStorage() });
  await seedDemo(perms);

  const app = new Hono();

  app.get("/", (c) => c.html(renderDemoPage({ framework: "Hono", panelPath: "/permissions" })));

  // Admin UI + JSON API (+ OpenAPI). `provider` is your auth: managers (the catalog's
  // `managerRoles`, here `admin`) may use it; `/api/me` answers any signed-in user.
  app.route(
    "/permissions",
    permissionsPanel({ permissions: perms, provider: demoAuth, basePath: "/permissions" }),
  );

  // A data rule: the guard hands the loaded post to the rule (members: their own posts).
  app.post(
    "/api/posts/:id/publish",
    requirePermission(perms, "post.publish", {
      provider: demoAuth,
      data: (c) => POSTS[c.req.param("id") ?? ""],
    }),
    (c) => c.json(granted(c.var.permission)),
  );

  // An assignable permission: members refund only once an admin grants `billing:refund`.
  app.post(
    "/api/refunds",
    requirePermission(perms, "billing.refund", { provider: demoAuth }),
    (c) => c.json(granted(c.var.permission)),
  );

  return { app, perms };
}
