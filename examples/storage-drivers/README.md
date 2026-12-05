# Storage drivers × @xtandard/permissions

One grant scenario over every storage driver that runs without a server. The engine code is
identical every time; only the `storage` argument changes ([`src/demo.ts`](./src/demo.ts)).

| Driver              | Import                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| memory              | `@xtandard/permissions/storage/memory`                                                                             |
| file                | `@xtandard/permissions/storage/file` — one file per key                                                            |
| SQLite              | `@xtandard/permissions/storage/sqlite` (`bun:sqlite`)                                                              |
| libSQL / Turso      | `@xtandard/permissions/storage/libsql` (`file:` URL)                                                               |
| Postgres            | `@xtandard/permissions/storage/postgres` (in-process PGlite here; a `pg` Pool or `connectionString` in production) |
| unstorage           | `@xtandard/permissions/storage/unstorage` (the `fs-lite` driver here; S3, Vercel KV, … alike)                      |
| Redis (`REDIS_URL`) | `@xtandard/permissions/storage/redis`                                                                              |

## The scenario

1. **20 concurrent `grant()`s of the same (subject, permission)** → one stored grant: grants are one
   key per pair, so they stay unique on every driver. Drivers with compare-and-swap report exactly
   one `created: true`; unstorage (no CAS) converges on the same key.
2. The grant reaches the rules (`post:moderate` → publish anyone's post).
3. A stored role, and **temporary access** (`expiresAt`): allowed, then expired once the clock
   passes it.
4. A revoke, and the history, newest first.
5. Persistent drivers: a **second engine** over the same storage reads the role and history back.

## Run it

```bash
bun run examples:storage-drivers --demo          # from the repo root; exits 0
REDIS_URL=redis://localhost:6379 bun run examples:storage-drivers --demo
```

MongoDB, Drizzle (Postgres / MySQL / SQLite) and Cloudflare KV share the same contract — see the
[Storage guide](../../docs/STORAGE.md).
