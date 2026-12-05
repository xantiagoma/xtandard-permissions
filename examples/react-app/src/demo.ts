/**
 * Non-interactive demo: the server in-process, the React workspace rendered
 * with react-dom/server from the snapshot the provider would load, and both
 * pages built with Vite. Exits 0 when every step holds.
 *
 *   bun run demo     # or, from the repo root: bun run examples:react-app --demo
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import type { PermissionOf, RoleOf } from "@xtandard/permissions/catalog";
import type { PermissionsSnapshot } from "@xtandard/permissions/react";
import { catalog, type Catalog } from "../../shared/catalog.ts";
import { call, equal, info, ok, runDemo, step } from "../../shared/demo-kit.ts";
import { as } from "../../shared/users.ts";
import { createApi } from "./api.ts";
import { Workspace } from "./app.tsx";
import { PermissionsProvider } from "./permissions.ts";

/** A snapshot of a user of the shared catalog. */
type Snapshot = PermissionsSnapshot<RoleOf<Catalog>, PermissionOf<Catalog>>;

runDemo("React app × @xtandard/permissions", async () => {
  const { fetch, perms } = await createApi();

  /** What `<PermissionsProvider baseUrl="/permissions">` loads: GET /permissions/api/me. */
  const load = async (user: string) => {
    const res = await call<Snapshot>(fetch, "GET", "/permissions/api/me", as(user));
    equal(res.status, 200, `GET /permissions/api/me as ${user}`);
    return res.body;
  };
  /** The workspace's markup for a snapshot (React's text separators dropped). */
  const render = (snapshot: Snapshot | null) =>
    renderToString(
      React.createElement(PermissionsProvider, { catalog, snapshot }, [
        React.createElement(Workspace, { key: "w" }),
      ]),
    ).replaceAll("<!-- -->", "");
  const publishButtons = (html: string) => (html.match(/>Publish<\/button>/g) ?? []).length;

  try {
    step("A member: the ownership rule runs in the browser");
    let html = render(await load("usr_chen"));
    ok(html.includes("Role <code>member</code>"), "usePermissions().snapshot: role member");
    equal(publishButtons(html), 1, "<Can post.publish data={post}>: only Chen's own post");
    ok(html.includes("<span>Docs</span><button"), "<Can project.manage>: the project Chen owns");
    ok(html.includes("ask an admin"), "<Can billing.refund> fallback");
    ok(html.includes(">New post</button>"), "useCan(post.create)");

    step("The gates are UX — the API enforces the same catalog");
    equal(
      (await call(fetch, "POST", "/api/posts/p_dana/publish", as("usr_chen"))).status,
      403,
      "publishing Dana's post anyway → 403",
    );
    equal(
      (await call(fetch, "POST", "/api/posts/p_chen/publish", as("usr_chen"))).status,
      200,
      "own post → 200",
    );

    step("The admin grants billing:refund (the embedded panel calls this API); a reload shows it");
    const granted = await call(fetch, "POST", "/permissions/api/grants", {
      ...as("usr_ada"),
      body: { subject: "usr_chen", permission: "billing:refund" },
    });
    equal(granted.status, 201, "POST /permissions/api/grants as Ada");
    html = render(await load("usr_chen"));
    ok(html.includes(">Issue a refund</button>"), "<Can billing.refund> now renders the action");
    equal(
      (await call(fetch, "POST", "/api/refunds", as("usr_chen"))).status,
      200,
      "and the API agrees",
    );

    step("A moderator and a guest");
    equal(publishButtons(render(await load("usr_dana"))), 3, "Dana (post:moderate): every post");
    equal(
      (await call(fetch, "GET", "/permissions/api/me")).status,
      401,
      "no session: /api/me → 401",
    );
    html = render(null);
    equal(publishButtons(html), 0, "snapshot={null} → the guest role: read only");
    ok(!html.includes(">New post</button>"), "guests cannot create");
  } finally {
    await perms.close();
  }

  step("Vite builds both pages: the gated workspace and the embedded <PermissionsDashboard>");
  await bundle();
});

/** Build the two pages into a temp dir and check the embed's stylesheet stays scoped. */
async function bundle(): Promise<void> {
  const { build } = await import("vite");
  const root = join(import.meta.dir, "..");
  const outDir = mkdtempSync(join(tmpdir(), "react-app-"));
  try {
    await build({ root, logLevel: "warn", build: { outDir, emptyOutDir: true } });
    ok(existsSync(join(outDir, "index.html")), "index.html (hooks + <Can>)");
    ok(existsSync(join(outDir, "admin.html")), "admin.html (the embed)");
    const assets = readdirSync(join(outDir, "assets"));
    const css = assets
      .filter((f) => f.startsWith("admin-") && f.endsWith(".css"))
      .map((f) => readFileSync(join(outDir, "assets", f), "utf8"))
      .join("\n");
    ok(css.includes(".xtandard-permissions"), "the embed's styles are scoped");
    // In the repo, the same leak check the package build runs on dist/react.css.
    const kitBuild = (await import("@xtandard/kit/build").catch(() => null)) as {
      findUnscopedLeaks: (css: string, scope: string) => string[];
    } | null;
    if (kitBuild) {
      equal(
        kitBuild.findUnscopedLeaks(css, ".xtandard-permissions"),
        [],
        "no unscoped preflight rules leak into the host",
      );
    }
    info("assets:", assets);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}
