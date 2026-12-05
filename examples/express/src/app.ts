/**
 * The Express app: the permissions panel at /permissions (mounted **before**
 * `express.json()` — it reads the raw request body itself), a route guarded by
 * a data rule (publish a post: yours, or any with `post:moderate`) and one
 * guarded by an assignable permission (refunds). `index.ts` listens; `demo.ts`
 * listens on a free port and drives it over HTTP.
 */
import express from "express";
import { createPermissions, type PermissionsStorage } from "@xtandard/permissions";
import {
  permissionsPanel,
  requirePermission,
  type PermissionRequest,
} from "@xtandard/permissions/express";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { catalog } from "../../shared/catalog.ts";
import { granted, renderDemoPage } from "../../shared/page.ts";
import { demoAuth, POSTS, seedDemo } from "../../shared/users.ts";

/** Build the app over `storage` (default: in memory) and seed the demo state. */
export async function createApp(options: { storage?: PermissionsStorage } = {}) {
  // One engine for the panel and your own routes: one cache, one set of hooks.
  const perms = createPermissions({ catalog, storage: options.storage ?? createMemoryStorage() });
  await seedDemo(perms);

  const app = express();

  // 1. The panel first: admin UI + JSON API (+ OpenAPI); `provider` is your auth.
  app.use(
    "/permissions",
    permissionsPanel({ permissions: perms, provider: demoAuth, basePath: "/permissions" }),
  );
  // 2. Then your body parser and routes.
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.type("html").send(renderDemoPage({ framework: "Express", panelPath: "/permissions" }));
  });

  // A data rule: the guard hands the loaded post to the rule (members: their own posts).
  app.post(
    "/api/posts/:id/publish",
    requirePermission(perms, "post.publish", {
      provider: demoAuth,
      data: (req) => POSTS[String(req.params.id)],
    }),
    (req, res) => {
      res.json(granted((req as PermissionRequest).permission!));
    },
  );

  // An assignable permission: members refund only once an admin grants `billing:refund`.
  app.post(
    "/api/refunds",
    requirePermission(perms, "billing.refund", { provider: demoAuth }),
    (_req, res) => {
      res.json(granted(res.locals.permission));
    },
  );

  return { app, perms };
}
