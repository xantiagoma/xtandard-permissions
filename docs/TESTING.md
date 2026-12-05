# Testing

## Testing your app

`@xtandard/permissions/testing` gives you an engine on in-memory storage with a controllable clock,
so you can cross grant expiries without waiting, and every `after` hook event for assertions:

```ts
import { createTestPermissions } from "@xtandard/permissions/testing";
import { expect, test } from "vitest";
import { permissions } from "../src/permissions";

test("a temporary refund grant expires", async () => {
  const { perms, clock, events } = createTestPermissions({
    catalog: permissions,
    now: "2026-12-01T00:00:00Z",
  });
  await perms.grant({
    subject: "user_1",
    permission: "billing:refund",
    expiresAt: "2026-12-01T01:00:00Z",
  });
  expect(await perms.can("user_1", "billing.refund")).toBe(true);

  clock.advance(2 * 60 * 60 * 1000); // two hours later
  expect(await perms.can("user_1", "billing.refund")).toBe(false);
  expect(events.map((e) => e.type)).toEqual(["grant.created"]);
});
```

- `clock` has `now()`, `set(isoOrMs)`, `advance(ms)` and `iso()`; `createTestClock(start)` builds one
  on its own (pass `clock.now` as `now` to `createPermissions`).
- The check cache is off, so every check sees the latest write.
- Any option of `createPermissions` can be passed — your own `storage` (to test against a real
  driver), `hooks` (they still run), `onHookError`, `readonly`.

### Testing rules without storage

Rules are plain functions of the catalog: build an ability straight from the lib authorization when a
test only cares about a rule.

```ts
const ability = permissions.authorization.createAbility(
  { id: "user_1", role: "member" },
  { permissions: ["post:moderate"] },
);
ability.can("post.publish", post);
```

## Testing this repository

```sh
bun run check      # lint + format check + typecheck (src, tests and the doc snippets)
bun run test       # vitest: unit, conformance, type tests (test/*.test-d.ts)
bun run test:bun   # bun:sqlite driver (test/*.bun.test.ts)
bun run docs:build # the docs site, with the broken-link check
```

- **Conformance** — every wrapped driver runs the kit's storage conformance
  (`test/storage-contract.ts`: exact keys, metacharacters, empty segments, compare-and-swap, watch)
  **and** the grant conformance (`test/grant-contract.ts`: idempotent grants, uniqueness under
  concurrent grants, revoke idempotency, listing, expiry, deleting the granting admin's record).
  Redis runs offline on the kit's fake; Postgres runs in-process on PGlite. Live Redis / MongoDB /
  Postgres / MySQL variants run when `REDIS_URL`, `MONGO_URL`, `POSTGRES_URL`, `MYSQL_URL` are set.
- **Engine and catalog** — `test/engine.test.ts`, `test/catalog.test.ts`: role resolution and
  ordering, reasons, `directGrants`, `asyncRule`, `AsyncRuleError`, expiry, caching and watch
  invalidation, hooks, history paging, readonly.
- **Auth** — the providers, `toKitAuth`, and an end-to-end run of the better-auth plugins against a
  real better-auth instance (`test/better-auth.e2e.test.ts`).
- **Bridges** — `test/bridges.test.ts`: the audit and webhooks events, filters, idempotency keys and
  failure isolation.
- **Docs** — `bun run typecheck` compiles every sample in [`examples/docs-snippets/`](../examples/docs-snippets/).
