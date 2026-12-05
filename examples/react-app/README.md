# React app × @xtandard/permissions

A Vite React app gated by the user's permissions, against a small `Bun.serve` API that mounts the
panel. Two pages:

- **Posts** ([`index.html`](./index.html) → [`src/app.tsx`](./src/app.tsx)) —
  `@xtandard/permissions/react`: `<PermissionsProvider catalog baseUrl="/permissions">` loads the
  signed-in user's snapshot (`GET /permissions/api/me`: effective role + granted permissions) once
  and rebuilds the ability in the browser; `<Can path="post.publish" data={post}>` runs the
  ownership rule locally, `<Can path="billing.refund">` shows the refund action only when granted,
  `useCan("post.create")`, `usePermissions().refresh()`. Typed by the catalog via
  `createPermissionsReact<Catalog>()` ([`src/permissions.ts`](./src/permissions.ts)).
- **Permissions** ([`admin.html`](./admin.html) → [`src/admin.tsx`](./src/admin.tsx)) — the whole
  admin panel as `<PermissionsDashboard apiBaseUrl="/permissions">` from
  `@xtandard/permissions/react/embed` (with `@xtandard/permissions/react/styles.css`, scoped under
  `.xtandard-permissions` so it leaves the host's styles alone). Sign in as Ada to grant.

The API ([`src/api.ts`](./src/api.ts)) is the panel at `/permissions/*` over the shared catalog and
demo users, plus `POST /api/posts/:id/publish` and `POST /api/refunds` behind `requirePermission` —
the enforcement. The signed-in user is the `demo_user` cookie the top bar sets (your session in a
real app). Client-side gates are UX: they decide what to show; the server decides what happens.

## Run it

```bash
bun run examples:react-app          # from the repo root → http://localhost:5190
bun run examples:react-app --demo   # non-interactive demo; exits 0
```

`bun run start` ([`src/start.ts`](./src/start.ts)) starts the API on a free port and Vite with
`/permissions` and `/api` proxied to it. In this repo, [`vite.config.ts`](./vite.config.ts) points the
`@xtandard/permissions/{catalog,react,react/embed,react/styles.css}` imports at `src/` and builds the
embed's stylesheet from source; copied out, it uses the installed package as is: copy `../shared`
along, swap the dependency for the published version, `bun install`, then `bun run start`.

## The demo

[`src/demo.ts`](./src/demo.ts) drives the API in-process and renders the workspace with
`react-dom/server` from the snapshot the provider loads: a member sees Publish on their own post
only (and the server refuses the others anyway), an admin grant shows the refund action after a
reload, a moderator sees every Publish button, and a guest none. Then it builds both pages with Vite
and checks the embed's stylesheet is scoped.
