# Ecosystem

`@xtandard/permissions` works on its own. Next to its siblings it answers one question —
**who may do what** — and hands the rest to them (ADR 0011).

## Entitlements vs permissions

Both gate features; they decide different things:

|                | `@xtandard/entitlements`                       | `@xtandard/permissions`                                |
| -------------- | ---------------------------------------------- | ------------------------------------------------------ |
| Question       | Does the **customer's plan** include this?     | May **this person** do this, to **this resource**?     |
| Depends on     | the plan, add-ons, usage, limits               | the role, grants, the resource's data                  |
| Changed by     | billing (a purchase, a cancel, a trial ending) | an admin (grant, revoke, set role) or the auth library |
| Typical denial | "Upgrade to Pro" (402)                         | "Ask an admin" (403)                                   |
| Scope          | an organization / customer                     | a user (subject)                                       |

Most real gates need both: _the plan includes PDF export **and** this user may export reports_.
Combine them by loading the entitlement decision first and passing it to the permission rules as
`ctx` — the rules stay synchronous and the decision stays in one place:

```ts
interface Ctx {
  plan: { pdfExport: boolean };
}

const catalog = definePermissions<{ report: ["view", "exportPdf"] }, Ctx>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["report:export"],
  rules: {
    guest: () => ({ report: { view: false, exportPdf: false } }),
    member: ({ permissions, ctx }, { hasPermission }) => ({
      report: {
        view: true,
        exportPdf: ctx.plan.pdfExport && hasPermission(permissions, "report:export"),
      },
    }),
    admin: ({ ctx }) => ({ report: { view: true, exportPdf: ctx.plan.pdfExport } }),
  },
});

const perms = createPermissions({ catalog, storage });

// `ent` is an @xtandard/entitlements engine (createEntitlements(...)).
const pdfExport = (await ent.check(org.id, "export_pdf")).allowed;
const ability = await perms.ability(
  { id: "user_1", role: "admin" },
  { ctx: { plan: { pdfExport } } },
);
ability.can("report.exportPdf"); // the plan pays for it AND the role allows it
```

If the entitlement says no, answer with the entitlement's denial (it knows which plan would help); if
the permission says no, answer 403. Don't store plan facts as grants: they change with billing, not
with an admin's decision.

## Audit — `@xtandard/permissions/bridges/audit`

`auditHooks(audit, options?)` returns `after` hooks that call `audit.record(...)` for every committed
grant, revoke and role change.

```ts
import { createAuditCore, defineActions } from "@xtandard/audit";
import { auditHooks, PERMISSIONS_AUDIT_ACTIONS } from "@xtandard/permissions/bridges/audit";

const actions = defineActions({ ...myActions, ...PERMISSIONS_AUDIT_ACTIONS });
const audit = createAuditCore({ storage, actions });
const perms = createPermissions({
  catalog,
  storage,
  hooks: auditHooks(audit, { tenant: "acme" }),
});

await perms.grant({ subject: "user_1", permission: "post:moderate", actor: "admin_1" });
// → audit.record({ tenant: "acme", action: "permissions.granted", actor: { id: "admin_1" }, targets: [subject, permission], … })
```

| Hook event             | Audit action                       | Targets                                 | Metadata                                                            |
| ---------------------- | ---------------------------------- | --------------------------------------- | ------------------------------------------------------------------- |
| `grant.created`        | `permissions.granted`              | `subject`, `permission`                 | `permission`, `grantedBy`, `grantedAt`, `expiresAt`, `reason`       |
| `grant.revoked`        | `permissions.revoked`              | `subject`, `permission`                 | the same; `reason` is the revoker's                                 |
| `role.changed`         | `permissions.role_changed`         | `subject`, `role` (absent when cleared) | `role`, `previous`, `reason`                                        |
| `relationship.written` | `permissions.relationship_written` | `subject`, `object`                     | `object`, `relation`, `subject`, `createdBy`, `createdAt`, `reason` |
| `relationship.deleted` | `permissions.relationship_deleted` | `subject`, `object`                     | the same; `reason` is the deleter's                                 |

Each record carries `occurredAt` (the commit time), the `actor` (`{ id, type?, name?, email? }`; the
system actor when the change had none) and a one-line `description` ("Granted post:moderate",
"Role member → admin", "Cleared the stored role (was admin)").

