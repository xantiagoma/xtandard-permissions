/**
 * The Bun app: `Bun.serve` routes with the permissions panel at
 * /permissions/*, and guarded handlers (`requirePermission(...)(handler)` —
 * the handler receives the allowing decision): one decided by a data rule
 * (publish a post: yours, or any with `post:moderate`), one by an assignable
 * permission (refunds). `routes` feeds `Bun.serve` in `index.ts`; `fetch` (the
 * same routes behind one function) lets `demo.ts` drive it in-process.
 */
import { createPermissions, type PermissionsStorage } from "@xtandard/permissions";
import { permissionsPanel, requirePermission } from "@xtandard/permissions/bun";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { catalog } from "../../shared/catalog.ts";
import { granted, renderDemoPage } from "../../shared/page.ts";
import { demoAuth, postFromUrl, seedDemo } from "../../shared/users.ts";

/** Build the routes over `storage` (default: in memory) and seed the demo state. */
export async function createApp(options: { storage?: PermissionsStorage } = {}) {
  // One engine for the panel and your own routes: one cache, one set of hooks.
  const perms = createPermissions({ catalog, storage: options.storage ?? createMemoryStorage() });
  await seedDemo(perms);

  // Admin UI + JSON API (+ OpenAPI); `provider` is your auth.
  const panel = permissionsPanel({
    permissions: perms,
    provider: demoAuth,
    basePath: "/permissions",
  });

  // A data rule: the guard hands the post named in the URL to the rule.
  const canPublish = requirePermission(perms, "post.publish", {
    provider: demoAuth,
    data: (req) => postFromUrl(req.url),
  });
  // An assignable permission: members refund only once an admin grants `billing:refund`.
  const canRefund = requirePermission(perms, "billing.refund", { provider: demoAuth });

  const routes = {
    "/": () =>
      new Response(renderDemoPage({ framework: "Bun.serve", panelPath: "/permissions" }), {
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    "/permissions": panel.fetch,
    "/permissions/*": panel.fetch,
    "/api/posts/:id/publish": {
      POST: canPublish(async (_req, decision) => Response.json(granted(decision))),
    },
    "/api/refunds": {
      POST: canRefund(async (_req, decision) => Response.json(granted(decision))),
    },
  };

  /** The same routes as one fetch function (for in-process calls). */
  async function fetch(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === "/permissions" || pathname.startsWith("/permissions/"))
      return panel.fetch(req);
    if (pathname === "/") return routes["/"]();
    const route = /^\/api\/posts\/[^/]+\/publish$/.test(pathname)
      ? routes["/api/posts/:id/publish"]
      : pathname === "/api/refunds"
        ? routes["/api/refunds"]
        : undefined;
    if (!route) return new Response("Not Found", { status: 404 });
    if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    return route.POST(req);
  }

  return { routes, fetch, perms };
}
