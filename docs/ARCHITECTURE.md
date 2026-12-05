# Architecture

`@xtandard/permissions` is a library: the engine runs inside your process, against storage you
already operate. This page shows how the pieces fit; the decisions behind them are in the
[ADRs](./ADR/0001-single-package-subpath-exports.md).

```mermaid
flowchart LR
  subgraph app[Your app]
    H[Request handlers] -->|check / can / ability| E
    E[Engine<br/>createPermissions]
    BA[better-auth plugin<br/>/api/auth/permissions/*] --> E
    P[Panel + HTTP API] --> E
  end
  C[(Catalog<br/>permissions.ts)] -.typed import.-> E
  C -.same rules.-> R[Browser<br/>React hooks]
  AP[Auth provider<br/>better-auth · session · JWT] -->|who is calling, which role| P
  AP --> BA
  E -->|grants, roles, history| S[(Storage<br/>KV contract)]
  E -.after hooks.-> A[@xtandard/audit]
  E -.after hooks.-> W[@xtandard/webhooks]
  E -->|snapshot| R
```

## Two planes

- **Check plane** — `check`, `can`, `ability`, `snapshot`. On the request path. Loads the subject's
  stored role and grants (one prefix read, cached per subject and dropped on writes and watch events),
  then evaluates the catalog's rule **synchronously** with `@xtandard/lib/policy/permix`. A decision
  is a pure function of the catalog, the subject's role, its active grants, the checked data and
  `ctx` — so the browser can rebuild the same decision from a snapshot. Never writes, never fires
  hooks.
- **Control plane** — `grant`, `revoke`, `setRole`, `upsertSubject`. Validated against the catalog,
  serialized per key in-process and compare-and-swapped across instances when the storage can, wrapped
  in `before` (may deny) / `after` hooks and recorded in the history. The admin panel, the better-auth
  plugin, the CLI and your code all go through it.

## Who decides what

| Question                            | Answered by                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------------------------- |
| Who is calling?                     | your auth library, through a `PermissionsAuthProvider` (ADR 0006)                            |
| Which role do they have?            | a role stored with `setRole()`, else the provider's, else `defaultRole`                      |
| What has an admin granted them?     | the grants in storage (non-expired, in `assignable`)                                         |
| May they do this, to this resource? | the role's rule in the catalog, over the grants, the data and `ctx`                          |
| May they grant, revoke, set roles?  | the provider's `canManage`, else `managerRoles`                                              |
| Does their plan include it?         | not this package: `@xtandard/entitlements`, passed in as `ctx` ([Ecosystem](./ECOSYSTEM.md)) |

## Data

| Where          | What                                                        | Key                                  |
| -------------- | ----------------------------------------------------------- | ------------------------------------ |
| Catalog (code) | roles, assignable permissions, rules, labels, manager roles | —                                    |
| Storage        | one `Grant` per (subject, permission)                       | `perm/grants/{subject}/{permission}` |
| Storage        | an optional `SubjectRecord`: stored role, display fields    | `perm/subjects/{subject}`            |
| Storage        | the append-only history                                     | `perm/history/{subject}/{at}-{id}`   |
| Catalog (code) | the relation schema (ReBAC), optional                       | —                                    |
| Storage        | one `Relationship` per tuple, plus a reverse key            | `perm/rel/…`, `perm/relrev/…`        |

Expiry is evaluated at check time against the engine's clock, so temporary access needs no background
job. See [STORAGE.md](./STORAGE.md) for the guarantees. Relationship checks (ReBAC) read tuples
through the lib's `createRelationChecker` with a storage reader; the lib evaluates, this package
stores and lists ([REBAC.md](./REBAC.md), ADR 0013).

## Built on the family

Nothing here is reimplemented:

- **`@xtandard/lib/policy/permix`** owns the rules engine: `defineAuthorization`, the synchronous
  rule helpers, abilities, `explain()`, the async-rule guard and `asyncRule`. Every import of it goes
  through one internal module (`src/policy.ts`).
- **`@xtandard/kit`** owns the storage drivers and their conformance suite, the hooks runner, the
  auth / authorization contracts, the HTTP plumbing, the admin UI shell, and the build, site and CI
  tooling. This package keeps thin wrappers that pass its defaults.

## Package layout

One package, subpath exports ([ADR 0001](./ADR/0001-single-package-subpath-exports.md)):

| Subpath                                                     | Contents                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `@xtandard/permissions`                                     | engine, catalog, data model and schemas, errors, storage / hook / auth contracts      |
| `/catalog`                                                  | `definePermissions`, `fromAuthorization` — depends only on the rules engine           |
| `/storage/*`, `/drizzle/*`                                  | storage drivers and Drizzle table helpers ([Storage](./STORAGE.md))                   |
| `/auth/better-auth`, `/auth/session`, `/auth/jwt`           | auth providers ([Auth](./AUTH.md))                                                    |
| `/better-auth`, `/better-auth/client`                       | the better-auth server and client plugins ([Auth](./AUTH.md#better-auth))             |
| `/bridges/audit`, `/bridges/webhooks`                       | `@xtandard/audit` and `@xtandard/webhooks` bridges ([Ecosystem](./ECOSYSTEM.md))      |
| `/hooks/log`                                                | a logging hook ([Hooks](./HOOKS.md))                                                  |
| `/bun`, `/elysia`, `/elysia2`, `/express`, `/hono`, `/next` | the panel + `requirePermission` guards ([HTTP API](./HTTP_API.md#framework-adapters)) |
| `/auth/{none,basic,delegated}`, `/authorization/*`          | panel auth and authorization ([Authorization](./AUTHORIZATION.md))                    |
| `/react`, `/react/embed`, `/react/styles.css`               | hooks + `<Can>` ([React](./REACT.md)); the embedded admin panel ([UI](./UI.md))       |
| `/ui/*`                                                     | the built admin SPA the adapters serve                                                |
| `/testing`                                                  | an in-memory engine with a test clock ([Testing](./TESTING.md))                       |

The `xtandard-permissions` CLI and the Docker image (`apps/standalone`) run the same handler
([Deployment](./DEPLOYMENT.md)).
