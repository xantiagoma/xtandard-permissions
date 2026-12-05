# UI

Three ways to put permissions on screen, from smallest to largest:

| What                                                 | Import                              | For                                                              |
| ---------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------- |
| **Hooks** (`useCan`, `<Can>`, `PermissionsProvider`) | `@xtandard/permissions/react`       | gating _your product's_ UI: hide a button, disable an action     |
| **Embed** (`<PermissionsDashboard>`)                 | `@xtandard/permissions/react/embed` | the admin panel inside your own React app                        |
| **The bundled SPA**                                  | served by every adapter             | the admin panel at the panel's mount point, no React in the host |

The hooks are plain React (a peer) and nothing else. The embed and the SPA use the
`@xtandard/kit/ui` shell shared by the family (Tailwind v4 tokens, Base UI primitives, lucide
icons, light / dark / system themes, toasts).

![Subjects](./assets/screenshots/ui-subjects-light.png)

## React hooks (ADR 0009)

The catalog is code, and its rules are synchronous, so the browser can run the **same** rules the
server runs. The provider holds a **snapshot** — `{ subject: { id, role }, permissions }`, the
subject's effective role and active assignable grants — and rebuilds the subject's `Ability` from
it with the catalog's `createAbility`. Every `useCan` / `<Can>` is then a local, synchronous call:
no request per check.

```tsx
import { Can, PermissionsProvider, useCan } from "@xtandard/permissions/react";
import { permissions } from "./permissions.ts"; // definePermissions(...), shared with the server

function App() {
  return (
    // Loads GET /permissions/api/me (the caller's snapshot) once.
    <PermissionsProvider catalog={permissions} baseUrl="/permissions">
      <PostActions post={post} />
    </PermissionsProvider>
  );
}

function PostActions({ post }: { post: Post }) {
  const canDelete = useCan("post.delete", post);
  return (
    <>
      <Can path="post.publish" data={post} fallback={<span>Waiting for review</span>}>
        <PublishButton post={post} />
      </Can>
      <button disabled={!canDelete}>Delete</button>
    </>
  );
}
```

| API                                      | What it does                                                                                                                                                                                                                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<PermissionsProvider>`                  | `catalog` plus one source: `snapshot` (SSR, `null` = guest), `fetchSnapshot()`, or `baseUrl` (`GET {baseUrl}/api/me`). Optional `subject` facts (`name`, `email`, `attributes`) and `ctx` for rules that read them; `refreshInterval`; `onError` |
| `useCan(path, data?)`                    | `true` when allowed. Denies while the snapshot loads, for an unknown path and when the rule throws                                                                                                                                               |
| `<Can path data fallback loading>`       | `children` when allowed, `fallback` otherwise; a function child gets the decision: `{(ok) => <Button disabled={!ok} />}`                                                                                                                         |
| `useAbility()`                           | the rebuilt lib `Ability` (`can`, `explain`, `role`, `permissions`), `null` while loading                                                                                                                                                        |
| `useExplain(path, data?)`                | the lib's `explain()`: role, permissions seen, and whether a constant, a predicate, a throwing predicate or a missing rule decided                                                                                                               |
| `usePermissions()`                       | `{ snapshot, ability, loading, error, refresh(), setSnapshot() }`                                                                                                                                                                                |
| `createPermissionsReact<typeof cat>()`   | the same hooks typed by the catalog: paths checked against the permix definition, `data` typed per path                                                                                                                                          |
| `abilityFromSnapshot(catalog, snapshot)` | the same rebuild outside React (a worker, a test)                                                                                                                                                                                                |

```ts
// Typed once, used everywhere:
export const { PermissionsProvider, useCan, Can } = createPermissionsReact<typeof permissions>();
useCan("post.publish", post); // ✓ path and data checked
useCan("post.nope"); //          ✗ type error
```

**Client-side gates are UX, not security.** Anyone can edit a snapshot in devtools. The server
check (`perms.check()`, the adapters' `requirePermission` guards) is the authority. Rules wrapped
in the lib's `asyncRule()` only run on the server (`checkAsync`); the client denies them.

### SSR and Next.js

Produce the snapshot on the server with `perms.snapshot(subject)` and pass it down; the client
renders the right gates on the first paint and makes no request.

```tsx
// app/layout.tsx (a server component)
import { perms } from "@/lib/permissions-server"; // createPermissions({ catalog, storage })
import { auth } from "@/lib/auth";
import { Providers } from "./providers";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await auth(); // your auth library
  const snapshot = await perms.snapshot(
    session ? { id: session.user.id, role: session.user.role } : null, // null → guest
  );
  return (
    <html lang="en">
      <body>
        <Providers snapshot={snapshot}>{children}</Providers>
      </body>
    </html>
  );
}
```

```tsx
// app/providers.tsx
"use client";
import { PermissionsProvider, type PermissionsSnapshot } from "@xtandard/permissions/react";
import { permissions } from "@/lib/permissions"; // the catalog: safe to import in the browser

