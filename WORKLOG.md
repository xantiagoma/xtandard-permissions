# WORKLOG — @xtandard/permissions

## 2026-12-04

- Read MISSION.md, the lead rules and the origin notes. Surveyed entitlements (closest sibling), the
  kit (storage contract, router, auth/authorization) and permix 4.5.
- Research worker `perm-research` writing `docs/research/landscape.md`.
- PLAN.md + ADRs 0001–0012 drafted. t1r confirmed the `/policy/permix` API (feat/policy 72c48d5,
  local only): the catalog wraps `defineAuthorization`, checks use `createAbility` + `explain`.
- Research gate: BUILD (landscape committed, 94b0f79). Repo xantiagoma/xtandard-permissions created
  (public, MIT), main pushed. Reported to t1r.
- Lib clone `../xtandard-permissions-lib` (feat/policy 72c48d5) built for a `file:` link.
- Workers: `perm-core` (feat/core: scaffold, catalog, engine, storage + grant conformance),
  `perm-auth` (feat/auth: contract + providers first, plugin after core merges).
- Core merged (PR #1): scaffold, catalog, engine, 10 drivers, grant + kit conformance. Local gate
  green (373 vitest / 153 live skipped, 64 bun). Lockfile lib path fixed for every checkout
  (3c5c4a7). Workers now: perm-auth, perm-server, perm-ui.
- Lib moved to feat/policy 46a843d: catalog adapted (`definePermissions<D, Ctx>()`), engine check
  uses `explainAsync` so `asyncRule()` works server-side (PR #2).
- Auth merged (PR #3): contract + toKitAuth, better-auth/session/jwt providers, better-auth server +
  client plugin, e2e against a real betterAuth(). Workers now: perm-server, perm-ui.
- Server (perm-server, feat/server): HTTP API on the kit router + OpenAPI, `/config` with `allowed`,
  runtime `/api/me*`, `provider` option over `toKitAuth`, panel `auth/*` + `authorization/*`
  (viewer / manager / admin) and `permissionsAuthorization`, adapters (bun, hono, express, next,
  elysia, elysia2) with `requirePermission` guards, CLI (`serve`, `check`, `grant`, `revoke`,
  `list`, `history`, `catalog`), standalone app + Docker workflow. Notes in ADR 0008.
- Merged: server (#5), roles-only catalog fix (#6, P=never → string), ui + e2e in CI (#7),
  ADR 0013 ReBAC (#8, scope addition from the owner), release.yml (#9). Main CI + Docker green.
- Workers: perm-docs (finish pages vs merged code), perm-examples (examples/\*), perm-rebac
  (ReBAC on lib feat/policy-rebac 71affb0, linked locally until 0.9.0).
- ReBAC (perm-rebac, feat/rebac, on lib ^0.9.0): catalog `relations`, tuple store + reverse index
  with tuple conformance on every driver, `checkRelation` / `listObjects` / `listRelationSubjects` /
  `loadRelations` / `repairRelationships`, HTTP + OpenAPI + `relationships:*` actions, guards, CLI
  `rel`, better-auth `/permissions/relation`, panel Relationships view + ReBAC playground, React
  `useRelation`, bridge events, docs/REBAC.md, examples/rebac. ADR 0013 revised with the details.
- Merged: docs + site (#10, live at https://me.xantiagoma.com/xtandard-permissions/), examples
  (#11; it caught an engine `close()` double-unwatch bug, fixed here), ReBAC (#12, ADR 0013 with
  its Revision; lib ^0.9.0).
- Kit follow-up (approved by t1r): xtandard-kit #32 (idempotent watch unsubscribe on every driver +
  a conformance case) and #33, released as `@xtandard/kit` 0.1.2 (provenance). Entitlements' image
  needs `refresh-kit` (its engine `close()` unwatches twice).
- Release prep: version 0.1.0, kit ^0.1.2, CHANGELOG v0.1.0, `release.yml` skips a version already on
  npm (the hand-published first one), `docs/RELEASES.md` first-publish steps,
  the sibling README rows handed to t1r.
- v0.1.0: owner published by hand (staged on npm, awaiting approval at the time of writing; registry
  serves only `0.0.0-stage`), trusted publishing configured, tag pushed. The tag run failed on npm's
  409 "previously staged"; release.yml now treats that as published (#14); re-run created the GitHub
  Release. Done pending the owner's approval of the staged version.
- v0.1.0 approved on npm by the owner. 0.2.0 released through CI (tag → trusted publishing, with
  provenance): `roleSource: "stored" | "external"` + `lookupSubject` (ADR 0014, PR #15) from adopter
  feedback; `release.yml` 409 handling (#14).
- 0.2.1 released through CI: `betterAuthProvider(() => auth)` (lazy getter) so `externalRoles` works
  when `auth` is built after the engine (PR #16).
