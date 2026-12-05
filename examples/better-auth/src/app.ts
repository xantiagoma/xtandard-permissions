/**
 * A real `betterAuth()` instance (memory adapter, email + password) with
 * better-auth's **admin** plugin (its `user.role` is the role the catalog
 * sees, `user` → `member`) and the **permissions** server plugin
 * (`/api/auth/permissions/*`, `auth.api.grantPermission`, …), next to the
 * permissions panel and a guarded route that resolve the subject from the
 * better-auth session with `betterAuthProvider`. better-auth owns the roles
 * (`roleSource: "external"`): the engine reads any user's role by id through
 * `provider.lookupSubject`, and the panel shows roles read-only. `index.ts` serves it;
 * `demo.ts` signs users up and drives it in-process, through the client plugin.
 */
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin } from "better-auth/plugins";
import { createPermissions, externalRoles, type PermissionsStorage } from "@xtandard/permissions";
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
import { permissions } from "@xtandard/permissions/better-auth";
import { permissionsPanel, requirePermission } from "@xtandard/permissions/bun";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { catalog, type Post } from "../../shared/catalog.ts";
import { granted } from "../../shared/page.ts";
import { renderPage } from "./page.ts";

/** better-auth's signing secret. Any strong random string (32+ chars) in production. */
const SECRET = process.env.BETTER_AUTH_SECRET ?? "dev-better-auth-secret-change-me-32-chars";

/** better-auth's admin plugin names its default role `user`; the catalog calls it `member`. */
const mapRole = { user: "member" };

/** Build the app; `baseURL` is where better-auth is served (its origin check uses it). */
export function createApp(options: { baseURL: string; storage?: PermissionsStorage }) {
  // better-auth's admin plugin owns roles: the panel can't override them, and checks by id (the
  // panel's subject pages, `perms.check(userId, …)`) read them through the provider's lookup. The
  // engine comes first (the plugin below needs it), so the provider takes a getter for `auth`.
  const provider = betterAuthProvider(() => auth, { mapRole });
  const perms = createPermissions({
    catalog,
    storage: options.storage ?? createMemoryStorage(),
    ...externalRoles(provider),
  });

  // better-auth's own tables (users, sessions, accounts) in memory; grants live in `perms`'
  // storage, so the permissions plugin needs no schema and works with any adapter.
  const db: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const auth = betterAuth({
    baseURL: options.baseURL,
    secret: SECRET,
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true },
    plugins: [admin(), permissions({ engine: perms, mapRole })],
    telemetry: { enabled: false },
  });

  // The same provider (and session) for the panel and your own routes.
  const panel = permissionsPanel({ permissions: perms, provider, basePath: "/permissions" });

  // Your posts would come from your database; the rule reads `authorId`.
  const posts = new Map<string, Post>();
  const canPublish = requirePermission(perms, "post.publish", {
    provider,
    data: (req) => posts.get(new URL(req.url).pathname.split("/")[3] ?? ""),
  });

  async function fetch(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith("/api/auth/")) return auth.handler(req);
    if (pathname === "/permissions" || pathname.startsWith("/permissions/"))
      return panel.fetch(req);
    if (/^\/api\/posts\/[^/]+\/publish$/.test(pathname) && req.method === "POST") {
      return canPublish(async (_req, decision) => Response.json(granted(decision)))(req);
    }
    if (pathname === "/") {
      return new Response(renderPage(), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return new Response("Not Found", { status: 404 });
  }

  /**
   * Make `userId` a better-auth admin. Bootstrap only: in production use the admin
   * plugin's `adminUserIds` option, or `auth.api.setRole` as an existing admin.
   */
  async function promoteToAdmin(userId: string): Promise<void> {
    const ctx = await auth.$context;
    await ctx.internalAdapter.updateUser(userId, { role: "admin" });
  }

  return { auth, perms, fetch, posts, promoteToAdmin };
}

/** The better-auth instance's type (for the client plugin's inference). */
export type App = ReturnType<typeof createApp>;
