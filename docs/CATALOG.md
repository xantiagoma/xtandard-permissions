# The catalog

`definePermissions()` declares everything that is code: the roles, the permissions an admin can
assign, the rules each role runs, and the labels the admin panel shows (ADR 0002). It wraps
`defineAuthorization` from `@xtandard/lib/policy/permix`, which owns role parsing, the assignable
list, the rule helpers, abilities and `explain()`; the catalog adds what the product needs on top.

```ts
import { definePermissions } from "@xtandard/permissions/catalog";

export const permissions = definePermissions<Definition, Ctx>()({
  roles: ["guest", "member", "editor", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  managerRoles: ["admin"],
  assignable: ["post:moderate", "billing:refund"],
  labels: { roles: { admin: "Administrator" }, permissions: { "post:moderate": "Moderate posts" } },
  directGrants: false,
  rules: { guest: …, member: …, editor: …, admin: … },
});
```

The call is curried: the permix `Definition` and the optional rule context type `Ctx` go in the first
call, and the role and permission unions are inferred from the second. Import it from
`@xtandard/permissions/catalog` (it depends only on the rules engine, so browsers and edge runtimes
can load it) or from the root.

## Options

| Option         | Required | What it is                                                                                                            |
| -------------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `roles`        | ✓        | Every role, ordered **least → most privileged**. The role type comes from it.                                         |
| `guestRole`    | ✓        | The role of a check without a subject (`null` / `undefined`). Never stored, never assignable.                         |
| `defaultRole`  | ✓        | The role of a signed-in subject whose role is missing or unknown. Pick the least privileged signed-in role.           |
| `assignable`   | ✓        | The permissions an admin can grant one subject. The permission type comes from it; `[]` is fine.                      |
| `rules`        | ✓        | One function per role returning that role's permix rules tree.                                                        |
| `managerRoles` |          | Roles that may grant, revoke and set roles by default. Default: the most privileged role. Never the guest role.       |
| `labels`       |          | `{ roles, permissions }` — a string or `{ label, description }` per key, for the panel. Missing keys show the key.    |
| `directGrants` |          | `true`: a grant whose name equals the checked path allows it outright. Default `false` (see [below](#direct-grants)). |

`definePermissions` throws at startup when `guestRole`, `defaultRole` or a `managerRoles` entry is not
in `roles`, a role has no rules, or the guest role is a manager role.

## The roles order is a contract

`roles` is ordered from least to most privileged, and that order is used, not just displayed:

- **Several roles → one.** An auth provider may report more than one role (`["editor", "admin"]`,
  or better-auth's `"admin,user"`). The effective role is the **most privileged known one**; unknown
  roles and the guest role are ignored; none known → `defaultRole`. (`catalog.effectiveRole(raw)`.)
- **The default manager** is the last role when you don't set `managerRoles`.

Reordering `roles` therefore changes who resolves to what. Add a role at the position that matches
its privilege, not at the end.

### Role resolution

The effective role of a subject depends on who owns roles, the engine's `roleSource` (ADR 0014):

| Step | `roleSource: "stored"` (default)       | `roleSource: "external"`        | Reported as  |
| ---- | -------------------------------------- | ------------------------------- | ------------ |
| 1    | the role stored with `perms.setRole()` | — (stored roles are ignored)    | `"stored"`   |
| 2    | the role the identity carries          | the role the identity carries   | `"provider"` |
| 3    | else `lookupSubject(id)`'s role        | else `lookupSubject(id)`'s role | `"provider"` |
| 4    | else `defaultRole`                     | else `defaultRole`              | `"default"`  |

Steps 2–3 go through the rule above (several roles → the most privileged known one; none known →
step 4). The lookup runs only when the identity has no `role` key (a bare id, or `{ id }`); `role:
null` means "the provider says none". A request without a subject is the `guestRole` (no
`roleSource`). The guest role can't be stored for a subject (`UnknownRoleError`), and with
`roleSource: "external"` no role can (`ExternalRolesError`). See
[AUTH.md](./AUTH.md#who-owns-roles) for wiring `lookupSubject` to your auth library.

## Assignable permissions

`assignable` is a closed list. `grant()` and `revoke()` refuse anything else with
`UnknownPermissionError`, so a typo can't create a grant nobody reads. Name them however you like;
`resource:verb` keeps them visually apart from check paths (`resource.verb`).

A grant reaches a decision only through a rule:

```ts
member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => ({
  post: {
    read: true,
    publish: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () =>
      hasPermission(permissions, "post:moderate"),
    ),
  },
}),
```

`permissions` is the subject's **non-expired** grants that are in `assignable` (a grant whose name was
later removed from the catalog is kept in storage but ignored). Guests have none.

## Rules

Each role's function receives the rule context and the helpers, and returns a permix rules tree with a
value for every action of the `Definition`:

```ts
(context, helpers) => Rules<Definition>;

context = {
  user, // { id, role, name?, email?, attributes? } — undefined for the guest role
  role, // the effective role
  permissions, // ReadonlySet of granted assignable permissions
  ctx, // what you pass to the check (see "Context" below)
};
```

A leaf is a constant (`true` / `false`) or a predicate over the checked data. An action declared with
`required: true` (`{ name: "publish"; type: Post; required: true }`) must be a predicate, and every
check of it passes the data.

The helpers are the synchronous combinators of `@xtandard/lib/policy`:

| Helper                                     | Meaning                                                           |
| ------------------------------------------ | ----------------------------------------------------------------- |
| `and`, `or`, `not`, `none`, `xor`          | Combine rules (constants or predicates); short-circuit.           |
| `atLeast(n, …)`, `atMost(n, …)`, `exactly` | Counting combinators.                                             |
| `when(cond, rule)`, `unless(cond, rule)`   | Conditional rules.                                                |
| `fieldEquals(value, { field })`            | `data[field] === value`; `null` / `undefined` never match.        |
| `within(ms, { field? })`                   | `data[field]` (default `createdAt`) is at most `ms` before now.   |
| `hasRole(user, role \| roles)`             | The user has the role.                                            |
| `hasPermission(permissions, p)`            | The permission is in the set.                                     |
| `hasAssignedPermission(permissions, p)`    | The same over a set or an array.                                  |
| `assertNotNull(value)`                     | Throws on `null` / `undefined` — the check denies (`rule-threw`). |
| `asyncRule(fn)`                            | The escape hatch below.                                           |

A rule that **throws** denies (`reason: "rule-threw"`); only `true` allows.

### Rules are synchronous

The engine evaluates rules synchronously so that a decision is pure code over loaded facts: cheap,
deterministic, and identical in the browser (ADR 0005). Load what a rule needs **before** the check
and pass it as the checked data or as `ctx`. A rule that returns a Promise is a type error in the
rules tree. If one slips through at runtime, a Promise is never read as "allowed": the synchronous
ability (`ability.can()` / `ability.check()`, and the browser) **throws `AsyncRuleError`** for that
path, and the engine's async `check()` / `can()` await it and allow only on `true`.

### Context

Declare a context type to give rules app facts that aren't about the subject — a feature flag, the
organization's plan, a tenant setting:

```ts
interface Ctx {
  plan: { pdfExport: boolean };
}

const catalog = definePermissions<{ report: ["view", "exportPdf"] }, Ctx>()({
  // …
  rules: {
    member: ({ permissions, ctx }, { hasPermission }) => ({
      report: {
        view: true,
        exportPdf: ctx.plan.pdfExport && hasPermission(permissions, "report:export"),
      },
    }),
    // …
  },
});

await perms.can("user_1", "report.view", undefined, { ctx: { plan: { pdfExport } } });
```

When the context type doesn't include `undefined`, every check must pass it (the compiler enforces
it). [ECOSYSTEM.md](./ECOSYSTEM.md#entitlements-vs-permissions) combines this with
`@xtandard/entitlements`.

### `asyncRule`: the escape hatch

Sometimes a rule genuinely needs I/O per resource (a collaborator table, an external policy). Wrap it
in `asyncRule`:

```ts
member: ({ user }, { asyncRule }) => ({
  doc: {
    // Evaluated by the engine's check() / can() / ability.checkAsync() only.
    edit: asyncRule(
      async (doc: Doc) => doc.ownerId === user!.id || (await db.isCollaborator(user!.id, doc.id)),
    ),
  },
}),
```

- The engine's `check()` and `can()` await it, and so does `ability.checkAsync()`.
- The synchronous `ability.can()` / `ability.check()` **throw `AsyncRuleError`** for that path
  instead of guessing — and so does anything that evaluates rules synchronously, like the React hooks
  in the browser.
- Each check of the path runs the query. Prefer loading the data first; reach for `asyncRule` when you
  can't.

## Direct grants

By default a grant does nothing on its own: rules decide, and `hasPermission` is how a grant enters a
rule. With `directGrants: true`, a non-expired grant **whose name equals the checked path** allows the
check outright, with `reason: "grant"`:

```ts
definePermissions<{ report: ["export", "view"] }>()({
  roles: ["guest", "member"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["report.export"], // names are paths
  directGrants: true,
  rules: {
    guest: () => ({ report: { export: false, view: false } }),
    member: () => ({ report: { export: false, view: true } }),
  },
});
// grant(user, "report.export") → can(user, "report.export") is true, reason "grant"
```

Use it for catalogs where "an admin ticks a box per path" is the whole model. The rule is still
evaluated first, so a broken rule still surfaces as `AsyncRuleError`; guests never match a grant.

## Labels

`labels.roles` and `labels.permissions` feed the admin panel and the catalog API. A value is a string
or `{ label, description }`; a missing entry shows the key. `catalog.labels` holds the normalized
`{ label, description? }` for every role and permission.

## Using an existing `defineAuthorization`

If you already have a `@xtandard/lib/policy/permix` authorization, wrap it instead of redeclaring it:

```ts
import { fromAuthorization } from "@xtandard/permissions/catalog";

export const permissions = fromAuthorization(authorization, { managerRoles: ["admin"] });
```

Its rules are re-bound to the engine's subject (`{ id, role, name?, email?, attributes? }`): rules
that read other user fields must move them into `attributes` (the auth provider sets them) or `ctx`.

## The catalog object

`definePermissions` returns a frozen `PermissionsCatalog`: `roles`, `guestRole`, `defaultRole`,
`assignable`, `managerRoles`, `labels`, `directGrants`, the wrapped lib `authorization`, and helpers
`isRole`, `isAssignable`, `isManagerRole`, `parseRole` and `effectiveRole`. The type helpers
`RoleOf<typeof catalog>`, `PermissionOf<…>`, `DefinitionOf<…>` and `CtxOf<…>` extract its unions.
