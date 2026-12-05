/**
 * Bun.serve × @xtandard/permissions — serve the routes (see app.ts).
 *
 *   bun run start        # honors PORT; defaults to 3000
 *
 * - GET  /                         → demo page: pick a user, call the guarded routes
 * - POST /api/posts/:id/publish    → `post.publish` (your own posts; any with post:moderate)
 * - POST /api/refunds              → `billing.refund` (granted per user in the panel)
 * - GET  /permissions              → admin UI (sign in as usr_ada) · /permissions/api/* JSON API
 *
 * State lives in ./.permissions (file storage) so grants survive restarts.
 */
import { createFileStorage } from "@xtandard/permissions/storage/file";
import { createApp } from "./app.ts";

const { routes } = await createApp({ storage: createFileStorage({ dir: "./.permissions" }) });

const server = Bun.serve({
  port: Number(process.env.PORT) || 3000,
  routes,
  fetch: () => new Response("Not Found", { status: 404 }),
});
console.log(`Bun.serve listening on ${server.url} (app at /, panel at /permissions)`);
