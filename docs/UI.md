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

## React hooks

Gating your own product's UI with `useCan` / `<Can>` — the provider, typed hooks, SSR and Next.js —
is on its own page: [REACT.md](./REACT.md).

## The bundled SPA (ADR 0010)

Served by every adapter under the panel's `basePath` and by the Docker image. It talks to the HTTP
API ([ADR 0008](./ADR/0008-http-api.md), `GET {basePath}/api/openapi.json`).

| View     | What it shows / does                                                                                                                                                                                                                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subjects | every subject with a stored role or a grant: effective role with its source (a dashed chip when it is the catalog's default), grant count, search; **Add subject** opens a subject by id                                                                                                                                     |
| Subject  | the role with its source (stored, from the auth provider, or default) and **Change role** (any non-guest role, or "no stored role", with a reason); the grants with who granted them, when, why and until when; **Grant permission** (reason, optional expiry) and **Revoke** (reason); recent history; **Check as subject** |
| Catalog  | the roles least → most privileged with labels and guest / default / manager badges, the assignable permissions with descriptions, and every rule path. Read-only: the catalog is code                                                                                                                                        |
| Check    | the playground: a subject, a bare role or a guest, a path picked from the catalog (or typed), JSON data → allowed / denied, the reason (`role-rule`, `denied-by-rule`, `rule-threw`, `unknown-path`, `grant`), the role, what decided (constant / predicate / threw / missing) and the permissions the rules saw             |
| History  | every grant, revoke and role change (who, why, expiry, previous → new role), newest first with "Load older", filterable by subject                                                                                                                                                                                           |

Who may open which view is the panel's authorization: a `provider` (the catalog's `managerRoles`
may manage, and read by default) or operator accounts with `rolesAuthorization` — see
[AUTHORIZATION.md](./AUTHORIZATION.md).

`GET /config` reports the principal and the actions it may run (`allowed`); the SPA hides the tabs
and the write controls the principal can't use. `readonly: true` on the panel hides every write
(and the API answers `423`).

### Roles owned by the auth provider

Every role shows with the source that decided it: **stored** (set in the panel), **from auth
provider** (the session's role, or the engine's `lookupSubject`), or **default — provider role
unknown** (the catalog's `defaultRole`, as a dashed chip). Give the engine a `lookupSubject` so the
subject pages see the provider's role of everyone, not only the caller's.

With `roleSource: "external"` ([AUTH.md](./AUTH.md#who-owns-roles)) roles are read-only: **Change
role** is gone from every view, stored roles are ignored, and the role card says to change the role
in the auth provider. Grants work as usual. The CLI's `serve` takes `--role-source external` (or
`PERMISSIONS_ROLE_SOURCE=external`).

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

## Brand

The header shows the transparent key-bit symbol, recoloured per theme like `symbol-dark.svg` /
`symbol-light.svg`, and the browser tab uses `favicon.svg` from [`docs/assets/`](./assets/); pass
`logoUrl` to the panel or the embed to show your own. See [BRAND.md](./BRAND.md).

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
