# Deployment

The shapes, the standalone server and its environment, the CLI, and the checklist to read before
production.

## Shapes

1. **Embedded** (the default) — the engine runs inside your app: checks are an in-process rule
   evaluation over a cached read, writes go to your storage. Mount the admin panel with any adapter
   ([HTTP_API.md](./HTTP_API.md#framework-adapters)). With several replicas, use shared storage with
   compare-and-swap (Postgres, Redis, …) so concurrent grants stay idempotent, and a watchable
   storage (or a short cache TTL) so a grant made on one replica is seen by the others at once
   ([STORAGE.md](./STORAGE.md#watch-and-multiple-instances)).
2. **better-auth** — the plugin mounts `/api/auth/permissions/*` on your auth server; nothing else to
   deploy ([AUTH.md](./AUTH.md#better-auth)).
3. **Standalone** — the Docker image (or `xtandard-permissions serve`) runs the panel and the HTTP API
   against your storage, for teams that operate permissions out of process. Services in other
   languages read the same storage through it.
4. **CLI** — one-shot commands (`check`, `grant`, `revoke`, `list`, `history`, `catalog`) on the same
   storage, for support and CI.

## Standalone / Docker

```sh
docker build -f apps/standalone/Dockerfile -t xtandard-permissions .
docker run -p 3000:3000 \
  -v $PWD/permissions.ts:/app/permissions.ts -e PERMISSIONS_CATALOG=/app/permissions.ts \
  -e STORAGE_DRIVER=postgres -e DATABASE_URL=postgres://… \
  -e AUTH_MODE=basic -e AUTH_USERNAME=ops -e AUTH_PASSWORD_HASH='<scrypt hash>' \
  xtandard-permissions
```

- **The catalog is code**: mount your module (exporting `permissions`, `catalog`, or a default) and
  point `PERMISSIONS_CATALOG` at it. Without one the image serves a bundled example catalog and warns
  — fine for a demo, never for production.
- The image runs on `oven/bun:1.4.4`, executes the library from source and serves the built admin UI.
  It defaults to **`memory`** storage (ephemeral demo mode); set `STORAGE_DRIVER` for real use.
- `/healthcheck` answers `{ ok: true }`; the image's `HEALTHCHECK` uses it.
- Generate a password hash with `hashPassword` from `@xtandard/permissions/auth/basic`.

## CLI

```sh
npx @xtandard/permissions <command> --catalog ./permissions.ts [options]   # or bunx, or the bin
```

| Command                                                                          | What                                                                       |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `serve [--port <n>]`                                                             | the admin panel + HTTP API (the standalone server without Docker)          |
| `check --path <p> [--subject <id>] [--role <r>] [--data '<json>']`               | the decision with reasons; **exit 2 when denied**                          |
| `grant --subject <id> --permission <p> [--reason <text>] [--expires-at <iso>]`   | grant (idempotent)                                                         |
| `revoke --subject <id> --permission <p> [--reason <text>]`                       | revoke (idempotent)                                                        |
| `list [--subject <id>] [--permission <p>] [--include-expired] [--json]`          | grants                                                                     |
| `history [--subject <id>] [--limit <n>] [--cursor <c>] [--json]`                 | history, newest first                                                      |
| `rel write\|delete --object <type:id> --relation <r> --subject <ref> [--reason]` | store / delete a [relationship](./REBAC.md) (idempotent)                   |
| `rel check --subject <ref> --relation <r> --object <type:id>`                    | `{ allowed, path }`; exit 2 when denied                                    |
| `rel list\|objects\|subjects …`, `rel repair`                                    | stored tuples, `listObjects`, `listRelationSubjects`; reverse-index repair |
| `catalog`                                                                        | the catalog as JSON (no storage)                                           |

`check` without `--subject` checks a guest (with `--role` alone: the bare role). CLI writes are
recorded with the actor `cli`.

```sh
# Support: temporary refund rights for one user
xtandard-permissions grant --catalog ./permissions.ts --subject user_42 \
  --permission billing:refund --expires-at 2026-12-31T00:00:00Z --reason "ticket #123"

# CI smoke test against production state (exit 2 when denied)
STORAGE_DRIVER=redis REDIS_URL=redis://… \
  xtandard-permissions check --catalog ./permissions.ts --subject user_42 --path billing.refund
```

## Environment

| Variable                                             | Default                                   | For                                                                          |
| ---------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| `PERMISSIONS_CATALOG`                                | (example in Docker)                       | the catalog module (`--catalog`)                                             |
| `STORAGE_DRIVER`                                     | `file` (CLI), `memory` (Docker)           | `memory` `file` `redis` `postgres` `mongodb` `sqlite` `libsql` (`--storage`) |
| `REDIS_URL`, `STORAGE_PREFIX`                        | prefix `xtandard:permissions`             | redis                                                                        |
| `DATABASE_URL` or `POSTGRES_URL`, `STORAGE_PG_TABLE` | table `xtandard_permissions_kv`           | postgres                                                                     |
| `MONGO_URL`, `MONGO_DB`, `STORAGE_MONGO_COLLECTION`  | `xtandard_permissions` / `permissions_kv` | mongodb                                                                      |
| `STORAGE_FILE_DIR`                                   | `./.permissions/state`                    | file                                                                         |
| `STORAGE_SQLITE_PATH`                                | `./.permissions/state.sqlite`             | sqlite (Bun only)                                                            |
| `LIBSQL_URL`, `LIBSQL_AUTH_TOKEN`                    | `file:./.permissions/state.db`            | libsql                                                                       |
| `PORT`                                               | `3000`                                    | `serve` (`--port`)                                                           |
| `BASE_PATH`                                          | `""`                                      | URL prefix, e.g. `/permissions`                                              |
| `TITLE`, `LOGO_URL`                                  | —                                         | the panel's wordmark and logo                                                |
| `READONLY`                                           | off                                       | `1` / `true`: refuse grants and role changes (423)                           |
| `AUTH_MODE`                                          | `none`                                    | `none` or `basic`                                                            |
| `AUTH_USERNAME`, `AUTH_ROLE`                         | `admin`, `admin`                          | the basic-auth user and its panel role (`viewer`, `manager`, `admin`)        |
| `AUTH_PASSWORD_HASH` / `AUTH_PASSWORD`               | —                                         | scrypt hash (preferred) / plaintext (dev only)                               |

The standalone server's auth is operator accounts (`AUTH_MODE=basic` with the
[operator roles](./AUTHORIZATION.md#operator-roles)). To let your auth library and catalog decide
who manages, mount the panel in your app with `provider` instead.

## Security checklist

- **Authenticate the panel.** `AUTH_MODE=none` (the default) is allow-all: grant / revoke is a
  privilege-escalation tool. Never expose it without auth on a network.
- **Decide who manages.** `managerRoles` (or the provider's `canManage`) is who may grant; reading
  the panel defaults to the same people ([AUTHORIZATION.md](./AUTHORIZATION.md)).
- **Keep the server check authoritative.** Browser checks and `/api/me/check` are for UI only;
  enforce with the engine or a `requirePermission` guard.
- **Use a compare-and-swap driver with several writers** (every driver but unstorage and Cloudflare
  KV), so grants stay idempotent across instances.
- **Record changes.** Wire the [audit bridge](./ECOSYSTEM.md#audit--xtandardpermissionsbridgesaudit):
  who granted what, when and why, outside the permissions store.
- **Mind the clock.** Grant expiry uses the engine's clock; keep server clocks in sync.
