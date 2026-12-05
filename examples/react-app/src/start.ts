/**
 * One command for the whole example: the API (api.ts) on a free port, then the
 * Vite dev server for the React pages, proxying /permissions and /api to it
 * (vite.config.ts reads API_URL).
 *
 *   bun run start        # → http://localhost:5190 (Vite honors PORT)
 *   # or from the repo root: bun run examples:react-app
 *
 * Ctrl-C stops both.
 */
import { createFileStorage } from "@xtandard/permissions/storage/file";
import { createApi } from "./api.ts";

const VITE_PORT = process.env.PORT ?? "5190";

const { routes } = await createApi({ storage: createFileStorage({ dir: "./.permissions" }) });
const api = Bun.serve({
  port: 0, // any free port
  routes,
  fetch: () => new Response("Not Found", { status: 404 }),
});
const API_URL = api.url.origin;

console.log(
  `\n▶ React app → http://localhost:${VITE_PORT}  (API + panel on ${API_URL}/permissions)\n`,
);
const vite = Bun.spawn(["bunx", "vite", "--port", VITE_PORT, "--strictPort"], {
  env: { ...process.env, API_URL },
  stdout: "inherit",
  stderr: "inherit",
});
const shutdown = () => {
  vite.kill();
  void api.stop(true);
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
await vite.exited;
shutdown();
