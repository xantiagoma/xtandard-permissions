# Landscape: embeddable roles + per-user grants + admin UI for TypeScript apps (research gate)

Date of research: **2026-12-04**. "Maintained" means a commit or release on or after **2026-06-04**
(about 6 months).

## VERDICT: **BUILD** (`@xtandard/permissions`)

I found no **permissive, maintained, embeddable** TypeScript library that ships all four parts:
(1) roles plus **per-user grants persisted in your own DB**, with a typed check, (2) **pluggable
storage** across many DBs/ORMs, (3) an **embeddable admin UI** (grant/revoke with a reason, catalog,
check playground, history) and (4) **auth-library integrations**, better-auth first. Every
candidate is missing at least two of these:

- **Typed in-process engines** (CASL, permix, accesscontrol, @rbac/rbac, Kilpi, qadi) are well
  maintained and MIT, but they store nothing and ship no admin UI.
- **Casbin** is embeddable, Apache-2.0 and has storage adapters for many DBs. It is a policy-DSL
  engine with no typed catalog, and no better-auth integration. Its only UIs are a dashboard with no
  commits since 2023 and Casdoor, a separate Go IAM server.
- **Zanzibar/PDP systems** (OpenFGA, SpiceDB, Permify, Cerbos, Ory Keto, Topaz, OPA) are
  **servers**. Permify is now **AGPL**. Cerbos's in-process WASM PDP needs bundles built by
  **Cerbos Hub** (SaaS). Oso's open-source library was **archived on 2026-10-22**.
- **better-auth's own access control** is closest in placement but narrow. The `admin` plugin
  checks static roles in code against `user.role`. The `organization` plugin's
  `dynamicAccessControl` stores **per-organization roles** in an `organizationRole` table. Neither
  has per-user grants, a grant history or a check playground. The only dashboard is the **paid**
  Better Auth Infrastructure `dash()` plugin.
- The **closest new library is PermDock** (`permdock`: MIT, in-process, typed, has a better-auth
  provider). Its weak points:
  - **No admin UI.** Shipping one is a stated non-goal. The dashboard is the hosted PermDock Cloud.
  - **No storage drivers for grants.** Custom roles come from a `CustomRoleSource` you implement.
  - **Very young.** 3★, created 2026-09, already at 0.40.

Proceed with the mission. Borrow the ideas listed in §5.

---

## 1. Method

- `gh api repos/<r>` for license (SPDX), stars, `pushed_at`, archived flag and open issues;
  `commits?per_page=1` on the default branch for the last commit; `releases?per_page=1` for the last
  release. I decoded and read the first lines of the **LICENSE** file for every main candidate.
  `commits?path=LICENSE` dated Permify's switch to AGPL.
- `npm view <pkg> version license repository time.modified dependencies peerDependencies`.
  Downloads came from `api.npmjs.org/downloads/point/last-week|last-month/<pkg>`.
- Discovery:
  - `gh search repos` on the topics `rbac`, `authorization`, `permissions`, `abac`,
    `access-control`, `zanzibar`, `rebac`, `fine-grained-authorization` and `better-auth-plugin`,
    filtered to `language:typescript pushed:>2026-06-04 stars:>=5`.
  - Keyword searches such as "better-auth rbac" and "authorization typescript".
  - The npm registry search for "better-auth permissions / rbac / access control", "rbac admin ui",
    "permissions grants roles typescript", `keywords:rbac` and "zanzibar typescript embedded".
- I read the READMEs or docs of PermDock, polizy, qadi, @inixiative/permissions, duck-iam,
  @rbac/rbac, permix and better-auth-studio.
- I did a sparse clone of `better-auth/better-auth` and read:
  - `docs/content/docs/plugins/admin.mdx` and `organization.mdx` (Access Control, Dynamic Access
    Control, schema).
  - `plugins/admin/has-permission.ts`.
  - `plugins/organization/schema.ts`.
- Web search for the Cerbos embedded PDP's Hub requirement, the Better Auth Infrastructure
  dashboard, Clerk Organizations roles and WorkOS RBAC/FGA.

