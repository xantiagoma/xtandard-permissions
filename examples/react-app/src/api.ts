/**
 * The example's server: the permissions panel at /permissions/* (admin UI and
 * JSON API, incl. `GET /permissions/api/me` — the snapshot
 * `<PermissionsProvider baseUrl="/permissions">` loads) over the shared catalog
 * and demo users, plus the two routes the React app calls:
 *
 * - `POST /api/posts/:id/publish` → `post.publish` (own posts; any with post:moderate);
 * - `POST /api/refunds`           → `billing.refund` (granted per user in the panel).
 *
 * The signed-in user is the `demo_user` cookie (the host bar sets it) — a
 * stand-in for your session. `routes` feeds `Bun.serve` (server.ts); `fetch`
 * (the same routes behind one function) lets demo.ts drive it in-process.
 */
import { createPermissions, type PermissionsStorage } from "@xtandard/permissions";
import { permissionsPanel, requirePermission } from "@xtandard/permissions/bun";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { catalog } from "../../shared/catalog.ts";
import { granted } from "../../shared/page.ts";
import { demoAuth, postFromUrl, seedDemo } from "../../shared/users.ts";

/** Build the routes over `storage` (default: in memory) and seed the demo state. */
export async function createApi(options: { storage?: PermissionsStorage } = {}) {
  const perms = createPermissions({ catalog, storage: options.storage ?? createMemoryStorage() });
  await seedDemo(perms);

  const panel = permissionsPanel({
    permissions: perms,
    provider: demoAuth,
    basePath: "/permissions",
  });

  // The server is the enforcement; the React gates only decide what to show.
  const canPublish = requirePermission(perms, "post.publish", {
    provider: demoAuth,
    data: (req) => postFromUrl(req.url),
  });
  const canRefund = requirePermission(perms, "billing.refund", { provider: demoAuth });
  const publish = canPublish(async (_req, decision) => Response.json(granted(decision)));
  const refund = canRefund(async (_req, decision) => Response.json(granted(decision)));

  const routes = {
    "/permissions": panel.fetch,
    "/permissions/*": panel.fetch,
    "/api/posts/:id/publish": { POST: publish },
    "/api/refunds": { POST: refund },
  };

  /** The same routes as one fetch function (for in-process calls). */
  async function fetch(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === "/permissions" || pathname.startsWith("/permissions/"))
      return panel.fetch(req);
    if (req.method === "POST" && /^\/api\/posts\/[^/]+\/publish$/.test(pathname))
      return publish(req);
    if (req.method === "POST" && pathname === "/api/refunds") return refund(req);
    return new Response("Not Found", { status: 404 });
  }

  return { routes, fetch, perms };
}
