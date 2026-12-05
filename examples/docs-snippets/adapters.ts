// HTTP_API "Framework adapters": mount the panel, guard routes.
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
import * as bun from "@xtandard/permissions/bun";
import * as elysia from "@xtandard/permissions/elysia";
import * as express from "@xtandard/permissions/express";
import * as hono from "@xtandard/permissions/hono";
import * as next from "@xtandard/permissions/next";
import { Elysia } from "elysia";
import Express from "express";
import { Hono } from "hono";
import { auth } from "./better-auth.ts";
import type { Post } from "./permissions.ts";
import { perms } from "./quickstart.ts";

const provider = betterAuthProvider(auth, { mapRole: { user: "member" } });
declare function loadPost(id: string): Promise<Post>;

// Hono
const honoApp = new Hono();
honoApp.route(
  "/permissions",
  hono.permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }),
);
honoApp.post("/refunds", hono.requirePermission(perms, "billing.refund", { provider }), (c) =>
  c.json({ ok: true, reason: c.var.permission.reason }),
);

// Express (mount the panel before body parsers)
const expressApp = Express();
expressApp.use(
  "/permissions",
  express.permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }),
);
expressApp.post(
  "/refunds",
  express.requirePermission(perms, "billing.refund", { provider }),
  (_req, res) => {
    res.json({ ok: true });
  },
);

// Elysia 1.x (Elysia 2.x: @xtandard/permissions/elysia2)
new Elysia()
  .mount(
    "/permissions",
    elysia.permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }),
  )
  .post("/refunds", () => ({ ok: true }), {
    beforeHandle: elysia.requirePermission(perms, "billing.refund", { provider }),
  });

// Bun
const panel = bun.permissionsPanel({ permissions: perms, provider, basePath: "/permissions" });
const canPublish = bun.requirePermission(perms, "post.publish", {
  provider,
  data: async (request) => loadPost(new URL(request.url).searchParams.get("id")!),
});
Bun.serve({
  routes: {
    "/permissions/*": panel.fetch,
    "/api/publish": canPublish(async (_request, decision) =>
      Response.json({ reason: decision.reason }),
    ),
  },
});

// Next.js (App Router)
export const nextPanel = next.permissionsPanel({
  permissions: perms,
  provider,
  basePath: "/permissions",
});
// app/permissions/[[...path]]/route.ts
export const { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } = next.toNextHandler(nextPanel);
// app/api/refund/route.ts
export const refund = next.withPermission(async () => Response.json({ ok: true }), {
  engine: perms,
  path: "billing.refund",
  provider,
});
// a server component: `headers` is `await headers()` from next/headers
declare const headers: Headers;
const server = next.permissionsFromHeaders(perms, provider, headers);
const snapshot = await server.snapshot(); // hydrate <PermissionsProvider snapshot={snapshot}>
await server.can("post.read");
void snapshot;
