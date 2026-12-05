# PLAN — `@xtandard/permissions`

> An embeddable, storage-pluggable, framework-agnostic **permissions service as a library**: a typed
> catalog of roles and assignable permissions in code, per-subject permission grants in your
> storage, a synchronous check API evaluated with `@xtandard/lib/policy`, an embeddable admin panel,
> React hooks, and auth-library integrations (better-auth first) behind a documented contract.

Single source of truth for _what we are building and in what order_. Day-to-day status lives in
[WORKLOG.md](./WORKLOG.md). The brief is [MISSION.md](./MISSION.md); the market research is
[docs/research/landscape.md](./docs/research/landscape.md); decisions are in [docs/ADR](./docs/ADR).

## North star

- **The catalog is code.** Roles, the assignable permissions (one `const` list the `TPermission`
  type comes from) and the per-role rules are declared once in `definePermissions()`. The server,
  the browser and the admin panel import the same file (ADR 0002).
- **Checks are synchronous where it matters.** `check()` loads the subject's role and grants (async,
  cached), then evaluates the rules **synchronously** with `@xtandard/lib/policy/permix`. A rule that
  returns a thenable is a programming error: the check denies and throws (ADR 0005).
- **Grants are data, unique and idempotent on every driver.** One key per (subject, permission), so
  uniqueness holds structurally even on drivers without compare-and-swap; `grantedBy` is a plain
  string, never a foreign key (ADR 0003).
- **Auth is a port.** A small `PermissionsAuthProvider` contract resolves the subject from a request;
  better-auth is the first implementation, with a generic session getter and JWT as the second and
  third (ADR 0006, 0007).
- **Built on the family.** Storage, auth/authorization plumbing, router + OpenAPI, adapters, CLI, UI
  shell, build and site tooling and the CI/release workflows are `@xtandard/kit`; rule combinators
  and the permix wrapper are `@xtandard/lib/policy`. Nothing is copied.

## Reference repos and how closely we mirror them

`xtandard-flags` / `xtandard-webhooks` are the structural references; `xtandard-entitlements` is the
closest sibling (same kit era, declarative router, better-auth bridge) and the template we copy
tooling from. Deviations go in ADRs.

| Area               | Mirrors                                                          | Notes                                                                              |
| ------------------ | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Package layout     | `src/entry-*.ts` + `exports` + `vp pack` dual ESM/CJS            | ADR 0001                                                                           |
| Storage            | the kit's 10 KV drivers via thin wrappers (`perm` key root)      | key-per-grant layout + grant conformance on every driver (ADR 0003)                |
| Engine             | entitlements' `createEntitlements` shape                         | `createPermissions({ catalog, storage, hooks, cache })`                            |
| Server             | kit `createPanelHandler` + declarative `createRouter` + OpenAPI  | admin API + runtime (`/api/check`, `/api/me`) (ADR 0008)                           |
| Auth/authorization | kit `auth/*`, `authorization/*` re-exported                      | ★ `PermissionsAuthProvider` contract + `auth/{better-auth,session,jwt}` (ADR 0006) |
| better-auth        | entitlements' `billing/better-auth` (structural types)           | ★ server plugin + client plugin (`/better-auth`, `/better-auth/client`) (ADR 0007) |
| UI                 | kit UI shell + embed, same SPA stack                             | subjects, grants, catalog, check playground, history (ADR 0010)                    |
| React              | entitlements `/react` + `/react/embed`                           | `useCan`, `<Can>`, `PermissionsProvider` with SSR snapshot (ADR 0009)              |
| Hooks              | `before` (veto) / `after` around grant/revoke/role changes       | kit `hooks`                                                                        |
| Bridges            | entitlements `bridges/{audit,webhooks}`                          | grant/revoke/role events (ADR 0011)                                                |
| Adapters           | `{bun,elysia,elysia2,hono,express,next}` exporting a panel       | + per-framework `requirePermission` guards                                         |
| CLI                | `bin/xtandard-permissions.mjs` → `dist/cli`                      | serve / check / grant / revoke / list / catalog                                    |
| Tests              | vitest projects, `*.bun.test.ts`, kit storage conformance        | + grant conformance, better-auth e2e, playwright UI e2e, `test-d` types            |
| Docs / site        | README sections, `docs/*.md`, ADRs, CHANGELOG, Starlight `site/` | kit `site` tooling                                                                 |
| Examples, Docker   | `examples/*` + runner, `apps/standalone`                         | identical flow                                                                     |
| Release            | `release.yml` on the kit's `release-prepare.yml`                 | npm trusted publishing                                                             |

