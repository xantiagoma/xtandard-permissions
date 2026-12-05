/**
 * `bun run demo` — the admin panel over the seeded in-memory demo (the same
 * server the e2e suite runs). Builds the library, the SPA and the embed first.
 *
 *   bun run demo            # http://localhost:3412
 *   PORT=4000 bun run demo
 */

import { $ } from "bun";

const port = process.env.PORT ?? "3412";
if (!process.argv.includes("--no-build")) await $`bun run build`;
console.log(`\n  Permissions demo → http://localhost:${port}\n`);
await $`bun e2e/server.ts`.env({ ...process.env, PORT: port });
