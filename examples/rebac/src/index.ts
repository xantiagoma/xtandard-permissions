/**
 * ReBAC × @xtandard/permissions — serve the app (see app.ts).
 *
 *   bun run start        # honors PORT; defaults to 3000
 *
 * Sign in with the `x-user-id` header (or the `demo_user` cookie): usr_ada … usr_emil. The panel is
 * at /permissions (Ada is the admin): Relationships view, and the ReBAC mode of the playground.
 */
import { createApp } from "./app.ts";

const { app } = await createApp();

const port = Number(process.env.PORT) || 3000;
console.log(`ReBAC example on http://localhost:${port} (API at /api/docs, panel at /permissions)`);
export default { port, fetch: app.fetch };
