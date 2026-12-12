// ECOSYSTEM: the audit and webhooks bridges.
import { createPermissions } from "@xtandard/permissions";
import {
  auditHooks,
  PERMISSIONS_AUDIT_ACTIONS,
  type AuditRecorderLike,
} from "@xtandard/permissions/bridges/audit";
import {
  PERMISSIONS_EVENT_TYPES,
  webhooksHooks,
  type WebhooksPublisherLike,
} from "@xtandard/permissions/bridges/webhooks";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { permissions } from "./permissions.ts";

// `createAuditCore(...)` / `defineActions(...)` from @xtandard/audit and `createWebhooksCore(...)`
// from @xtandard/webhooks.
declare function defineActions<const T extends Record<string, object>>(actions: T): T;
declare function createAuditCore(options: { actions: object }): AuditRecorderLike;

// A strict audit log knows the bridge's actions next to the app's own.
const actions = defineActions({
  "invoice.paid": { targets: ["invoice"] },
  ...PERMISSIONS_AUDIT_ACTIONS,
});
const audit = createAuditCore({ actions });
declare const webhooks: WebhooksPublisherLike & {
  upsertEventType(input: {
    name: string;
    description: string;
    groupName: string;
  }): Promise<unknown>;
};

// The webhooks catalog only accepts known event types: register ours once.
for (const type of PERMISSIONS_EVENT_TYPES) await webhooks.upsertEventType(type);

export const perms = createPermissions({
  catalog: permissions,
  storage: createMemoryStorage(),
  hooks: [
    auditHooks(audit, { tenant: "acme" }), // actor-less changes: PERMISSIONS_SYSTEM_ACTOR
    webhooksHooks(webhooks, { application: "my-app" }),
  ],
});

await perms.grant({ subject: "user_1", permission: "post:moderate", actor: "admin_1" });
// → audit.record({ action: "permissions.granted", targets: [subject, permission], … })
// → webhooks.publish("my-app", { eventType: "permissions.granted", payload: { subject, permission, grant, actor }, … })
