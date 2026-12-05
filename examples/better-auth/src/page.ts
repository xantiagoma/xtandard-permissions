/**
 * The page at `/`: sign up / sign in with better-auth (email + password), see
 * your permissions from the plugin (`GET /api/auth/permissions/me`), and open
 * the panel (as the admin). Plain `fetch` — the better-auth client would do
 * the same (see demo.ts).
 */
export function renderPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Acme — @xtandard/permissions × better-auth</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 44rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5; }
    input, button { font-size: 1rem; padding: 0.45rem 0.75rem; margin: 0.15rem 0.25rem 0.15rem 0; }
    pre { background: #f4f4f5; padding: 1rem; overflow-x: auto; min-height: 4rem; }
  </style>
</head>
<body>
  <h1>Acme <small>(better-auth)</small></h1>
  <p>Seeded: <code>ada@example.com</code> (admin) and <code>chen@example.com</code> (member), password
    <code>correct-horse-battery</code>. Or sign up — new users are members.</p>
  <form id="auth">
    <input name="email" type="email" placeholder="email" required />
    <input name="password" type="password" placeholder="password" required />
    <input name="name" placeholder="name (sign up)" />
    <button name="op" value="sign-in">Sign in</button>
    <button name="op" value="sign-up">Sign up</button>
  </form>
  <p>
    <button data-get="/api/auth/permissions/me">My permissions</button>
    <button data-get="/api/auth/get-session">My session</button>
    <button id="out-btn" data-post="/api/auth/sign-out">Sign out</button>
  </p>
  <pre id="out">(sign in)</pre>
  <p>Admin panel (as Ada): <a href="/permissions/" target="_blank">/permissions</a></p>
  <script>
    const out = document.getElementById("out");
    const show = async (res) => { out.textContent = res.status + "\\n" + JSON.stringify(await res.json().catch(() => null), null, 2); };
    document.getElementById("auth").addEventListener("submit", async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target));
      const op = e.submitter.value;
      const body = op === "sign-up" ? { ...data, name: data.name || data.email } : { email: data.email, password: data.password };
      await show(await fetch("/api/auth/" + op + "/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    });
    for (const b of document.querySelectorAll("[data-get]")) b.addEventListener("click", async () => show(await fetch(b.dataset.get)));
    for (const b of document.querySelectorAll("[data-post]")) b.addEventListener("click", async () => show(await fetch(b.dataset.post, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })));
  </script>
</body>
</html>`;
}