## Domain model (summary — `src/catalog.ts` / `src/schema.ts` are authoritative)

```ts
// Catalog (code) — ADR 0002. Roles are ordered least → most privileged.
export const permissions = definePermissions<Definition>()({
  // wraps lib defineAuthorization
  roles: ["guest", "member", "editor", "admin"] as const,
  guestRole: "guest", // no session
  defaultRole: "member", // a signed-in subject with an unknown role (explicit, never "first role")
  managerRoles: ["admin"], // who may grant/revoke by default (overridable per auth provider)
  assignable: ["post:moderate", "billing:refund"], // const list → TPermission
  labels: { roles: { admin: "Administrator" }, permissions: { "post:moderate": "Moderate posts" } },
  directGrants: false, // ADR 0005
  // per-role rules, synchronous, evaluated by @xtandard/lib/policy/permix
  rules: {
    guest: () => ({ post: { read: true } }),
    member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => ({
      post: {
        read: true,
        publish: or(
          fieldEquals(user!.id, { field: "authorId" }),
          hasPermission(permissions, "post:moderate"),
        ),
      },
    }),
    admin: () => ({ post: { read: true, publish: true, delete: true } }),
  },
});

// Stored (KV, key root "perm") — ADR 0003
interface Grant<P extends string = string> {
  subject: string; // subject id (user id in 0.1)
  permission: P; // validated against the assignable list
  grantedBy: string | null; // actor id as data, never a FK — deleting the admin keeps the grant
  grantedAt: string; // ISO
  reason?: string;
  expiresAt?: string | null; // optional temporary access
}
interface SubjectRecord {
  id: string;
  role?: string; // a stored role assignment (optional; the auth provider's role is the default source)
  name?: string;
  email?: string;
  updatedAt: string;
}
interface HistoryEntry {
  id: string;
  type: "grant" | "revoke" | "role";
  subject: string;
  permission?: string;
  role?: string;
  actor: string | null;
  reason?: string;
  at: string;
}

// Decision — ADR 0005
interface CheckResult {
  allowed: boolean;
  path: string; // permix path, e.g. "post.publish"
  role: string;
  reason: "grant" | "role-rule" | "denied-by-rule" | "rule-threw" | "unknown-path";
  explanation: CheckExplanation; // from lib explain(): role, permissions seen, constant|predicate|threw|missing
}
```

Keys (`src/keys.ts`, every segment `encodeURIComponent`-ed):

| Key                                    | Value           | Notes                                     |
| -------------------------------------- | --------------- | ----------------------------------------- |
| `perm/grants/{subject}/{permission}`   | `Grant`         | one key per pair → unique on every driver |
| `perm/subjects/{subject}`              | `SubjectRecord` | optional role assignment + display fields |
| `perm/history/{subject}/{at}-{random}` | `HistoryEntry`  | append-only; sortable by key              |

- `grant()` is idempotent: CAS insert-if-absent where the driver has it, get-then-set otherwise
  (concurrent grants of the same pair converge on one key). Re-granting returns the existing grant
  (`created: false`).
- `list({ permission })` scans `perm/grants/` keys and filters by suffix (no secondary index in 0.1;
  documented limit).
- `revoke()` validates against the assignable list, is idempotent (`removed: false` when absent).

## Engine API (ADR 0004/0005)

```ts
const perms = createPermissions({ catalog: permissions, storage, hooks, cache: { ttlMs: 5_000 }, now });
await perms.grant({ subject, permission, actor, reason, expiresAt }); // → { grant, created }
await perms.revoke({ subject, permission, actor, reason }); // → { removed }
await perms.list({ subject }) / perms.list({ permission });
await perms.setRole({ subject, role, actor }); await perms.getSubject(id);
await perms.history({ subject, limit, cursor });
await perms.check(subjectOrPrincipal, "post.publish", data?, ctx?); // → CheckResult
await perms.can(...)  // → boolean
await perms.ability(subject) // → a synchronous Ability (can/cannot/explain) for many checks
perms.snapshot(subject) // → { role, permissions } for SSR hydration / React
```

