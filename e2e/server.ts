/**
 * The Playwright e2e server (also behind `bun run demo` and the screenshots):
 * the real panel (`createFetchHandler`) over the seeded in-memory demo engine
 * (scripts/seed-demo.ts). Run under Bun:
 *
 *   bun e2e/server.ts            # PORT=3412 by default
 *
 * Panels (one engine):
 *   /            the admin panel, signed in as usr_ada (an `x-e2e-subject` header picks another caller)
 *   /readonly/   the same panel with `readonly: true` (writes hidden, 423 on write)
 *   /viewer/     a principal allowed the read actions only
 *   /external/   `roleSource: "external"`: roles come from a stand-in auth provider directory
 *                (`lookupSubject`), stored roles are ignored and role changes are hidden (409)
 *
 * Test-only routes (outside the panels):
 *   GET /healthcheck              → 200 (readiness probe; the main panel's own)
 *   GET /e2e/embed?view=&theme=&host=&as=
 *                                 → a host page mounting the built React embed (view=dashboard)
 *                                   or the hooks over GET /api/me (view=gates, as=<subject>)
 */

import type { AuthProvider } from "@xtandard/kit/auth";
import type { AuthorizationProvider } from "@xtandard/kit/authorization";
import { createPermissions } from "../src/engine.ts";
import { createFetchHandler } from "../src/server/create-fetch-handler.ts";
import { createDemoEngine, DEMO_SUBJECTS } from "../scripts/seed-demo.ts";

const PORT = Number(process.env.PORT ?? 3412);
const ROOT = new URL("..", import.meta.url);
const uiDir = new URL("dist/ui", ROOT).pathname;

const { perms } = await createDemoEngine();

/** The caller: `x-e2e-subject` (the hooks host page), else the demo admin. */
const auth: AuthProvider = {
  async authenticate(request) {
    const id = request.headers.get("x-e2e-subject") || "usr_ada";
    const known = DEMO_SUBJECTS.find((s) => s.id === id);
    return { id, ...(known ? { name: known.name, email: known.email } : {}) };
  },
};
const readsOnly: AuthorizationProvider = {
  authorize: async ({ action }) => !action.endsWith(":write"),
};

const title = process.env.TITLE ?? "Acme Permissions";
const main = createFetchHandler({ permissions: perms, auth, title, uiDir });
const readonlyPanel = createFetchHandler({
  permissions: perms,
  auth,
  title,
  uiDir,
  basePath: "/readonly",
  readonly: true,
});
const viewer = createFetchHandler({
  permissions: perms,
  auth,
  authorization: readsOnly,
  title,
  uiDir,
  basePath: "/viewer",
});

// The same storage, with the auth provider owning roles: a directory stands in for its users.
const PROVIDER_ROLES: Record<string, string> = { usr_ada: "admin", usr_bruno: "editor" };
const external = createFetchHandler({
  permissions: createPermissions({
    catalog: perms.catalog,
    storage: perms.storage,
    roleSource: "external",
    lookupSubject: (id) => {
      const known = DEMO_SUBJECTS.find((s) => s.id === id);
      return known ? { id, role: PROVIDER_ROLES[id] ?? null, name: known.name } : null;
    },
  }),
  auth,
  title,
  uiDir,
  basePath: "/external",
});

const html = (body: string, status = 200): Response =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });

// React host page. Host styles mimic a themed app (its own text/background per
// theme) so a panel that leaks or inherits the host's colors shows up.
const EMBED_HOST_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>embed host</title>
    <link rel="stylesheet" href="/e2e/react.css" />
    <style>
      body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; background: #ffffff; color: #111111; }
      html.dark body, html[data-theme="dark"] body { background: #0b0c0e; color: #f4f4f5; }
      .host-bar { display: flex; align-items: center; gap: 12px; padding: 14px 24px; border-bottom: 1px solid rgb(127 127 127 / 0.2); font-weight: 600; }
      .gates { max-width: 880px; margin: 0 auto; padding: 32px 24px; display: grid; gap: 20px; }
      .gates h2 { margin: 0 0 4px; font-size: 18px; }
      .gates .muted { opacity: 0.65; font-size: 14px; margin: 0; }
      .gates .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
      .gates .card { border: 1px solid rgb(127 127 127 / 0.25); border-radius: 12px; padding: 16px; display: grid; gap: 10px; }
      .gates button { padding: 8px 14px; border-radius: 8px; border: 0; background: #111; color: #fff; font: inherit; }
      .gates button:disabled { opacity: 0.4; }
      .gates .locked { font-size: 14px; opacity: 0.7; }
    </style>
  </head>
  <body>
    <div class="host-bar">Your app</div>
    <div id="host-root"></div>
    <script type="module" src="/e2e/embed.js"></script>
  </body>
</html>`;

let embedBundle: Promise<string> | undefined;
const buildEmbedHost = async (): Promise<string> => {
  const result = await Bun.build({
    entrypoints: [new URL("./embed-host.tsx", import.meta.url).pathname],
    target: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!result.success) throw new AggregateError(result.logs, "embed host bundle failed");
  return result.outputs[0]!.text();
};

const distFile = (name: string, type: string) =>
  new Response(Bun.file(new URL(`dist/${name}`, ROOT)), { headers: { "content-type": type } });

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

Bun.serve({
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);
    switch (url.pathname) {
      case "/e2e/embed": {
        const host = url.searchParams.get("host");
        const markup =
          host === "attr"
            ? EMBED_HOST_HTML.replace('<html lang="en">', '<html lang="en" data-theme="dark">')
            : host === "class"
              ? EMBED_HOST_HTML.replace('<html lang="en">', '<html lang="en" class="dark">')
              : EMBED_HOST_HTML;
        return html(markup);
      }
      case "/e2e/embed.js":
        embedBundle ??= buildEmbedHost();
        return new Response(await embedBundle, {
          headers: { "content-type": "text/javascript; charset=utf-8" },
        });
      case "/e2e/react.css":
        return distFile("react.css", "text/css; charset=utf-8");
    }
    if (under(url.pathname, "/readonly")) return readonlyPanel.fetch(request);
    if (under(url.pathname, "/viewer")) return viewer.fetch(request);
    if (under(url.pathname, "/external")) return external.fetch(request);
    return main.fetch(request);
  },
});

console.log(`e2e server listening on http://localhost:${PORT}`);