Stars and download counts are as of 2026-12-04. "dl/mo" is the npm last-month figure. "?" means I
could not verify it.

What we compare against: an **embeddable, MIT TypeScript library** with these parts:

- A typed catalog of roles and assignable permissions, in code.
- Per-user **grants** that are idempotent and unique per (subject, permission), stored through
  **any** kit storage driver.
- A `check(subject, path, data?)` that combines role rules, grants and app context.
- An HTTP API with OpenAPI and framework adapters.
- An **embeddable admin panel**: subjects with their roles and grants, grant/revoke with a reason,
  the catalog, a check playground, history.
- React `useCan` / `<Can>`.
- An auth-provider contract with **better-auth** as the first implementation.

---

## 2. Comparison table

| Candidate                                                   | License (file read)                                                | ★ / last commit / last release                                                    | npm dl/mo                                                                                     | Embeddable?                                 | Stored per-user grants + pluggable storage                                                                                         | Admin UI (license)                                                                                         | better-auth                                                     | Closes the gap?                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------ |
| **Casbin** (`casbin`, now `apache/casbin-node-casbin`)      | Apache-2.0 (ASF **incubating**)                                    | 2,927★ / 2026-11-26 / v5.51.1 2026-06-25                                          | 1.16M                                                                                         | ✓ in-process                                | ✓ policy rows through adapters: TypeORM 144k, Prisma 69k, Mongoose 51k, Sequelize (last commit 2023), community Drizzle 1.2k, etc. | ✗ `casbin-dashboard` (Apache) last commit **2023-09-08**; Casdoor is a Go server; `casbin-editor` is a model playground | ✗                                                               | ✗ DSL, untyped, no UI                |
| Casdoor                                                     | Apache-2.0                                                         | 15,026★ / 2026-12-04 / v4.34.0                                                    | n/a                                                                                           | ✗ Go IAM **server**                         | its own DB                                                                                                                         | ✓ (Apache) inside the server                                                                               | ✗ (it replaces auth)                                            | ✗ a server and an IdP                |
| **Cerbos** (+ `@cerbos/embedded`)                           | Apache-2.0                                                         | 4,679★ / 2026-12-03 / v0.58.0                                                     | core 745k, grpc 505k, http 205k, **embedded 3.3k**                                            | PDP server; WASM embedded PDP               | ✗ stateless: policies in YAML, roles come from the caller                                                                          | Cerbos **Hub** (commercial SaaS)                                                                           | ✗                                                               | ✗ embedded mode needs Hub bundles    |
| **OpenFGA** (`@openfga/sdk`)                                | Apache-2.0                                                         | 6,241★ / 2026-12-04 / v1.23.0                                                     | 4.96M (SDK)                                                                                   | ✗ Go server; the JS SDK is a client         | tuples in its own Postgres/MySQL/SQLite                                                                                            | Playground (Apache), not an admin panel                                                                    | ✗                                                               | ✗ server, ReBAC                      |
| **Permify** (`@permify/permify-node`)                       | **AGPL-3.0** (switched 2025-05-12)                                 | 5,979★ / 2026-12-03 / v1.7.6                                                      | 104k (client, Apache)                                                                         | ✗ Go server                                 | its own DB                                                                                                                         | ✗ (cloud)                                                                                                  | ✗                                                               | ✗ server, copyleft                   |
| **SpiceDB** (`@authzed/authzed-node`)                       | Apache-2.0                                                         | 7,263★ / 2026-12-04 / v1.57.1                                                     | 2.35M (client)                                                                                | ✗ Go server                                 | its own datastore                                                                                                                  | Playground (Apache); the dashboard is commercial AuthZed                                                   | ✗                                                               | ✗ server, ReBAC                      |
| **Oso** (`oso`, `oso-cloud`)                                | Apache-2.0                                                         | 3,480★ / **archived 2026-10-22** / last OSS release 2024-06                       | oso 40k; oso-cloud 955k                                                                       | the library was; now SaaS                   | Oso Cloud facts                                                                                                                    | Oso Cloud (SaaS)                                                                                           | ✗                                                               | ✗ OSS library archived               |
| **Permit.io** (`permitio`, `@permitio/permit-js`, OPAL)     | SDK MIT, OPAL Apache-2.0                                           | permit-node 46★ / 2026-10-30; OPAL 5,530★                                         | 58k; 11k                                                                                      | ✗ SaaS + PDP container                      | in Permit Cloud                                                                                                                    | "Elements" embeddable widgets, **backed by Permit Cloud**                                                  | ✗                                                               | ✗ SaaS                               |
| **CASL** (`@casl/ability`, `@casl/react`, `@casl/prisma`)   | MIT                                                                | 7,127★ / 2026-12-04 / 2026-12-02                                                  | 11.8M; react 2.97M; prisma 1.19M                                                              | ✓                                           | ✗ none (rules built from your data; `@casl/prisma` turns rules into `where`)                                                       | ✗                                                                                                          | ✗                                                               | ✗ engine only                        |
| **permix**                                                  | MIT                                                                | 645★ / 2026-12-04 / v4.5.0                                                        | 165k                                                                                          | ✓ typed, many adapters                      | ✗ none                                                                                                                             | ✗                                                                                                          | ✗ (we use it via `@xtandard/lib/policy`)                        | ✗ engine only                        |
| **accesscontrol**                                           | MIT                                                                | 2,329★ / 2026-12-01 / v3.1.3 (revived: v3.1.0 → v3.1.3 since 2026-07)             | 496k                                                                                          | ✓                                           | ✗ grants object in memory (you persist it yourself)                                                                                | ✗                                                                                                          | ✗                                                               | ✗                                    |
| **@rbac/rbac**                                              | MIT                                                                | 289★ / 2026-12-01 / none (npm 3.0.0; README says 4.x)                             | 8.9k                                                                                          | ✓                                           | partial: role definitions via Mongo/MySQL/Postgres adapters; no per-user grants                                                    | ✗                                                                                                          | ✗                                                               | ✗                                    |
| **better-auth `admin` access control**                      | MIT                                                                | 30,990★ / 2026-12-04 / 1.7.29 (1.8 beta)                                          | 86.7M                                                                                         | ✓                                           | ✗ roles are **static** (`createAccessControl` + `ac.newRole` in code); `user.role` is a comma-separated string; no grants          | ✗ OSS; the `dash()` plugin is **paid** Better Auth Infrastructure                                          | native                                                          | ✗                                    |
| **better-auth `organization` + `dynamicAccessControl`**     | MIT                                                                | same                                                                              | same                                                                                          | ✓                                           | partial: **per-org** roles at runtime in `organizationRole` (`role`, `permission` JSON); members hold roles; **no per-user grants** | ✗ (same paid dash)                                                                                         | native                                                          | ✗ org-scoped roles only              |
| Auth.js (`next-auth`, `@auth/core`)                         | ISC                                                                | 28,388★ / **2026-07-22**                                                          | 39.7M; 31.4M                                                                                  | ✓                                           | ✗ no RBAC: you add a role in callbacks                                                                                             | ✗                                                                                                          | n/a                                                             | ✗                                    |
| Clerk (Organizations roles & permissions)                   | SDK MIT                                                            | `@clerk/backend` 3.36.0, 2026-12-04                                               | 33.9M                                                                                         | ✗ hosted                                    | hosted; custom roles capped at 10 per instance by default                                                                          | Clerk dashboard (proprietary)                                                                              | ✗                                                               | ✗ SaaS                               |
| WorkOS (RBAC in AuthKit, FGA)                               | SDK MIT                                                            | `@workos-inc/node` 12.4.2, 2026-12-04                                             | 24.7M                                                                                         | ✗ hosted (roles/permissions in the JWT)     | hosted                                                                                                                             | WorkOS dashboard (proprietary)                                                                             | ✗                                                               | ✗ SaaS                               |
| **PermDock** (`permdock`)                                   | MIT                                                                | **3★**, 5 contributors, created 2026-09-06 / 2026-12-02 / 0.40.0                  | 11k                                                                                           | ✓ in-process PDP                            | partial: roles and grants are **code**; tenant custom roles through a `CustomRoleSource` you implement; RLS/`where` compilers       | ✗ "shipped UI components" are a **non-goal**; the dashboard is hosted **PermDock Cloud** (open-core)       | ✓ `permdock/better-auth` provider (reads org and dynamic roles) | ✗ closest; no grant store, no UI     |
| polizy                                                      | npm says MIT; **no LICENSE file in the repo**                      | 7★ / 2026-11-23 / 0.7.0                                                           | 4.9k                                                                                          | ✓ Zanzibar-style                            | ✓ idempotent, time-boxed grants; **memory + Prisma** adapters only                                                                 | ✗                                                                                                          | ✗                                                               | ✗                                    |
| qadi (`@qadi/*`)                                            | MIT                                                                | 9★ / 2026-12-04 / 0.12                                                            | ?                                                                                             | ✓ (Effect-based)                            | ✗ policies in code; `toJson` round-trip; audit sink                                                                                | ✗ (devtools timeline)                                                                                      | ✗                                                               | ✗                                    |
| @inixiative/permissions                                     | MIT                                                                | 4★ / 2026-11-30 / 0.30.0                                                          | 31k                                                                                           | ✓                                           | rules and grants as JSON over your own records (field-map, Prisma-generated)                                                       | ✗                                                                                                          | ✗                                                               | ✗ different model, tiny              |
| @gentleduck/iam (duck-iam)                                  | MIT                                                                | 10★ / 2026-10-27 / 5.13.0                                                         | 4.1k                                                                                          | ✓                                           | engine adapter (Drizzle peer)                                                                                                      | ✗                                                                                                          | ✗ (pairs with its own `@gentleduck/auth`)                       | ✗ tiny, own auth stack               |
| @tylix/permissions                                          | MIT                                                                | 4★ / 2026-12-03                                                                   | 1.6k                                                                                          | ✓ (expiring grants, teams)                  | ✗ part of the Tylix framework                                                                                                      | ✗                                                                                                          | ✗                                                               | ✗ framework-bound                    |
| Kilpi (`@kilpi/core`)                                       | MIT                                                                | 90★ / 2026-10-23 / last publish **2025-12-30**                                    | 1.1k                                                                                          | ✓                                           | ✗                                                                                                                                  | ✗                                                                                                          | ✗                                                               | ✗                                    |
| ZenStack                                                    | MIT                                                                | 2,969★ / 2026-12-04 / v3.10.4                                                     | ?                                                                                             | ✓ (it is an ORM)                            | access policies in the schema; ORM-bound                                                                                           | ✗                                                                                                          | ✗                                                               | ✗ you must adopt its ORM             |
| Convex components (`@djpanda/convex-authz`, `@vllnt/convex-permissions`) | Apache-2.0 / MIT                                      | 73★ (last push 2026-06-19) / 2★                                                   | 96k / 3.9k                                                                                    | ✓ Convex only                               | Convex tables                                                                                                                      | ✗                                                                                                          | ✗                                                               | ✗ platform-bound                     |
| Ory Keto / Topaz / Warrant                                  | Apache-2.0                                                         | 5,427★ (last release 2026-03) / 1,370★ (active) / 1,339★ (last release **2024-06**) | —                                                                                           | ✗ servers                                   | own DB                                                                                                                             | Topaz console; Warrant now WorkOS FGA                                                                      | ✗                                                               | ✗                                    |
| OPA / Cedar (`@cedar-policy/cedar-wasm`)                    | Apache-2.0                                                         | 12,567★ / 1,924★, both active                                                     | cedar-wasm 3.37M                                                                                  | OPA is a server; Cedar is embeddable (WASM) | ✗ policy languages, no grant store                                                                                                 | ✗                                                                                                          | ✗                                                               | ✗ policy-as-data is a non-goal       |
| better-auth-studio / better-auth-devtools                   | npm MIT (studio repo: **no LICENSE file**, no SPDX); devtools MIT  | 260★ (last push 2026-08-04) / 42★                                                 | 20k / 2.9k                                                                                    | ✓ dev tools                                 | ✗                                                                                                                                  | ✓ a DB browser for better-auth users/orgs; devtools switch users and test roles in dev                     | ✓                                                               | ✗ not a permissions system           |