Typed errors (`src/errors.ts`): `NoSubjectError` (no session — never an empty id),
`UnknownPermissionError`, `UnknownRoleError`, `AsyncRuleError` (a rule returned a thenable),
`ForbiddenError` (manage without the right), `ReadonlyError`, `NotFoundError`, `ValidationError`.

## Phases

| Phase | Scope                                                                                                                                            | Owner                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| 0     | Research gate (`docs/research/landscape.md`), PLAN, ADRs                                                                                         | lead + worker        |
| 1     | Scaffold (tooling copied from entitlements, renamed), catalog, engine, errors, keys, storage wrappers + grant conformance on every driver, hooks | worker `core`        |
| 2a    | Server (router, OpenAPI), adapters, CLI, Docker, `requirePermission` guards                                                                      | worker `server`      |
| 2b    | Auth contract + `auth/{better-auth,session,jwt}`, better-auth server + client plugin, e2e vs real better-auth                                    | worker `auth`        |
| 2c    | Admin UI + embed, React (`useCan`, `<Can>`, SSR snapshot), playwright e2e                                                                        | worker `ui`          |
| 3     | Bridges (audit, webhooks), examples, docs set, README, site, CI/Pages/release, ecosystem rows                                                    | workers `docs`, lead |
| 4     | Review, full gate, `npm pack --dry-run`, publint, READY TO PUBLISH                                                                               | lead                 |

At most 3 workers at a time (machine load). Heavy jobs go through
`/Users/santi/Projects/xtandard-missions/heavy.sh`.

## Dependencies and risks

- **`@xtandard/lib` 0.8.0 (`/policy`, `/policy/permix`) is not on npm yet.** Develop against a local
  link of `/Users/santi/Projects/xtandard` (`feat/policy`); all policy use goes through one internal
  module (`src/policy.ts`) so the switch to the npm range is one line. GitHub CI cannot go green
  until 0.8.0 is published (t1r tells us).
- **"Which rule decided"** needs evaluation detail; requested from `/policy/permix` (an explain hook).
  Fallback: the engine reports the decision at the path level (grant vs role rule vs no rule), which
  needs no re-implementation of evaluation.
- **Grant listing by permission is a scan** on KV storage. Fine for thousands of grants; a secondary
  index is a 0.2 candidate.

## ADR index

| #    | Decision                                                                                    |
| ---- | ------------------------------------------------------------------------------------------- |
| 0001 | Single package, subpath exports (mirrors the family)                                        |
| 0002 | Catalog as code: roles, assignable permissions, per-role rules; explicit default/guest role |
| 0003 | Storage: kit KV drivers, key-per-grant, idempotent grants, `grantedBy` as data, history log |
| 0004 | Subjects: users in 0.1; groups/orgs deferred; stored role vs provider role                  |
| 0005 | Check semantics: sync rules only, thenable guard, direct grants, decision reasons           |
| 0006 | Auth provider contract (`PermissionsAuthProvider`) and its implementations                  |
| 0007 | better-auth integration: server plugin + client plugin                                      |
| 0008 | HTTP API on the kit router; manage vs runtime actions                                       |
| 0009 | React: `useCan` / `<Can>` and SSR hydration via snapshots                                   |
| 0010 | Admin panel and embed                                                                       |
| 0011 | Ecosystem bridges; entitlements vs permissions; kit `delegatedAuthorization`                |
| 0012 | Non-goals for 0.1                                                                           |
| 0013 | ReBAC in 0.1: lib `policy/rebac` evaluates, the product stores tuples and serves them       |

## Phase 5 — ReBAC (scope addition, ADR 0013)

Waits for `@xtandard/lib/policy/rebac` (lib 0.9.0; t1r sends the branch). Then, in order:

1. Relation schema in `definePermissions` (types from the lib); tuple model, keys, valibot schemas.
2. Tuple store on every kit driver + **tuple conformance** next to the grant conformance; reader
   for the lib's `check`; `checkRelation`, `listObjects`, `listSubjects`, `writeRelationship`,
   `deleteRelationship`, hooks, history.
3. HTTP routes + OpenAPI, adapters' guards (`requireRelation`), CLI (`rel write|delete|check|list`).
4. Panel: Relationships view + ReBAC playground with the explain path; React `useRelation`.
5. Bridges, docs (`docs/REBAC.md`, a Google-Drive-style example), examples, e2e.
