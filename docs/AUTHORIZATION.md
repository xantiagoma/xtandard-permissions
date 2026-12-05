# Authorization

Two different questions share this word:

1. **Your product's authorization** — may this user publish this post? That is the
   [catalog](./CATALOG.md) and the [checks](./CHECKS.md).
2. **The admin panel's authorization** — may this principal grant permissions, set roles, read the
   history? That is this page.

> **Draft — the panel lands with the server (phase 2a).** The actions and the role policy follow
> [ADR 0008](./ADR/0008-http-api.md) and `permissionsAuthorization` follows
> [ADR 0011](./ADR/0011-ecosystem.md); exports and import paths are finalized when the server merges.
> What ships today: `toKitAuth`'s manage / read decision, below.
>
> <!-- TODO(lead): confirm subpaths (/authorization/*), the default role policy, and add typechecked samples. -->

## Who may manage permissions (ships now)

Every integration answers "may this subject grant, revoke and set roles?" the same way:

1. the auth provider's `canManage(subject, request)`, when it has one;
2. otherwise, whether the subject's **effective role** is one of the catalog's `managerRoles`
   (default: the most privileged role).

The better-auth plugin and `toKitAuth` both use it. `toKitAuth` adds a read side for the panel:
`canRead(subject, request)`, which defaults to `canManage` — the panel lists every subject's grants,
so reading is a privilege too. Open it wider explicitly:

```ts
import { toKitAuth } from "@xtandard/permissions";

const kit = toKitAuth(provider, perms, {
  canRead: (subject) => subject.role === "editor" || subject.role === "admin",
});
```

## Panel actions (planned)

```ts
type PermissionsAction =
  | "catalog:read"
  | "subjects:read"
  | "grants:read"
  | "history:read"
  | "check:run" // the check playground
  | "grants:write" // grant, revoke
  | "roles:write"; // set or clear a stored role

type PermissionsResource =
  | { type: "catalog" }
  | { type: "subject"; subject?: string }
  | { type: "grant"; subject?: string; permission?: string }
  | { type: "history"; subject?: string }
  | { type: "check"; subject?: string | null; role?: string; path?: string };
```

**Mutating** = `grants:write` and `roles:write`; a `readonly` panel answers them 423. Resources carry
the subject (absent on collection routes) so a provider can answer per-subject questions.

Bundled providers, mirroring the siblings: `none` (everything allowed — only behind real auth or a
private network), `roles` (a role → actions policy; default `admin: "*"`, `manager`: reads +
`grants:write`, `viewer`: reads) and `delegated` (your own function).

## Authorizing other xtandard panels

The flags, webhooks, audit and entitlements panels each ask an `AuthorizationProvider` before every
action. With `permissionsAuthorization(perms, map)` a host answers those questions with **its
permissions catalog** — one place for "who may manage webhook endpoints" — through the kit's
`delegatedAuthorization`:

```ts
// planned API (ADR 0011)
webhooksPanel({
  auth, // the same kit auth, e.g. toKitAuth(betterAuthProvider(auth), perms).auth
  authorization: permissionsAuthorization(perms, {
    "endpoint:read": "webhooks.read",
    "endpoint:write": "webhooks.manage",
  }),
});
```

- The map turns each of that panel's actions into a permission path of your catalog — or a function
  of the action and resource that returns `{ path, data }`, so a rule can look at the resource. An
  unmapped action is denied.
- The principal becomes the subject: the identity `toKitAuth` attached, else the principal's id and
  roles. The check runs through the engine, so stored roles, grants and `asyncRule`s all apply.
- Your catalog needs the paths: add a `webhooks: ["read", "manage"]` resource to the `Definition` and
  give each role its rule.