| Option         | Default                    | Description                                                                     |
| -------------- | -------------------------- | ------------------------------------------------------------------------------- |
| `tenant`       | ambient context            | A tenant for every event, or `(event) => tenant`.                               |
| `systemActor`  | `PERMISSIONS_SYSTEM_ACTOR` | The actor for changes made without one; `false` leaves it to the audit context. |
| `actionPrefix` | `"permissions."`           | Prefix of the audit action.                                                     |
| `events`       | all                        | Only these hook event types.                                                    |

### The action catalog

An audit log built with `defineActions(...)` only accepts the actions in its catalog. Spread
`PERMISSIONS_AUDIT_ACTIONS` into yours, so the bridge's five actions are known (with a description,
the `Permissions` group and their target types) and typed next to your own:

```ts
const actions = defineActions({ ...myActions, ...PERMISSIONS_AUDIT_ACTIONS });
```

With a custom `actionPrefix`, use `permissionsAuditActions(prefix)` with the same prefix:
`defineActions({ ...myActions, ...permissionsAuditActions("acl.") })` next to
`auditHooks(audit, { actionPrefix: "acl." })`.

`@xtandard/audit` requires an actor on every event. A change made without one (a script, a
migration, `grant({ subject, permission })` with no `actor`) is recorded with
`PERMISSIONS_SYSTEM_ACTOR` (`{ id: "system:permissions", type: "system", name: "@xtandard/permissions" }`),
or the `systemActor` you pass. Inside an audit context (`runWithAuditContext`, the framework
middleware) whose actor should win, pass `systemActor: false`.

`auditHooks` takes the core or a buffered `createRecorder(core)` (whose `record` returns nothing),
typed by a catalog or not, as is: no adapter, no cast.

## Webhooks — `@xtandard/permissions/bridges/webhooks`

`webhooksHooks(webhooks, { application })` returns `after` hooks that call
`webhooks.publish(application, { eventType, payload, timestamp, idempotencyKey })`.

```ts
import { createWebhooksCore } from "@xtandard/webhooks/core";
import { PERMISSIONS_EVENT_TYPES, webhooksHooks } from "@xtandard/permissions/bridges/webhooks";

const webhooks = createWebhooksCore({ storage });
// The webhooks catalog only accepts known event types: register ours once.
for (const type of PERMISSIONS_EVENT_TYPES) await webhooks.upsertEventType(type);

const perms = createPermissions({
  catalog,
  storage,
  hooks: webhooksHooks(webhooks, { application: "my-app" }),
});
```

| Event type                         | Payload                                                                |
| ---------------------------------- | ---------------------------------------------------------------------- |
| `permissions.granted`              | `{ subject, permission, grant, actor }`                                |
| `permissions.revoked`              | `{ subject, permission, grant, actor, reason? }`                       |
| `permissions.role_changed`         | `{ subject, role, previous, actor, reason? }` (`role: null` = cleared) |
| `permissions.relationship_written` | `{ subject, relationship, actor }`                                     |
| `permissions.relationship_deleted` | `{ subject, relationship, actor, reason? }`                            |

`actor` is the actor's id (or `null`). The idempotency key names the change — event, subject,
permission and commit time — so a re-delivered hook dedupes.

| Option        | Default          | Description                                                                   |
| ------------- | ---------------- | ----------------------------------------------------------------------------- |
| `application` | required         | The webhooks application: a fixed key, or `(event) => key` (e.g. per tenant). |
| `eventPrefix` | `"permissions."` | Prefix of the event type; change it together with the registered types.       |
| `events`      | all              | Only these hook event types.                                                  |

Unlike the entitlements bridge (whose application defaults to the customer), `application` is
required: a subject is a user, not a webhooks consumer.

## How the bridges are built

Both bridges are **structurally typed**: they import nothing from `@xtandard/audit` or
`@xtandard/webhooks`, so installing permissions never pulls them in, and any object with a compatible
`record` / `publish` works (`AuditRecorderLike`, `WebhooksPublisherLike`). They are ordinary `after`
hooks: combine them with your own in the `hooks` array, and a failing audit log or webhooks store is
reported to `onHookError` without undoing the grant.

## Authorizing other xtandard panels

The flags, webhooks, audit and entitlements panels ask an `AuthorizationProvider` before every
action. A host can answer those questions with its permissions catalog — one place for "who may
manage webhooks endpoints" — through `permissionsAuthorization(perms, map)`, which maps each panel
action to a permission path. See [AUTHORIZATION.md](./AUTHORIZATION.md#authorizing-other-xtandard-panels).
