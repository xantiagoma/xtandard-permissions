/**
 * Run a bundled example — its server on a free port, or its non-interactive demo.
 *
 *   bun run examples:hono              # the server, on a free PORT (or: elysia | express | …)
 *   bun run examples:hono --demo       # the end-to-end demo script; exits 0 on success
 *   bun run examples:demos             # every demo, one after another
 *
 * In this repo the examples run **from source**: examples/tsconfig.json maps every
 * `@xtandard/permissions/*` import to src/ (Bun honors tsconfig `paths` at runtime)
 * and framework packages resolve from the root node_modules — no build, no install.
 * Only examples that need packages the root doesn't have (`next`) are installed, on
 * first use. Server examples get a free PORT; the admin UI they serve comes from
 * dist/ui (build it once with `bun run build` to see the panel). The runner is
 * `@xtandard/kit/build`'s `createExampleRunner`; this file is the table.
 *
 * @module
 */

import { createExampleRunner, type ExampleConfig } from "@xtandard/kit/build";

export type { ExampleConfig };

// Elysia 2: `elysia` must resolve to the root `elysia-v2` alias for the example AND
// the adapter source, so the run swaps in the example's tsconfig for the whole program.
const ELYSIA2 = ["bun", "--tsconfig-override=tsconfig.json"];

/** A server example on Bun: `src/index.ts` serves, `src/demo.ts` is the demo. */
const server = (dir: string, extra: Partial<ExampleConfig> = {}): ExampleConfig => ({
  dir: `examples/${dir}`,
  kind: "server",
  run: ["bun", "src/index.ts"],
  demo: ["bun", "src/demo.ts"],
  preferredPort: 3000,
  panelPath: "/permissions",
  ...extra,
});

/** A script example: the interactive run is the demo. */
const script = (dir: string, note: string): ExampleConfig => ({
  dir: `examples/${dir}`,
  kind: "script",
  run: ["bun", "src/demo.ts"],
  demo: ["bun", "src/demo.ts"],
  note,
});

export const EXAMPLES: Record<string, ExampleConfig> = {
  hono: server("hono"),
  elysia: server("elysia", { note: "typed panel plugin + Eden treaty client" }),
  elysia2: server("elysia2", {
    run: [...ELYSIA2, "src/index.ts"],
    demo: [...ELYSIA2, "src/demo.ts"],
    note: "Elysia 2 (RC): typed plugin + Eden treaty client",
  }),
  express: server("express"),
  bun: server("bun"),
  next: server("next", {
    run: ["bun", "run", "dev"],
    install: "run",
    note: "Next.js App Router (next dev, installed on first run) — --demo calls the route handlers under Bun",
  }),
  "better-auth": server("better-auth", {
    note: "a real betterAuth() (memory adapter): admin plugin + the permissions server and client plugins",
  }),
  "react-app": {
    dir: "examples/react-app",
    kind: "server",
    run: ["bun", "src/start.ts"],
    demo: ["bun", "src/demo.ts"],
    preferredPort: 5190,
    note: "a Vite React app (PermissionsProvider, useCan, <Can>) + the embedded <PermissionsDashboard> — starts its API server too",
  },
  jwt: server("jwt", {
    note: "jwtProvider + toKitAuth: Bearer tokens protect the panel and a route",
  }),
  rebac: server("rebac", {
    note: "relationships (ReBAC): nested teams and folders, requireRelation, listObjects, a rule over preloaded tuples",
  }),
  "storage-drivers": script(
    "storage-drivers",
    "one grant scenario over memory / file / sqlite / libsql / postgres (PGlite) / unstorage",
  ),
  ecosystem: script(
    "ecosystem",
    "entitlements × permissions via the rules' ctx, and grants → audit events / webhooks (in-memory fakes)",
  ),
};

const runner = createExampleRunner(EXAMPLES);

/** Run one example (`demo` = the non-interactive demo). Resolves with the exit code. */
export const runExample = runner.runExample;

if (import.meta.main) process.exit(await runner.main(process.argv.slice(2)));
