/**
 * Webhooks bridge (ADR 0011): `webhooksHooks(webhooks, { application })`
 * publishes grants, revokes and role changes through `@xtandard/webhooks` as
 * `permissions.granted`, `permissions.revoked` and `permissions.role_changed`
 * — structural types, no runtime dependency.
 *
 * @module bridges/webhooks
 */
export { PERMISSIONS_EVENT_TYPES, webhooksHooks } from "./bridges/webhooks.ts";
export type {
  WebhooksHooksOptions,
  WebhooksJsonValue,
  WebhooksPublisherLike,
  WebhooksPublishInputLike,
} from "./bridges/webhooks.ts";
export type { PermissionsEventName } from "./bridges/events.ts";
