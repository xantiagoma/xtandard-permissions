# React

`@xtandard/permissions/react` gates **your product's** UI — hide a button, disable an action — with
the same catalog the server uses (ADR 0009). The admin panel as a React component is a different
import: [`/react/embed`](./UI.md#the-embed).

```sh
bun add react react-dom   # peers; the hooks depend on nothing else
```

## Hooks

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

## API

| API                                           | What it does                                                                                                                                                                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<PermissionsProvider>`                       | `catalog` plus one source: `snapshot` (SSR, `null` = guest), `fetchSnapshot()`, or `baseUrl` (`GET {baseUrl}/api/me`). Optional `subject` facts (`name`, `email`, `attributes`) and `ctx` for rules that read them; `refreshInterval`; `onError` |
| `useCan(path, data?)`                         | `true` when allowed. Denies while the snapshot loads, for an unknown path and when the rule throws                                                                                                                                               |
| `<Can path data fallback loading>`            | `children` when allowed, `fallback` otherwise; a function child gets the decision: `{(ok) => <Button disabled={!ok} />}`                                                                                                                         |
| `useAbility()`                                | the rebuilt lib `Ability` (`can`, `explain`, `role`, `permissions`), `null` while loading                                                                                                                                                        |
| `useExplain(path, data?)`                     | the lib's `explain()`: role, permissions seen, and whether a constant, a predicate, a throwing predicate or a missing rule decided                                                                                                               |
| `usePermissions()`                            | `{ snapshot, ability, loading, error, refresh(), setSnapshot() }`                                                                                                                                                                                |
| `createPermissionsReact<typeof cat>()`        | the same hooks typed by the catalog: paths checked against the permix definition, `data` typed per path                                                                                                                                          |
| `abilityFromSnapshot(catalog, snapshot)`      | the same rebuild outside React (a worker, a test)                                                                                                                                                                                                |
| `useRelation(relation, object, { subject? })` | a [relationship](./REBAC.md) check answered by the server (`POST {baseUrl}/api/me/relation`, or `/api/relationships/check` for another subject, or the provider's `fetchRelation`), cached per provider: `{ allowed, path, loading, error }`     |

```ts
// Typed once, used everywhere:
export const { PermissionsProvider, useCan, Can } = createPermissionsReact<typeof permissions>();
useCan("post.publish", post); // ✓ path and data checked
useCan("post.nope"); //          ✗ type error
```

**Client-side gates are UX, not security.** Anyone can edit a snapshot in devtools. The server
check (`perms.check()`, the adapters' `requirePermission` guards) is the authority. Rules wrapped
in the lib's `asyncRule()` only run on the server (`checkAsync`); the client denies them.

## SSR and Next.js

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
import type { PermissionOf, RoleOf } from "@xtandard/permissions/catalog";
import { PermissionsProvider, type PermissionsSnapshot } from "@xtandard/permissions/react";
import { permissions } from "@/lib/permissions"; // the catalog: safe to import in the browser

type Snapshot = PermissionsSnapshot<RoleOf<typeof permissions>, PermissionOf<typeof permissions>>;

export function Providers({
  snapshot,
  children,
}: {
  snapshot: Snapshot;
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

### Next.js helpers

`@xtandard/permissions/next` reads the caller in a server component or a server action from the
request headers, with your auth provider:

```ts
import { permissionsFromHeaders } from "@xtandard/permissions/next";
import { headers } from "next/headers";

const server = permissionsFromHeaders(perms, provider, await headers());
const snapshot = await server.snapshot(); // → <Providers snapshot={snapshot}>
await server.can("post.read"); // a server-side check for the same caller
```

## Other snapshot sources

| Source                  | How                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------- |
| SSR (any framework)     | `await perms.snapshot(subject)` → `snapshot` prop                                       |
| The panel's runtime API | `baseUrl="/permissions"` → `GET /permissions/api/me` with the caller's session          |
| better-auth             | `auth.api.getPermissions({ headers })` / `authClient.permissions.me()` → `{ snapshot }` |
| Anything else           | `fetchSnapshot={() => …}`                                                               |

`refresh()` (from `usePermissions()`) reloads from `fetchSnapshot` or `baseUrl`, e.g. after a grant;
`setSnapshot()` replaces it directly. `guestSnapshot(catalog)` is the snapshot of a visitor with no
session.
