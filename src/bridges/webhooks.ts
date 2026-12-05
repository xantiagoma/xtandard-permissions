/**
 * Webhooks bridge (ADR 0011): publish every committed grant, revoke, role
 * change and relationship write / delete as an outbound webhook through
 * `@xtandard/webhooks` (or anything with a compatible `publish`):
 * `permissions.granted`, `permissions.revoked`, `permissions.role_changed`,
 * `permissions.relationship_written`, `permissions.relationship_deleted`.
 *
 * The `webhooks` parameter is structural ({@link WebhooksPublisherLike}); this
 * module imports nothing from `@xtandard/webhooks`. Register
 * {@link PERMISSIONS_EVENT_TYPES} in the webhooks catalog (it requires known
 * event types by default).
 *
 * @example
 * ```ts
 * import { createWebhooksCore } from "@xtandard/webhooks/core";
 * import { PERMISSIONS_EVENT_TYPES, webhooksHooks } from "@xtandard/permissions/bridges/webhooks";
 *
 * const webhooks = createWebhooksCore({ storage });
 * for (const t of PERMISSIONS_EVENT_TYPES) await webhooks.upsertEventType(t);
 *
 * const perms = createPermissions({
 *   catalog,
 *   storage,
 *   hooks: webhooksHooks(webhooks, { application: "my-app" }),
 * });
 * ```
 *
 * @module bridges/webhooks
 */

import type { AfterEvent, AfterEventType, PermissionsHooks } from "../hooks/contract.ts";
import { EVENT_NAMES, toJson, type PermissionsEventName } from "./events.ts";

/** A JSON value (structural subset of `@xtandard/webhooks`'s payload). */
export type WebhooksJsonValue =
  | string
  | number
  | boolean
  | null
  | WebhooksJsonValue[]
  | { [key: string]: WebhooksJsonValue };

/** What the bridge passes to `webhooks.publish` (structural subset of `@xtandard/webhooks`'s `PublishInput`). */
export interface WebhooksPublishInputLike {
  eventType: string;
  payload: WebhooksJsonValue;
  timestamp?: string;
  idempotencyKey?: string;
}

/** Anything with an `@xtandard/webhooks`-compatible `publish`. */
export interface WebhooksPublisherLike {
  publish(application: string, input: WebhooksPublishInputLike): Promise<unknown>;
}

/** Event types this bridge publishes (for the webhooks catalog: `upsertEventType`). */
export const PERMISSIONS_EVENT_TYPES: ReadonlyArray<{
  name: string;
  description: string;
  groupName: string;
}> = (
  [
    ["granted", "A permission was granted to a subject."],
    ["revoked", "A permission was revoked from a subject."],
    ["role_changed", "A subject's stored role was set, changed or cleared."],
    ["relationship_written", "A relationship (ReBAC tuple) was written."],
    ["relationship_deleted", "A relationship (ReBAC tuple) was deleted."],
  ] satisfies [PermissionsEventName, string][]
).map(([name, description]) => ({
  name: `permissions.${name}`,
  description,
  groupName: "Permissions",
}));

/** Options for {@link webhooksHooks}. */
export interface WebhooksHooksOptions {
  /**
   * The webhooks application to publish to: a fixed key (your app), or one per event (e.g. from
   * the subject's tenant). Required: a subject is a user, not a webhooks consumer.
   */
  application: string | ((event: AfterEvent) => string);
  /** Event type prefix. Default `"permissions."`; change it together with the registered types. */
  eventPrefix?: string;
  /** Only publish these hook event types (default: all). */
  events?: readonly AfterEventType[];
}

/** `@xtandard/webhooks` idempotency keys allow `a-z A-Z 0-9 . _ -`, up to 256 chars. */
const safeKey = (key: string): string => key.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 256);

/** The webhook payload of an event: plain data, the actor reduced to its id. */
function payloadOf(event: AfterEvent): WebhooksJsonValue {
  const actor = event.actor?.id ?? null;
  switch (event.type) {
    case "grant.created":
      return toJson({
        subject: event.subject,
        permission: event.grant.permission,
        grant: event.grant,
        actor,
      });
    case "grant.revoked":
      return toJson({
        subject: event.subject,
        permission: event.grant.permission,
        grant: event.grant,
        actor,
        reason: event.reason,
      });
    case "role.changed":
      return toJson({
        subject: event.subject,
        role: event.role,
        previous: event.previous,
        actor,
        reason: event.reason,
      });
    case "relationship.written":
      return toJson({ subject: event.subject, relationship: event.relationship, actor });
    case "relationship.deleted":
      return toJson({
        subject: event.subject,
        relationship: event.relationship,
        actor,
        reason: event.reason,
      });
  }
}

/** What the idempotency key names besides the event, the subject and the time. */
function changeOf(event: AfterEvent): string {
  switch (event.type) {
    case "grant.created":
    case "grant.revoked":
      return `.${event.grant.permission}`;
    case "relationship.written":
    case "relationship.deleted":
      return `.${event.relationship.object}.${event.relationship.relation}`;
    case "role.changed":
      return "";
  }
}

/**
 * `after` hooks that publish permissions changes as webhooks. The idempotency key names the
 * change (event, subject, permission, commit time), so a re-delivered hook dedupes. Publishing
 * errors are isolated by the engine's hook runner (`onHookError`).
 */
export function webhooksHooks(
  webhooks: WebhooksPublisherLike,
  options: WebhooksHooksOptions,
): PermissionsHooks {
  const prefix = options.eventPrefix ?? "permissions.";
  const only = options.events ? new Set<AfterEventType>(options.events) : undefined;
  const appOf =
    typeof options.application === "function"
      ? options.application
      : () => options.application as string;
  return {
    async after(event) {
      if (only && !only.has(event.type)) return;
      const eventType = `${prefix}${EVENT_NAMES[event.type]}`;
      const what = changeOf(event);
      await webhooks.publish(appOf(event), {
        eventType,
        payload: payloadOf(event),
        timestamp: event.at,
        idempotencyKey: safeKey(`${eventType}.${event.subject}${what}.${event.at}`),
      });
    },
  };
}
