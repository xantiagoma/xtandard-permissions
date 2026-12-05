# Deployment

> **Draft — the standalone server, Docker image and CLI land with the server (phase 2a).** The env
> contract below follows the siblings and is finalized when the server merges.
>
> <!-- TODO(lead): the CLI commands and flags, the Dockerfile path, the env table, a compose example. -->

## Shapes

1. **Embedded** (the default, ships now) — the engine runs inside your app. Checks are an in-process
   rule evaluation over a cached read; writes go to your storage. With several replicas, use shared
   storage (Postgres, Redis, …) with compare-and-swap so concurrent grants stay idempotent, and a
   watchable storage (or a short cache TTL) so a grant made on one replica is seen by the others at
   once ([STORAGE.md](./STORAGE.md#watch-and-multiple-instances)).
2. **better-auth** (ships now) — the plugin mounts `/api/auth/permissions/*` on your auth server; no
   separate deployment ([AUTH.md](./AUTH.md#better-auth)).
3. **Standalone** (planned) — the Docker image serves the admin panel and the HTTP API against your
   storage, for teams that operate permissions out of process or check from other languages
   (`POST /api/me/check`, `GET /api/me`).
4. **CLI** (planned) — `xtandard-permissions serve` is the standalone server without Docker; one-shot
   commands (`check`, `grant`, `revoke`, `list`, `catalog`) operate on the same storage for support
   and CI.

## Configuration (planned)

The catalog is code: the standalone server and the CLI load your `permissions.ts` (a module exporting
the catalog) from `CATALOG_PATH`. Storage, auth and the panel come from the environment, as in the
siblings: a storage driver and its URL (`STORAGE_DRIVER`, `DATABASE_URL`, `REDIS_URL`, `MONGO_URL`,
…), the panel's auth mode, `READONLY`, and the base path.

## Security checklist

- **Authenticate the panel.** Never expose it with no auth on a public network: grant / revoke is a
  privilege escalation tool.
- **Decide who manages.** `managerRoles` (or the provider's `canManage`) is who may grant; reading the
  panel defaults to the same people ([AUTHORIZATION.md](./AUTHORIZATION.md)).
- **Keep the server check authoritative.** Browser checks are for UI only.
- **Use a compare-and-swap driver with several writers** (every driver but unstorage and Cloudflare
  KV), so grants stay idempotent across instances.
- **Record changes.** Wire the [audit bridge](./ECOSYSTEM.md#audit--xtandardpermissionsbridgesaudit):
  who granted what, when and why, outside the permissions store.
- **Mind the clock.** Grant expiry uses the engine's clock (`now`, default `Date.now`); keep server
  clocks in sync.
