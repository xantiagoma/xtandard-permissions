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