---

## 3. Per-candidate notes

### Casbin / node-casbin (+ casbin-dashboard, casbin.js, Casdoor)

- **Status.** The casbin repos now redirect to the `apache` GitHub org. Casbin is **Apache Casbin
  (Incubating)**, per the repos' `DISCLAIMER`.
- **Activity and reach.** node-casbin is very active: last commit 2026-11-26, 1.16M dl/mo.
  casbin.js (the browser client, 32k dl/mo) is maintained.
- **Model.** You write a `model.conf` PERM DSL (`r = sub, obj, act`, `g = _, _`, matchers) plus
  policy rows (`p, alice, data1, read`). Role assignment is a `g` row and a per-user grant is a
  `p` row. So it *can* model roles plus direct grants, and the adapters persist both.
- **Gaps against our target:**
  - No typed catalog: subjects, objects and actions are strings, and the matcher is evaluated at
    runtime.
  - No better-auth or session integration.
  - No grant metadata (`grantedBy`, reason, timestamps) and no history. Policy rows are bare tuples.
  - Adapter quality is uneven. The Sequelize adapter's last commit is 2023-12-09. Drizzle has only a
    community adapter at 1.2k dl/mo.
  - **The UI story is dead or server-side.** `casbin-dashboard` (Apache, 89★) has had no commit on
    its default branch since **2023-09-08**. **Casdoor** (15k★, Apache) has a full
    permissions/roles UI, but it is a Go IAM server and IdP that replaces your auth.
    `casbin-editor` is a model/policy playground, not an admin panel.
