/**
 * better-auth × @xtandard/permissions — serve the app (see app.ts).
 *
 *   bun run start        # honors PORT; defaults to 3000
 *
 * - GET  /                       → sign in / sign up, see your permissions
 * - *    /api/auth/*             → better-auth (incl. /api/auth/permissions/{me,check,grant,…})
 * - POST /api/posts/:id/publish  → `post.publish` for the session's user
 * - GET  /permissions            → admin UI (sign in as ada@example.com first)
 *
 * Everything is in memory: restart to reset.
 */
import { createApp } from "./app.ts";
import { PASSWORD, seed } from "./seed.ts";

const port = Number(process.env.PORT) || 3000;
const baseURL = `http://localhost:${port}`;
const app = createApp({ baseURL });
await seed(app, baseURL);

Bun.serve({ port, fetch: app.fetch });
console.log(
  `better-auth example on ${baseURL} — ada@example.com / chen@example.com, password ${PASSWORD}`,
);
