# Authorization

Two different questions share this word:

1. **Your product's authorization** — may this user publish this post? That is the
   [catalog](./CATALOG.md) and the [checks](./CHECKS.md).
2. **The admin panel's authorization** — may this principal grant permissions, set roles, read the
   history? That is this page.

The panel asks an `AuthorizationProvider` before every admin route, with one **action** and the
**resource** it targets (the route table is in [HTTP_API.md](./HTTP_API.md#routes)). Who the principal
is comes from the `auth` side: a `PermissionsAuthProvider` (better-auth, session, JWT) through
`provider`, operator accounts with `basicAuth`, or your own.

## Actions and resources

```ts
type PermissionsAction =
  | "catalog:read"
  | "subjects:read"
  | "grants:read"
  | "history:read"
  | "check:run" // the check playground
  | "relationships:read" // read, check and list relationships (ReBAC)
  | "grants:write" // grant, revoke
  | "roles:write" // set or clear a stored role, display fields
  | "relationships:write"; // write and delete relationships

type PermissionsResource =
  | { type: "catalog" }
  | { type: "subject"; subject?: string }
  | { type: "grant"; subject?: string; permission?: string }
  | { type: "history"; subject?: string }
  | { type: "check"; subject?: string | null; role?: string; path?: string }
  | { type: "relationship"; object?: string; relation?: string; subject?: string };
```

`subject` is absent on collection routes (every subject, every grant, the whole history), so a
provider can answer per-subject questions. **Mutating** = `grants:write`, `roles:write` and
`relationships:write`
(`MUTATING_ACTIONS`, `isMutatingAction`); a `readonly` panel answers them `423` whatever the
provider says. The runtime routes (`/api/me`, `/api/me/check`) need only a session and never reach
the provider. `GET /config` tells the SPA which actions the principal may run, so it hides what it
can't use.

## With your auth library: the catalog decides

Pass `provider` (or build the pair yourself with `toKitAuth(provider, perms)`) and the catalog
answers:

- **mutating actions** need `canManage`: the provider's `canManage(subject, request)` when it has
  one, else the subject's **effective role** is one of the catalog's `managerRoles` (default: the
  most privileged role);
- **read actions** need `canRead`, which defaults to `canManage` — the panel lists every subject's
  grants, so reading is a privilege too.

Open the read side wider explicitly:

```ts
import { toKitAuth } from "@xtandard/permissions";

const kit = toKitAuth(fromBetterAuth, perms, {
  canRead: (subject) => subject.role === "editor" || subject.role === "admin",
});
createFetchHandler({ permissions: perms, auth: kit.auth, authorization: kit.authorization });
// or: createFetchHandler({ permissions: perms, provider, providerOptions: { canRead } })
```

The better-auth plugin uses the same manage rule ([AUTH.md](./AUTH.md#better-auth)).

## Bundled providers

| Import                                            | Provider                                | For                                                                 |
| ------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------- |
| `@xtandard/permissions/authorization/none`        | `noAuthorization()`                     | allow everything — embedded / local only (the default without auth) |
| `@xtandard/permissions/authorization/roles`       | `rolesAuthorization(options?)`          | operator roles → actions                                            |
| `@xtandard/permissions/authorization/delegated`   | `delegatedAuthorization({ authorize })` | your own decision function                                          |
| `@xtandard/permissions/authorization/permissions` | `permissionsAuthorization(perms, map)`  | **another** xtandard panel, decided by this catalog                 |

And on the auth side: `auth/none` (`noAuth()`), `auth/basic` (`basicAuth({ users })`,
`hashPassword`) and `auth/delegated` (`delegatedAuth`), the kit's providers with this product's
defaults (realm `xtandard-permissions`).

### Operator roles

`rolesAuthorization` maps the principal's roles — **panel operator roles**, what `basicAuth` users
carry, not your catalog's roles — to actions; any role granting the action allows it.

| Role      | Grants                                                                            |
| --------- | --------------------------------------------------------------------------------- |
| `viewer`  | read the catalog, subjects, grants, relationships and history; run the playground |
| `manager` | viewer + `grants:write` + `relationships:write`                                   |
| `admin`   | `"*"`: everything, role assignments included                                      |

```ts
import { DEFAULT_ROLE_POLICY, rolesAuthorization } from "@xtandard/permissions/authorization/roles";

rolesAuthorization(); // DEFAULT_ROLE_POLICY
rolesAuthorization({
  policy: { ...DEFAULT_ROLE_POLICY, support: ["subjects:read", "grants:read", "grants:write"] },
});
```

`READ_ACTIONS`, `VIEWER_ACTIONS`, `MANAGER_ACTIONS` and `ALL_ACTIONS` are exported for custom
policies; unknown roles grant nothing; `readonly: true` denies every mutating action.

### Delegated

```ts
import { delegatedAuthorization } from "@xtandard/permissions/authorization/delegated";

// Support staff may read everything but only grant on their own team's subjects.
delegatedAuthorization({
  authorize: ({ principal, action, resource }) =>
    action !== "grants:write" ||
    ("subject" in resource && resource.subject?.startsWith(`${principal?.id}-team-`) === true),
});
```

## Authorizing other xtandard panels

The flags, webhooks, audit and entitlements panels each ask an `AuthorizationProvider` before every
action. `permissionsAuthorization(perms, map)` answers those questions with **your permissions
catalog** — one place for "who may manage webhook endpoints" — through the kit's
`delegatedAuthorization` (ADR 0011). Give the catalog the paths, then map that panel's actions to
them:

```ts
import { permissionsAuthorization } from "@xtandard/permissions/authorization/permissions";

const catalog = definePermissions<{ webhooks: ["read", "manage"] }>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["webhooks:manage"],
  rules: {
    guest: () => ({ webhooks: { read: false, manage: false } }),
    member: ({ permissions }, { hasPermission }) => ({
      webhooks: { read: true, manage: hasPermission(permissions, "webhooks:manage") },
    }),
    admin: () => ({ webhooks: { read: true, manage: true } }),
  },
});
const perms = createPermissions({ catalog, storage });

type WebhooksAction = "endpoint:read" | "endpoint:write";
const authorization = permissionsAuthorization<WebhooksAction>(perms, {
  "endpoint:read": "webhooks.read",
  "endpoint:write": "webhooks.manage",
});
// → pass `authorization` (and the same kit `auth`) to the webhooks panel
```

- The map is a record (action → path) or a function of `{ principal, action, resource }` returning a
  path or `{ path, data }`, so a rule can look at the resource. An unmapped action is denied.
- The principal becomes the subject: the identity `toKitAuth` attached when present, else
  `{ id, role: principal.roles, name, email }`. Override with `options.subject(principal, input)`;
  pass `options.ctx(input)` for catalogs whose rules read app facts.
- The check runs through the engine, so stored roles, grants (an admin can grant
  `webhooks:manage` to one person from this panel) and `asyncRule`s all apply.
