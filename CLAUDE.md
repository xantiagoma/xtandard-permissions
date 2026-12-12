# @xtandard/permissions

Embeddable permissions service as a library: a typed catalog of roles and assignable permissions in
code, per-subject grants in any storage, synchronous checks with `@xtandard/lib/policy/permix`, an
admin panel, React hooks and auth-library integrations. One npm package with subpath exports
(`src/entry-*.ts`, mapped in `package.json` `exports`). Bun for tooling (the lockfile is Bun 1.4's
format; CI runs 1.4.4); `vp` (vite-plus) for build, test, lint and format. Before committing:
`bun run format` (oxfmt also formats `.md`) and `bun run check` (lint + format check + typecheck,
which also compiles the doc snippets); `bun run test` and `bun run test:bun` are the gate. Run heavy
jobs (full suites, builds, `docs:build`) through `/Users/santi/Projects/xtandard-missions/heavy.sh`.

- Plan, phases and ADR index: `PLAN.md`; decisions: `docs/ADR/` (index: `docs/ADR/README.md`);
  progress: `WORKLOG.md`. `MISSION.md` is the brief — never edit it.
- Mirrors `xtandard-entitlements` (layout, naming, drivers, tooling, docs, site). Record any
  deviation in an ADR.
- The shared infrastructure (storage drivers, hooks, server plumbing, UI shell, build/site tooling,
  workflows) is `@xtandard/kit`; this repo keeps thin wrappers that pass the permissions defaults
  (`xtandard_permissions_kv`, the `perm` key root). Fix shared bugs in the kit, not here.
- **Every `@xtandard/lib` / `permix` import goes through `src/policy.ts`.** Never reimplement
  `defineAuthorization`, `createAbility`, `explain` or the rule helpers.
- `src/catalog.ts` depends only on `src/policy.ts` (browsers / edge import it).
- Grants: one key per (subject, permission), idempotent `grant()`, `grantedBy` is data (ADR 0003).
  Rules are synchronous: the sync ability throws `AsyncRuleError` on a thenable; the engine's async
  `check()`/`can()` await it and allow only on `true` (ADR 0005). An empty subject id is
  `NoSubjectError`, never `""`; `null` is a guest.
- Error classes keep distinct `name`s: the kit maps errors to HTTP by name.
- Bridges (`src/bridges/`, ADR 0011) are `after` hooks with structural types: never import
  `@xtandard/audit` / `@xtandard/webhooks` at runtime. Event names: `permissions.granted`,
  `permissions.revoked`, `permissions.role_changed`.
- New subpath = four edits: `src/entry-*.ts`, `vite.config.ts` entries, `package.json` `exports`,
  `examples/docs-snippets/tsconfig.json` `paths`. Each entry file starts with a `@module <subpath>`
  doc comment (it names its API reference page).
- Tests: `test/*.test.ts` (vitest), `test/*.bun.test.ts` (bun:sqlite), `test/*.test-d.ts` (types).
  Every wrapped driver runs the kit storage conformance (`test/storage-contract.ts`) **and** the grant
  conformance (`test/grant-contract.ts`); live Redis/Mongo/Postgres/MySQL suites skip when
  `REDIS_URL` / `MONGO_URL` / `POSTGRES_URL` / `MYSQL_URL` are unset. `test/consumer/` typechecks
  the BUILT package as a consumer would (`bun run build`, then `bun run test:consumer`; own CI job):
  a root-created engine must pass into `/elysia2`.
- Docs: `README.md` and `docs/*.md` are the source of truth (GitHub and npm render them). Every code
  sample that can compile lives in `examples/docs-snippets/` and is typechecked by the `typecheck`
  script; change the snippet and the doc together.
- Site: `site/` is Astro Starlight via `@xtandard/kit/site` (`site/manifest.ts` maps the Markdown to
  pages; renaming an H2 that a manifest entry splits on needs the entry updated), plus a TypeDoc API
  reference with one module per `exports` entry. `bun run docs:build` must pass (broken links fail
  it). Published by `.github/workflows/pages.yml` to https://me.xantiagoma.com/xtandard-permissions/.
- Brand: `scripts/brand-svg.ts` (SVG masters, needs `hb-view` + Urbanist) and
  `scripts/brand-assets.sh` (rasters) write `docs/assets/`; see `docs/BRAND.md`. Lime on charcoal
  like the family; don't recolour.
- Never name or describe the private app this product was extracted from (code, docs, commits).