- **Verdict.** Casbin is the closest permissive *engine + storage* match. It fails on typed DX, UI
  and auth integration, and adopting it means adopting its DSL.

### Cerbos (+ embedded PDP, Hub)

- **Licensing and model.** The PDP and the JS SDKs are Apache-2.0. Cerbos describes itself as
  "open-core". Policies are YAML, and roles and attributes are passed in on every request. It is
  **stateless**: there is no grant store.
- **Embedded mode.** `@cerbos/embedded` / `@cerbos/embedded-client` (~3k dl/mo) run a WASM PDP
  in-process, but the bundles come from **Cerbos Hub**. The README lists a Hub account as a
  prerequisite. A downloaded bundle can run offline.
- **UI.** Policy authoring, the playground and audit logs are Hub (commercial).
- **Verdict.** Not an embeddable library with storage and an admin UI. It assumes you already have
  role and grant data elsewhere.

### OpenFGA, SpiceDB, Permify (Zanzibar family)

- **What they are.** All three are Go **servers** with their own datastore; the JS packages are
  gRPC/HTTP clients.
  - OpenFGA is Apache-2.0, CNCF, with very high SDK downloads (4.96M/mo).
  - SpiceDB is Apache-2.0. Its dashboard is commercial AuthZed; the playground is OSS.
  - **Permify changed its LICENSE to AGPL-3.0 on 2025-05-12.** Its Node client is still Apache.
