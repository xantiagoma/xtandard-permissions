# Elysia 2 × @xtandard/permissions

The [Elysia example](../elysia) on **Elysia 2** (release candidate): `@xtandard/permissions/elysia2`
and `@elysia/eden` ([`src/app.ts`](./src/app.ts)). The one code difference: Elysia 2 takes a route's
hook **before** its handler — `.post(path, { beforeHandle: requirePermission(…) }, handler)`.

## Run it

```bash
bun run examples:elysia2          # → http://localhost:3000 (panel at /permissions)
bun run examples:elysia2 --demo   # in-process via app.handle + an Eden client; exits 0
```

The repo develops on Elysia 1, with Elysia 2 installed as the `elysia-v2` alias. The runner starts
this example with `bun --tsconfig-override=tsconfig.json`, whose `paths` point `elysia` at that
alias for the example **and** the adapter source; `bun run typecheck:examples` checks it the same
way. Copied out, delete [`tsconfig.json`](./tsconfig.json) and `bun install` (the package.json pins
Elysia 2).

## The demo

[`src/demo.ts`](./src/demo.ts) runs the shared scenario ([`../shared/scenario.ts`](../shared/scenario.ts))
through `app.handle`, then grants and checks through the typed Eden client.
