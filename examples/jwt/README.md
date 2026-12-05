# JWT × @xtandard/permissions

JWTs from your identity provider protect the panel and two routes ([`src/app.ts`](./src/app.ts)).

## What's here

- **`jwtProvider({ secret, issuer, audience, cookie: "token" })`** — verifies the
  `Authorization: Bearer` token (or the `token` cookie) with `jose`, and maps `sub` + the `role`
  claim to the subject. An invalid, expired or wrongly signed token is **no session** (`401`), never
  a `500`. For RS256/ES256 tokens pass `jwks` (a URL or an inline key set) instead of `secret`.
- **`toKitAuth(provider, perms, { canRead })`** — the panel's `auth` + `authorization`: managers
  (`admin`) write; `canRead` also lets editors browse. `kit.subject(request)` resolves the
  **effective** role — a stored role (Bruno: editor) wins over the token's claim (member).
- **`requirePermission(perms, path, { provider })`** on `POST /api/posts/:id/publish` and
  `POST /api/refunds`.
- **`GET /dev/token?user=usr_ada`** — dev only: mints a 15-minute token (and sets the cookie), a
  stand-in for your identity provider's login.

## Run it

```bash
bun run examples:jwt          # → http://localhost:3000; open /dev/token?user=usr_ada, then /permissions
bun run examples:jwt --demo   # mints tokens and drives it in-process; exits 0
```

## The demo

[`src/demo.ts`](./src/demo.ts): no token → `401`, a member → `403`, the admin → `200`, an editor
reads but cannot grant; expired, forged and wrong-audience tokens → `401`; the cookie works too; and
the admin's token grants `billing:refund`, which the guarded route then allows.
