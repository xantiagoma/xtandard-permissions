# React

> **Draft — lands with the UI (phase 2c).** This page follows [ADR 0009](./ADR/0009-react.md); the
> component and hook signatures are finalized when the UI merges.
>
> <!-- TODO(lead): typechecked examples (Next.js server component → provider, client fetch), embed props. -->

`@xtandard/permissions/react` gates UI with the **same catalog** the server uses. Because rules are
synchronous code, the browser rebuilds the subject's ability from a small snapshot and evaluates every
check locally — no request per button.

```tsx
// planned API (ADR 0009)
<PermissionsProvider catalog={permissions} snapshot={snapshot}>
  <Can path="post.publish" data={post} fallback={<RequestAccess />}>
    <PublishButton />
  </Can>
</PermissionsProvider>;

const canRefund = useCan("billing.refund");
const ability = useAbility(); // the full Ability, for lists
```

## Snapshots

A snapshot is `{ subject: { id, role }, permissions }` — the effective role and the non-expired,
assignable grants. Produce it on the server and hand it to the provider:

- **Server rendering:** `await perms.snapshot(subject)` (ships now) in a server component or loader;
  pass it as `snapshot`. No client request at all.
- **better-auth:** `auth.api.getPermissions({ headers })` / `authClient.permissions.me()` return
  `{ subject, canManage, snapshot }` (ships now, see [AUTH.md](./AUTH.md#better-auth)).
- **The panel API:** `GET /api/me` (with the server), via `fetchSnapshot`.

## Rules in the browser

- The client is a convenience for UI gating. **The server check is the authority**: always check again
  where the action happens.
- Rules that need app facts get them as `ctx` on the provider, exactly as on the server.
- An [`asyncRule`](./CATALOG.md#asyncrule-the-escape-hatch) path can't be evaluated synchronously in a
  render: the hooks treat it like the synchronous ability does (`AsyncRuleError`). Gate those paths on
  the server.

## Embedding the admin panel

`@xtandard/permissions/react/embed` renders the [admin UI](./UI.md) inside your own app.
