/**
 * JWT × @xtandard/permissions — serve the app (see app.ts).
 *
 *   bun run start        # honors PORT; defaults to 3000
 *
 * - GET  /dev/token?user=usr_ada   → a 15-minute token (also set as the `token` cookie)
 * - GET  /permissions              → admin UI (open /dev/token?user=usr_ada first)
 * - POST /api/posts/:id/publish    → `post.publish` · POST /api/refunds → `billing.refund`
 *
 *   curl -H "authorization: Bearer $(curl -s localhost:3000/dev/token?user=usr_ada | jq -r .token)" \
 *     localhost:3000/permissions/api/subjects
 *
 * State lives in ./.permissions (file storage) so grants survive restarts.
 */
import { createFileStorage } from "@xtandard/permissions/storage/file";
import { createApp } from "./app.ts";

const { fetch } = await createApp({ storage: createFileStorage({ dir: "./.permissions" }) });

const server = Bun.serve({ port: Number(process.env.PORT) || 3000, fetch });
console.log(`JWT example on ${server.url} — get a token: ${server.url}dev/token?user=usr_ada`);
