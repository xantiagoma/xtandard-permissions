# Checks

A check answers "may this subject do this?" with a decision that says **why** (ADR 0005). It has two
steps: load the subject's stored role and grants (async, cached), then evaluate the role's rule at
the path (synchronous).

## Three ways to check

```ts
// 1. One check: allowed + reasons.
const decision = await perms.check({ id: "user_1", role: "member" }, "post.publish", post);

// 2. One check, just the boolean.
await perms.can({ id: "user_1", role: "member" }, "post.publish", post);

// 3. Many checks against one loaded snapshot: build the ability once, then everything is synchronous.
const ability = await perms.ability({ id: "user_1", role: "member" });
const publishable = posts.filter((post) => ability.can("post.publish", post));
```

| Call                         | Loads the subject | Evaluates | `asyncRule` paths | Returns                       |
| ---------------------------- | ----------------- | --------- | ----------------- | ----------------------------- |
| `perms.check(s, path, data)` | yes (cached)      | async     | awaited           | `Promise<CheckResult>`        |
| `perms.can(s, path, data)`   | yes (cached)      | async     | awaited           | `Promise<boolean>`            |
| `perms.ability(s)`           | yes (cached)      | —         | —                 | `Promise<PermissionsAbility>` |
| `ability.can(path, data)`    | no                | sync      | throws            | `boolean`                     |
| `ability.check(path, data)`  | no                | sync      | throws            | `CheckResult`                 |
| `ability.checkAsync(…)`      | no                | async     | awaited           | `Promise<CheckResult>`        |

The **engine check** is the convenient, always-correct choice for one decision. The **ability** is
for lists, menus and anything that checks many paths or many rows: one storage read, then plain
function calls. It is a snapshot: a grant made after you built it is not in it.

Paths and data are typed by the catalog's `Definition` on `perms.check`, `perms.can` and
`ability.can`. `ability.check` takes an untyped `string` path (for HTTP input) and never throws on a
bad one.

## Subjects

The first argument is who the check is for:

- an id (`"user_1"`) — the stored role, else `defaultRole`;
- an identity (`{ id, role?, name?, email?, attributes? }`) as an auth provider reports it — the
  stored role wins over `role`; several roles resolve to the most privileged known one
  ([CATALOG.md](./CATALOG.md#the-roles-order-is-a-contract));
- `null` / `undefined` — a guest: the `guestRole`, no grants.

An empty id is never a guest: it throws `NoSubjectError` (a missing session must be `null`, so a bug
can't silently check as somebody). `attributes` reach rules as `user.attributes`.

## The decision

```ts
interface CheckResult {
  allowed: boolean;
  path: string; // "post.publish"
  subject: string | null; // null for a guest
  role: string; // the effective role the rules ran as
  reason: "grant" | "role-rule" | "denied-by-rule" | "rule-threw" | "unknown-path";
  explanation: CheckExplanation; // the lib's explain() of the rule alone
}
```

| `reason`         | `allowed` | When                                                                                                            |
| ---------------- | --------- | --------------------------------------------------------------------------------------------------------------- |
| `grant`          | `true`    | `directGrants` is on and a non-expired grant is named like the path ([CATALOG.md](./CATALOG.md#direct-grants)). |
| `role-rule`      | `true`    | The role's rule returned `true` (a constant or a predicate).                                                    |
| `denied-by-rule` | `false`   | The rule is `false`, or a predicate returned anything but `true`.                                               |
| `rule-threw`     | `false`   | The predicate threw (e.g. on malformed data, or `assertNotNull`). The error is in `explanation.error`.          |
| `unknown-path`   | `false`   | The role has no rule at that path (a typo, or a path from an HTTP body).                                        |

`explanation` is what decided, from `@xtandard/lib/policy`:

```ts
interface CheckExplanation {
  type: "allowed" | "denied" | "unknown_path";
  path: string;
  role: string;
  permissions: readonly string[]; // the grants the rules saw
  decidedBy: "constant" | "predicate" | "threw" | "missing";
  error?: unknown; // when decidedBy is "threw"
}
```

Log it, show it in an admin "why can't they?" screen, or put it in an audit event. The admin panel's
check playground renders exactly this.

## Untyped paths

A path that arrives from outside your code — an HTTP body, a CLI argument — goes through the untyped
forms. They never throw on bad input:

```ts
const result = ability.check(body.path, body.data);
result.reason; // "unknown-path" for a path the role has no rule for

ability.explain({ path: "post.read" }).decidedBy; // "constant"
ability.checkUnknown({ path: body.path, data: body.data }).type; // "allowed" | "denied" | "unknown_path"
```

## `AsyncRuleError`

Rules are synchronous. A rule that returns a Promise would read as "allowed" in a plain boolean
check, so the synchronous ability (`ability.can()`, `ability.check()`, `ability.explain()`) **throws**
`AsyncRuleError` (with the rule's `path`) instead of answering. It is a programming error, not a
decision: fix the rule by loading the data first, or wrap it in
[`asyncRule`](./CATALOG.md#asyncrule-the-escape-hatch) and check it with the engine's `check()` /
`can()` or `ability.checkAsync()`. (Those async forms await any rule — marked or not — and allow
only on `true`, so a Promise resolving to `false` never allows.)

```ts
import { AsyncRuleError } from "@xtandard/permissions";

try {
  ability.check("post.publish", post);
} catch (error) {
  if (error instanceof AsyncRuleError) console.error(`fix the rule at ${error.path}`);
  throw error;
}
```

The synchronous `ability.can()` / `ability.check()` throw it for `asyncRule` paths too: they never
await. With `directGrants`, the rule is still evaluated before the grant is consulted, so a broken
rule surfaces even when a grant would have allowed.

## Expiry

A grant with `expiresAt` stops counting at that instant: checks, `snapshot()` and `list()` ignore it
(`list({ includeExpired: true })` and `getSubject(id, { includeExpired: true })` show it). Expired
grants stay in storage until revoked or re-granted (a re-grant replaces an expired grant and counts
as a new one). Pass `now` to `createPermissions` to control the clock — [TESTING.md](./TESTING.md)
does it for you.

## Caching

The subject's stored record and grants are cached per subject:

- entries live `ttlMs` (default 5 000 ms) and at most `max` subjects (default 10 000) are kept;
- this engine's writes drop the subject's entry immediately;
- when the storage is **watchable** (memory, file, Redis, or any driver through `withWatch`), every
  change it reports drops the entry too, so a grant made by another instance is seen at once.

Without watch, another instance's write is seen within `ttlMs`. `cache: false` reads the storage on
every check; `perms.invalidate(subject?)` drops entries by hand. See
[STORAGE.md](./STORAGE.md#watch-and-multiple-instances).

## Snapshots (client hydration)

`perms.snapshot(subject)` returns what a client needs to rebuild the same ability from the shared
catalog — `{ subject: { id, role }, permissions }` (non-expired, assignable grants, sorted). The React
provider and the better-auth `/permissions/me` endpoint use it; a browser check is a convenience for
UI gating, and **the server check stays the authority** (ADR 0009).