export function Providers({
  snapshot,
  children,
}: {
  snapshot: PermissionsSnapshot;
  children: React.ReactNode;
}) {
  // `baseUrl` lets refresh() reload from the panel's GET /api/me after a grant.
  return (
    <PermissionsProvider catalog={permissions} snapshot={snapshot} baseUrl="/permissions">
      {children}
    </PermissionsProvider>
  );
}
```

A new `snapshot` prop (a navigation re-rendering the layout) replaces the provider's state. The
catalog module must stay importable in the browser: it depends only on `@xtandard/lib/policy`;
keep storage and server code in another module.

## The bundled SPA (ADR 0010)

Served by every adapter under the panel's `basePath` and by the Docker image. It talks to the HTTP
API ([ADR 0008](./ADR/0008-http-api.md), `GET {basePath}/api/openapi.json`).

| View     | What it shows / does                                                                                                                                                                                                                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subjects | every subject with a stored role or a grant: effective role (a dashed chip when it is the catalog's default), grant count, search; **Add subject** opens a subject by id                                                                                                                                         |
| Subject  | the role (stored assignment or default) with **Change role** (any non-guest role, or "no stored role", with a reason); the grants with who granted them, when, why and until when; **Grant permission** (reason, optional expiry) and **Revoke** (reason); recent history; **Check as subject**                  |
| Catalog  | the roles least → most privileged with labels and guest / default / manager badges, the assignable permissions with descriptions, and every rule path. Read-only: the catalog is code                                                                                                                            |
| Check    | the playground: a subject, a bare role or a guest, a path picked from the catalog (or typed), JSON data → allowed / denied, the reason (`role-rule`, `denied-by-rule`, `rule-threw`, `unknown-path`, `grant`), the role, what decided (constant / predicate / threw / missing) and the permissions the rules saw |
| History  | every grant, revoke and role change (who, why, expiry, previous → new role), newest first with "Load older", filterable by subject                                                                                                                                                                               |

`GET /config` reports the principal and the actions it may run (`allowed`); the SPA hides the tabs
and the write controls the principal can't use. `readonly: true` on the panel hides every write
(and the API answers `423`).

![Subject](./assets/screenshots/ui-subject-light.png)
![Check playground](./assets/screenshots/ui-check-light.png)

## The embed

```tsx
import { PermissionsDashboard } from "@xtandard/permissions/react/embed";
import "@xtandard/permissions/react/styles.css";

<PermissionsDashboard apiBaseUrl="/permissions" theme="inherit" />;
```

| Prop          | Default         | Notes                                                                                                     |
| ------------- | --------------- | --------------------------------------------------------------------------------------------------------- |
| `apiBaseUrl`  | `""`            | where the panel is mounted (same origin, or a full URL)                                                   |
| `credentials` | `"same-origin"` | `"include"` for a cross-origin cookie embed (enable `cors` on the panel)                                  |
| `fetch`       | global `fetch`  | inject headers (a bearer token), instrument calls                                                         |
| `theme`       | `"auto"`        | `"auto"` (own switcher), `"inherit"` (follow the host's `dark` class / `data-theme`), `"light"`, `"dark"` |
| `routing`     | `"hash"`        | `"hash"`, `"browser"` (under `routerBase`), `"memory"`, or a wouter location hook                         |
| `queryClient` | created         | bring your own TanStack `QueryClient`                                                                     |

`react` and `react-dom` are peers; everything else is bundled. The stylesheet is scoped under
`.xtandard-permissions` (`xtandard-kit scope-embed-css`), so it never restyles the host; dialogs
and popovers portal inside the wrapper and take its theme.

## Developing

```sh
bun run demo        # build, then the panel over a seeded in-memory demo on :3412
bun run dev:ui      # vite dev server for src/ui (point it at a running panel)
bun run test:e2e    # Playwright: the SPA journeys, readonly, a read-only principal, the embed + hooks
bun run screenshots # docs/assets/screenshots/*.png, light and dark
```

The demo and the e2e share `e2e/server.ts`: the real `createFetchHandler` over
`scripts/seed-demo.ts` (the catalog in `scripts/demo-catalog.ts`), with a readonly panel under
`/readonly/` and a reads-only principal under `/viewer/`.
