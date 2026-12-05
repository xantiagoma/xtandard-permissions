# @xtandard/permissions

Embeddable permissions service as a library: a typed catalog of roles and assignable permissions in
code, per-subject grants in any storage, synchronous checks with `@xtandard/lib/policy/permix`, an
admin panel, React hooks and auth-library integrations. One npm package with subpath exports
(`src/entry-*.ts`, mapped in `package.json` `exports`). Bun for tooling; `vp` (vite-plus) for build,
test, lint and format. Before committing: `bun run format` (oxfmt also formats `.md`) and
`bun run check` (lint + format check + typecheck); `bun run test` and `bun run test:bun` are the
gate. Run heavy jobs (full suites, builds) through `/Users/santi/Projects/xtandard-missions/heavy.sh`.

- Plan, phases and ADR index: `PLAN.md`; decisions: `docs/ADR/`; progress: `WORKLOG.md`.
  `MISSION.md` is the brief — never edit it.
- Mirrors `xtandard-entitlements` (layout, naming, drivers, tooling). Record any deviation in an ADR.
- The shared infrastructure (storage drivers, hooks, server plumbing, UI shell, build/site tooling,
  workflows) is `@xtandard/kit`; this repo keeps thin wrappers that pass the permissions defaults
  (`xtandard_permissions_kv`, the `perm` key root). Fix shared bugs in the kit, not here.
- **Every `@xtandard/lib` / `permix` import goes through `src/policy.ts`.** Never reimplement
  `defineAuthorization`, `createAbility`, `explain` or the rule helpers. `@xtandard/lib` is linked
  from `/Users/santi/Projects/xtandard-permissions-lib` until 0.8.0 is on npm.
- `src/catalog.ts` depends only on `src/policy.ts` (browsers / edge import it).
- Grants: one key per (subject, permission), idempotent `grant()`, `grantedBy` is data (ADR 0003).
  Rules are synchronous; a thenable denies and throws `AsyncRuleError` (ADR 0005). An empty subject
  id is `NoSubjectError`, never `""`; `null` is a guest.
- Error classes keep distinct `name`s: the kit maps errors to HTTP by name.
- New subpath = four edits: `src/entry-*.ts`, `vite.config.ts` entries, `package.json` `exports`,
  `examples/tsconfig.json` `paths`. Each entry file starts with a `@module <subpath>` doc comment.
- Tests: `test/*.test.ts` (vitest), `test/*.bun.test.ts` (bun:sqlite), `test/*.test-d.ts` (types).
  Every wrapped driver runs the kit storage conformance (`test/storage-contract.ts`) **and** the grant
  conformance (`test/grant-contract.ts`); live Redis/Mongo/Postgres/MySQL suites skip when
  `REDIS_URL` / `MONGO_URL` / `POSTGRES_URL` / `MYSQL_URL` are unset.
- Never name or describe the private app this product was extracted from (code, docs, commits).