- **Fit.** They solve ReBAC at scale, which the mission lists as a non-goal for 0.1. Our product
  could *bridge* to them later as a check backend.
- New TS wrappers around them: **peretyn** (MIT, 7★, "TypeScript-first ReBAC platform, powered by
  OpenFGA") still needs an OpenFGA server. **@zanzibar-ts/core** (MIT, 1★, D1 store only) is
  in-process but tiny and quiet since 2026-07. **@maroonedsoftware/permissions** (MIT, 9.4k dl/mo)
  is a tuple-repository contract with no drivers or UI.

### Oso

- `osohq/oso`, the open-source library and Polar engine, is **archived**. Its last commit
  (2026-10-22) is "mark repository as archived and point to Oso Cloud". The last OSS release was
  2024-06.
- `oso-cloud` (955k dl/mo) is the SaaS client.
- **Verdict.** It no longer counts as maintained or embeddable.

### Permit.io

- MIT Node SDK (58k dl/mo) and `@permitio/permit-js` "Elements": embeddable UI widgets for user
  management, audit and approvals. Both are **backed by Permit Cloud** plus a PDP container.
- OPAL (Apache) distributes policy and data to OPA/Cedar agents.
- **Verdict.** SaaS-dependent. Its Elements are the closest thing to an "embeddable permissions
  admin UI", but they need Permit's cloud.

### CASL (+ @casl/react, @casl/prisma)

- **Reach and fit.** The most-used JS authorization library: 11.8M dl/mo, 2.97M for React, MIT,
  very active. Its isomorphic ability model, `<Can>` and Prisma `where` compilation are good
  patterns.
- **Gaps.** No storage, no grants, no UI and no auth integration. You build rules from your own
  data on each request.
- **Verdict.** An engine, not a product.

### permix

- MIT, 645★, 8 contributors, v4.5.0 on 2026-12-04, 165k dl/mo.
- **Strengths.** Typed, sync rules, and adapters for Express, Hono, Fastify, Elysia, Nest, tRPC,
  oRPC, React, Vue, Solid and Svelte, with SSR hydrate.
- **Gaps.** No storage, grants or UI.
- **Our use.** We already build on it through `@xtandard/lib/policy/permix`. It is the evaluator,
  not a competitor.

### better-auth: `admin` access control

All of the following comes from reading `plugins/admin/has-permission.ts` and `admin.mdx`:

- **Static roles.** Roles are defined in code with `createAccessControl(statement)` and
  `ac.newRole({...})`.
- **How a user holds roles.** `user.role` is a **comma-separated string**.
- **How the check works.** `hasPermission` splits it and returns true if any static role
  authorizes. It also short-circuits to `true` for `adminUserIds`.
- **What is missing.**
  - No per-user permission grants.
  - Roles cannot be defined at runtime.
  - No grant metadata or history.
- **Checks.** `auth.api.userHasPermission` (server) and `authClient.admin.hasPermission` (client).

### better-auth: `organization` dynamic access control

- **Runtime roles.** `dynamicAccessControl: { enabled: true }` adds an `organizationRole` table
  with `id, organizationId, role, permission` (a JSON record) and timestamps. It also adds
  `createRole` / `deleteRole` / `listRoles` / `getRole` / `updateRole` endpoints and
  `maximumRolesPerOrganization`.
- **Missing pieces.**
  - Roles are **per organization**, and a member holds a role. There are **no per-user direct
    grants** and no global (non-org) dynamic roles.
  - Client-side `checkRolePermission` ignores dynamic roles (a documented warning).
  - No admin UI in OSS. The `dash()` plugin from **Better Auth Infrastructure** is a paid product
    for user management and audit logs; it is not a permissions panel.
- **Verdict.** This is the integration surface our better-auth plugin should read: session,
  `user.role`, org membership and the org/dynamic roles. It is not a replacement.

### Auth.js, Clerk, WorkOS

- **Auth.js** has no roles or permissions model. You put a role on the session in callbacks. Its
  last commit was 2026-07-22, and the v5 line is slow.
- **Clerk** has Organizations roles and permissions: two defaults, custom roles capped at 10 per
  instance by default, and system permissions. It is managed in the hosted dashboard or API.
- **WorkOS** has RBAC in AuthKit: roles and permissions are embedded in the session JWT, with
  environment- and org-level roles and optional multiple roles. WorkOS FGA (the Warrant lineage)
  handles resource-level roles.
- **Verdict.** All three are hosted. They are useful as **auth-provider implementations** (map
  the JWT's `role`/`permissions` into our principal), not as equivalents.

### accesscontrol, @rbac/rbac

- **accesscontrol** was revived in 2026 (v3.1.0 to v3.1.3 between July and December, 496k dl/mo).
  It has a fluent grants object (`grant('admin').createAny('video')`) that you persist yourself.
  No storage drivers and no UI.
- **@rbac/rbac** (MIT, 8.9k dl/mo) has hierarchical roles with globs and conditions. DB adapters
  (Mongo, MySQL, Postgres) load role definitions. It has no per-user grants and no UI.

### PermDock (new, the closest)

- **Status.** `permdock` (MIT, ScaleDockHQ) was created 2026-09-06, has 5 contributors and 3★, is
  at 0.40.0 on 2026-12-02, and has 11k dl/mo.
- **Scope.**
  - One typed definition (`definePermissions`, `definePolicy`, `role`, `allow` / `deny`, a portable
    condition AST).
  - `can` / `decide` / `explain` / `simulate` / `snapshot` with three outcomes (granted, denied,
    approval-required).
  - UI adapters for React, Vue, Svelte, Solid and React Native; about 10 server adapters.
  - Drizzle/Prisma/Kysely `where` compilers and Postgres RLS generation.
  - Agent adapters.
  - Auth providers for JWT, Supabase, Clerk, Convex and **better-auth**. The better-auth provider
    reads `user.role`, org/team memberships and `organizationRole` dynamic roles.
- **Gaps against our target:**
  - **Grants live in code.** Runtime "custom roles" come from a `CustomRoleSource` you implement
    (a memory source is provided). There is no conformance-tested grant store across DBs, and no
    idempotent per-user `grant` / `revoke` with `grantedBy` and reason.
  - **No embeddable admin panel, by design.** The roadmap lists "shipped UI components beyond
    `<Protected>`" as a non-goal. Role pickers and matrix editors are shadcn *recipes* you copy.
  - **The dashboard, approval inbox and decision log are PermDock Cloud.** That is a hosted,
    separate service (`app.permdock.com`) behind the optional `permdock/cloud` client: **open-core**.
  - **Young and broad.** 0.x with 40 minor versions in 3 months, and about 40 optional peer
    dependencies.
- **Verdict.** Does not close the gap. It is worth studying (see §5), and worth an interop note
  (its `casl import` / `casbin import` idea).

### polizy

- **Model.** An in-process, Zanzibar-inspired library with **idempotent grants** (a required
  unique constraint), time-boxed grants (`validUntil`), ABAC conditions and a contract-tested
  storage interface.
- **Gaps.**
  - Storage is memory and Prisma only.
  - No UI and no auth integration.
  - 7★, one maintainer.
  - npm says MIT, but **the repo has no LICENSE file**.

### Others found by search

None of these closes the gap. Each is too small, bound to a framework or platform, or a different
problem:

- **qadi.** Effect-based, explainable decisions, `@qadi/audit`, SQL/Prisma predicates; 9★.
- **@inixiative/permissions.** RBAC/ABAC/ReBAC plus delegated entitlements over your records; 31k
  dl/mo but 4★ and an internal monorepo.
- **@gentleduck/iam.** 10★, paired with its own auth.
- **@tylix/permissions.** Part of the Tylix framework.
- **Kilpi.** No release since 2025-12.
- **@nestjs/authorization.** New on 2026-12-04, Nest only.
- **ZenStack.** ORM-bound.
- **Convex components.** Convex-bound.
- **better-auth-studio.** A DB browser; its repo has no LICENSE file.
- **better-auth-devtools.** A dev-only role switcher.

---

## 4. Summary: why the gap is real

| Requirement                                  | Who has it (permissive + maintained + embeddable)                                                        |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Typed check API                              | CASL, permix, PermDock, qadi, accesscontrol                                                              |
| Roles + **stored per-user grants**           | Casbin (untyped tuples), polizy (Prisma only), better-auth org (per-org roles, no user grants)           |
| Storage across many DBs/ORMs                 | Casbin (uneven adapters). **Nobody else.**                                                               |
| **Embeddable admin UI** (grant/revoke, catalog, playground, history) | **Nobody** (Casdoor, Cerbos Hub, Permit, PermDock Cloud, Clerk and WorkOS are servers or SaaS) |
| better-auth integration                      | better-auth itself (narrow), PermDock (provider only)                                                    |

All five rows together: **none**.

---

## 5. What to borrow

1. **Grant uniqueness and idempotency as a contract-tested storage property** (polizy's required
   unique constraint, Casbin's `addPolicy` returning false on duplicates). This matches the
   mission's per-driver conformance requirement.
2. **Explainable decisions.** `explain()` names the role or grant that decided (PermDock), and
   qadi records the decision path. Our check playground shows "which rule decided".
3. **Ceiling for runtime roles and grants.** PermDock bounds tenant custom roles by the `assignable`
   declared roles. Our `grant` validates against the assignable list, and an admin may only grant
   what they hold.
4. **Read better-auth as a provider, don't fork it.** Map `user.role` (comma-separated), the
   active org's `member.role` and `organizationRole` dynamic roles into our principal (PermDock's
   `subjectFromBetterAuth` shape). Remember better-auth's own client-side check ignores dynamic
   roles; ours must not.
5. **Client snapshot plus SSR hydrate** (permix `dehydrate`/`hydrate`, PermDock snapshots, CASL
   `<Can>`). The server computes the permission set and the client gates UI synchronously.
6. **`where` / filter compilation** (CASL `@casl/prisma`, PermDock, qadi predicate-sql) is a
   post-0.1 idea. Note it in the roadmap only.
7. **Time-boxed grants** (`validUntil` in polizy and PermDock) fit `@xtandard/lib/policy/temporal`
   `within` cheaply.
8. **Import from other systems.** PermDock's `casl import` / `casbin import` suggests a CLI
   `import casbin` for migration later.
9. **Keep the admin UI in OSS.** Every product with a real permissions UI (Cerbos Hub, Permit,
   PermDock Cloud, the Better Auth dashboard, AuthZed) charges for it. An MIT embeddable panel is the
   differentiator.

## 6. Recommend instead, if the user doesn't want to build it

- **Casbin + an adapter** for an app that accepts a DSL and no UI.
- **better-auth `organization` + `dynamicAccessControl`** if per-org roles are enough and per-user
  grants and a panel are not needed.
- **PermDock** for typed policies with a better-auth provider, if the app has no runtime grants or
  accepts PermDock Cloud for the dashboard.

Sources:
https://github.com/apache/casbin-node-casbin, https://github.com/apache/casbin-dashboard,
https://github.com/casdoor/casdoor, https://github.com/cerbos/cerbos,
https://github.com/cerbos/cerbos-sdk-javascript, https://docs.cerbos.dev/cerbos-hub/decision-points-embedded,
https://github.com/openfga/openfga, https://github.com/Permify/permify, https://github.com/authzed/spicedb,
https://github.com/osohq/oso, https://github.com/permitio/permit-node, https://github.com/permitio/opal,
https://github.com/stalniy/casl, https://github.com/letstri/permix, https://github.com/onury/accesscontrol,
https://github.com/phellipeandrade/rbac, https://github.com/better-auth/better-auth,
https://better-auth.com/docs/plugins/admin, https://better-auth.com/docs/plugins/organization,
https://better-auth.com/docs/infrastructure/introduction, https://better-auth.com/pricing,
https://clerk.com/docs/guides/organizations/control-access/roles-and-permissions,
https://workos.com/docs/authkit/roles-and-permissions, https://workos.com/blog/rbac-fga-multi-tenant-b2b,
https://github.com/ScaleDockHQ/permdock, https://github.com/bratsos/polizy, https://github.com/leaderiop/qadi,
https://github.com/inixiative/permissions, https://github.com/gentleeduck/duck-iam,
https://github.com/jussinevavuori/kilpi, https://github.com/zenstackhq/zenstack, https://github.com/ory/keto,
https://github.com/aserto-dev/topaz, https://github.com/warrant-dev/warrant,
https://github.com/cedar-policy/cedar, https://github.com/open-policy-agent/opa,
https://github.com/Kinfe123/better-auth-studio, https://github.com/C-W-D-Harshit/better-auth-devtools
