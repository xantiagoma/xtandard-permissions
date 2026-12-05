/**
 * A minimal host app for the React e2e (e2e/embed.spec.ts) and the embed
 * screenshots, bundled on demand by e2e/server.ts. Mounts the **built**
 * artifacts consumers install — `dist/react-embed.js` + the scoped
 * `dist/react.css`, and the hooks package `dist/entry-react.mjs` — not the
 * sources.
 *
 * Query params: `view` = `dashboard` (default) | `gates`; `theme` → the embed's
 * `theme` prop; `as` → whose snapshot the gates load (`GET /api/me` with the
 * e2e server's `x-e2e-subject` header).
 *
 * @module
 */

import React from "react";
import { createRoot } from "react-dom/client";
// @ts-expect-error — built artifact (types live in dist/types-react).
import { PermissionsDashboard } from "../dist/react-embed.js";
// @ts-expect-error — built artifact (types live in dist/entry-react.d.mts).
import * as Perm from "../dist/entry-react.mjs";
import type * as PermTypes from "../src/react/index.tsx";
import type { EmbedTheme } from "../src/react-embed.tsx";
import { demoCatalog, type Post } from "../scripts/demo-catalog.ts";

const R = Perm as typeof PermTypes;
const { Can, PermissionsProvider, useCan, usePermissions } =
  R.createPermissionsReact<typeof demoCatalog>();
const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "dashboard";
const theme = (params.get("theme") ?? "inherit") as EmbedTheme;
const as = params.get("as") ?? "usr_dana";

const theirPost: Post = { id: "p_42", authorId: "usr_someone_else", status: "draft" };

function Gates() {
  const { snapshot, loading } = usePermissions();
  const refund = useCan("billing.refund");
  return (
    <div className="gates">
      <div>
        <h2 data-testid="whoami">
          {loading ? "…" : `${snapshot?.subject.id ?? "guest"} (${snapshot?.subject.role})`}
        </h2>
        <p className="muted">
          Permissions: {snapshot?.permissions.join(", ") || "none"}. Everything below is decided in
          the browser by <code>@xtandard/permissions/react</code>.
        </p>
      </div>
      <div className="row">
        <div className="card" data-testid="gate-publish">
          <strong>Publish someone else's post</strong>
          <Can
            path="post.publish"
            data={theirPost}
            fallback={<span className="locked">Needs moderation rights</span>}
          >
            <button type="button">Publish</button>
          </Can>
        </div>
        <div className="card" data-testid="gate-refund">
          <strong>Refund an invoice</strong>
          <button type="button" disabled={!refund}>
            Refund
          </button>
        </div>
        <div className="card" data-testid="gate-export">
          <strong>Export the analytics</strong>
          <Can path="reports.export" fallback={<span className="locked">Locked</span>}>
            <button type="button">Download CSV</button>
          </Can>
        </div>
      </div>
    </div>
  );
}

function Host() {
  if (view === "gates") {
    return (
      <PermissionsProvider
        catalog={demoCatalog}
        fetchSnapshot={async () => {
          const res = await fetch("/api/me", { headers: { "x-e2e-subject": as } });
          return res.json();
        }}
      >
        <Gates />
      </PermissionsProvider>
    );
  }
  return <PermissionsDashboard apiBaseUrl={location.origin} routing="memory" theme={theme} />;
}

createRoot(document.getElementById("host-root")!).render(<Host />);
