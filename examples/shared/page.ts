/**
 * The demo page every server example serves at `/`: pick a user (a cookie
 * stands in for your session), hit the guarded routes, watch the decisions
 * (and the 401s / 403s) come back, and open the admin panel — as Ada, the
 * admin, to grant and revoke.
 */
import type { CheckResult } from "@xtandard/permissions";
import { DEMO_USERS, POSTS, USER_COOKIE } from "./users.ts";

/** What the guarded demo routes answer once allowed: the deciding role and reason. */
export const granted = (decision: CheckResult) => ({
  ok: true,
  role: decision.role,
  reason: decision.reason,
});

/** Render the page. `panelPath` is where the panel is mounted (e.g. `/permissions`). */
export function renderDemoPage(options: { framework: string; panelPath: string }): string {
  const { framework, panelPath } = options;
  const users = [
    `<option value="">(signed out)</option>`,
    ...DEMO_USERS.map((u) => `<option value="${u.id}">${u.name} — ${u.id}</option>`),
  ].join("");
  const posts = Object.values(POSTS)
    .map((p) => `<button data-call="POST /api/posts/${p.id}/publish">Publish “${p.title}”</button>`)
    .join("\n    ");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Acme — @xtandard/permissions × ${framework}</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 46rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5; }
    select, button { font-size: 1rem; padding: 0.45rem 0.75rem; margin: 0.15rem 0.25rem 0.15rem 0; }
    pre { background: #f4f4f5; padding: 1rem; overflow-x: auto; min-height: 4rem; }
    code { background: #f4f4f5; padding: 0 0.25rem; }
  </style>
</head>
<body>
  <h1>Acme <small>(${framework})</small></h1>
  <p>Signed in as <select id="user">${users}</select> — kept in the <code>${USER_COOKIE}</code> cookie
    (your session in a real app).</p>
  <p>
    ${posts}
    <button data-call="POST /api/refunds">Issue a refund</button>
    <button data-call="GET ${panelPath}/api/me">My permissions</button>
  </p>
  <pre id="out">(click a button)</pre>
  <p>Admin panel (sign in as Ada): <a href="${panelPath}/" target="_blank">${panelPath}</a> ·
    OpenAPI: <a href="${panelPath}/api/openapi.json" target="_blank">${panelPath}/api/openapi.json</a></p>
  <script>
    const select = document.getElementById("user");
    const current = document.cookie.match(/(?:^|; )${USER_COOKIE}=([^;]*)/);
    select.value = current ? decodeURIComponent(current[1]) : "";
    select.addEventListener("change", () => {
      document.cookie = "${USER_COOKIE}=" + encodeURIComponent(select.value) + "; path=/; SameSite=Lax"
        + (select.value ? "" : "; max-age=0");
    });
    const out = document.getElementById("out");
    for (const b of document.querySelectorAll("[data-call]")) {
      b.addEventListener("click", async () => {
        const [method, path] = b.dataset.call.split(" ");
        const res = await fetch(path, { method });
        out.textContent = res.status + "\\n" + JSON.stringify(await res.json(), null, 2);
      });
    }
  </script>
</body>
</html>`;
}
