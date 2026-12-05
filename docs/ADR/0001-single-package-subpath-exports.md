# ADR 0001 — Single package with subpath exports

**Status:** Accepted (mirrors `@xtandard/flags`, `@xtandard/webhooks` and `@xtandard/entitlements` ADR 0001)

## Context

`@xtandard/permissions` ships a catalog DSL, an engine, ten storage drivers, auth providers
(better-auth, session getter, JWT), a better-auth server and client plugin, framework adapters, React
hooks and embeds, a bundled admin SPA, bridges, a CLI and test helpers. Many of these pull optional
peers (`pg`, `redis`, `mongodb`, `drizzle-orm`, `better-auth`, `jose`, `react`, frameworks).

## Decision

One npm package with explicit subpath exports mapping to thin `src/entry-*.ts` entrypoints, built by
vite-plus (`vp pack`, through `@xtandard/kit/build`) into dual ESM/CJS with `.d.mts`/`.d.cts`. A new
subpath is four edits: `src/entry-*.ts`, `vite.config.ts` entries, `package.json` `exports`,
`examples/tsconfig.json` `paths`. Each entry starts with a `@module <subpath>` doc comment.

`@xtandard/permissions/catalog` depends only on `@xtandard/lib/policy*` (and its `permix` peer), so
browsers and edge runtimes can import the same catalog the server uses.

## Consequences

- One version, one release pipeline, one README, one docs site.
- Missing optional peers fail with the kit's actionable `requirePeer` message.
- `publint` and `npm pack --dry-run` guard the exports map in CI.
