/**
 * One panel (and so one engine) per process. Next.js re-evaluates modules on
 * every hot reload in dev, so the instance is kept on `globalThis` — never
 * build the engine per request.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createPermissions } from "@xtandard/permissions";
import { permissionsPanel } from "@xtandard/permissions/next";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { catalog } from "../../shared/catalog.ts";
import { demoAuth, seedDemo } from "../../shared/users.ts";

// Bundlers rewrite `import.meta.url`, so tell the panel where the built admin UI is:
// the repo's dist/ui in this checkout, the installed package's once copied out.
const uiDir = [
  join(process.cwd(), "../../dist/ui"),
  join(process.cwd(), "node_modules/@xtandard/permissions/dist/ui"),
].find((dir) => existsSync(dir));

function createInstance() {
  // Memory storage keeps the example self-contained; use postgres / redis / … in production.
  const engine = createPermissions({ catalog, storage: createMemoryStorage() });
  const panel = permissionsPanel({
    permissions: engine,
    provider: demoAuth, // your auth: managers (admin) may use the panel
    basePath: "/permissions", // = the catch-all route's mount: app/permissions/[[...path]]
    ...(uiDir ? { uiDir } : {}),
  });
  return { panel, engine, ready: seedDemo(engine) };
}

const g = globalThis as { __acmePermissions?: ReturnType<typeof createInstance> };
const instance = (g.__acmePermissions ??= createInstance());

/** The panel: admin UI and HTTP API. */
export const panel = instance.panel;
/** The engine — `check` / `can` / `snapshot` from your routes and server components. */
export const perms = instance.engine;
/** Resolves once the demo state is seeded. */
export const ready = instance.ready;
/** Your auth provider (the examples read a header / cookie; see ../../shared/users.ts). */
export const provider = demoAuth;
