# Bun.serve × @xtandard/permissions

No framework: `Bun.serve` routes, the panel as a passthrough and guards that wrap handlers
([`src/app.ts`](./src/app.ts)).

## What's here

- **`"/permissions/*": panel.fetch`** — `permissionsPanel({ permissions, provider, basePath })` is a
  web-standard handler.
- **`requirePermission(perms, "post.publish", { provider, data })(handler)`** — the handler gets
  `(request, decision)`; `data` reads the post named in the URL.
- **`requirePermission(perms, "billing.refund", { provider })(handler)`** for refunds.
- **`fetch`** — the same routes behind one function, for in-process calls.

## Run it

```bash
bun run examples:bun          # → http://localhost:3000 (panel at /permissions)
bun run examples:bun --demo   # in-process, then once over a real Bun.serve on port 0; exits 0
```

## The demo

[`src/demo.ts`](./src/demo.ts) runs the shared scenario ([`../shared/scenario.ts`](../shared/scenario.ts))
in-process, then checks the ownership rule and the panel through a real `Bun.serve`.
