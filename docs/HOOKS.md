# Hooks

Hooks run around the control-plane writes — grants, revokes, role changes and relationships — with the family's
`before` / `after` contract (`@xtandard/kit/hooks`). Checks never go through hooks.

- **`before`** runs sequentially before the write commits. **Throw to deny**: the error propagates to
  the caller and nothing is written. `HookDeniedError` carries an HTTP status (default 403) for the
  API layer.
- **`after`** runs once the write and its history entry are committed, for side effects: audit,
  webhooks, notifications, cache busting elsewhere. Errors are isolated and reported to
  `onHookError` (default: a prefixed `console.warn`); they never undo the write.

No-ops fire nothing: re-granting an active grant, revoking a missing one, setting the role a subject
already has.

```ts
import { createPermissions, HookDeniedError, type PermissionsHooks } from "@xtandard/permissions";
import { createLogHook } from "@xtandard/permissions/hooks/log";

const policy: PermissionsHooks = {
  before(event) {
    // Nobody grants themselves anything.
    if (event.type === "grant.create" && event.actor?.id === event.subject) {
      throw new HookDeniedError("You can't grant yourself a permission.");
    }
    // Refunds are granted temporarily only.
    if (
      event.type === "grant.create" &&
      event.grant.permission === "billing:refund" &&
      !event.grant.expiresAt
    ) {
      throw new HookDeniedError("billing:refund needs an expiry.", { status: 422 });
    }
  },
  async after(event) {
    if (event.type === "grant.created") {
      await notify(event.subject, `You can now ${event.grant.permission}.`);
    }
  },
};

export const perms = createPermissions({
  catalog: permissions,
  storage,
  hooks: [policy, createLogHook({ json: true })],
  onHookError: (error, event) => console.error("after hook failed", event.type, error),
});
```

`hooks` takes one hook or an array; each hook implements `before`, `after` or both.

## Events

| `before`              | `after`                | Fields                                                                                     |
| --------------------- | ---------------------- | ------------------------------------------------------------------------------------------ |
| `grant.create`        | `grant.created`        | `subject`, `grant` (the full `Grant` about to be / that was written), `actor`              |
| `grant.revoke`        | `grant.revoked`        | `subject`, `grant` (the grant being removed), `actor`, `reason?`                           |
| `role.set`            | `role.changed`         | `subject`, `role` (new; `null` clears it), `previous`, `actor`, `reason?`; after: `record` |
| `relationship.write`  | `relationship.written` | `subject` (the tuple's), `relationship`, `actor` ([ReBAC](./REBAC.md))                     |
| `relationship.delete` | `relationship.deleted` | `subject`, `relationship`, `actor`, `reason?`                                              |

Every `after` event also carries `at` (the commit time, ISO-8601). `actor` is the normalized
`{ id, type?, name?, email? }` (a string actor becomes `{ id }`), or `null` for a system write.

`upsertSubject()` (display fields only) fires no hooks.

## Ordering and failure

1. Input is validated (`ValidationError`, `UnknownPermissionError`, `UnknownRoleError`,
   `NoSubjectError`, `ReadonlyError`) — before any hook.
2. `before` hooks run in order; the first throw denies.
3. The write commits; the subject's cache entry is dropped; the history entry is appended.
4. `after` hooks run in order; each error goes to `onHookError`.

With a compare-and-swap driver, a write that loses a race re-reads and retries, so a `before` hook
can run more than once for one call (and not at all if the retry finds the grant already exists).
Keep `before` hooks free of side effects.

## Bundled hooks

- `@xtandard/permissions/hooks/log` — `createLogHook({ json?, includeBefore?, log?, format? })` logs
  each event (`[@xtandard/permissions] after grant.created user_1 {…}`, or one JSON object per line).
  A pure observer: it never denies.
- `@xtandard/permissions/bridges/audit` — `auditHooks(audit)` records each change in
  `@xtandard/audit`.
- `@xtandard/permissions/bridges/webhooks` — `webhooksHooks(webhooks, { application })` publishes
  each change through `@xtandard/webhooks`.

The bridges are described in [ECOSYSTEM.md](./ECOSYSTEM.md).
