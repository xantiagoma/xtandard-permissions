/**
 * Audit bridge (ADR 0011): record every committed grant, revoke, role change
 * and relationship write / delete into `@xtandard/audit` (or anything with a
 * compatible `record`) as `permissions.granted`, `permissions.revoked`,
 * `permissions.role_changed`, `permissions.relationship_written` and
 * `permissions.relationship_deleted`.
 *
 * The `audit` parameter is structural ({@link AuditRecorderLike}); this module
 * imports nothing from `@xtandard/audit`, so installing permissions never pulls
 * it in.
 *
 * @example
 * ```ts
 * import { createAudit } from "@xtandard/audit";
 * import { auditHooks } from "@xtandard/permissions/bridges/audit";
 *
 * const audit = createAudit({ storage });
 * const perms = createPermissions({ catalog, storage, hooks: auditHooks(audit, { tenant: "acme" }) });
 * // perms.grant(…) → audit event "permissions.granted"
 * ```
 *
 * @module bridges/audit
 */

import type { AfterEvent, AfterEventType, PermissionsHooks } from "../hooks/contract.ts";
import type { Actor } from "../schema.ts";
import { EVENT_NAMES, toJson } from "./events.ts";

/** A JSON value (structural subset of `@xtandard/audit`'s metadata values). */
export type AuditJsonValue =
  | string
  | number
  | boolean
  | null
  | AuditJsonValue[]
  | { [key: string]: AuditJsonValue };

/** An audit actor (structural subset of `@xtandard/audit`'s `AuditActor`). */
export interface AuditActorLike {
  id: string;
  type?: string;
  name?: string;
  email?: string;
}

/** An audit target (structural subset of `@xtandard/audit`'s `AuditTarget`). */
export interface AuditTargetLike {
  type: string;
  id: string;
  name?: string;
}

/** What the bridge passes to `audit.record` (structural subset of `@xtandard/audit`'s `RecordInput`). */
export interface AuditRecordInputLike {
  tenant?: string;
  action: string;
  occurredAt?: string;
  actor?: AuditActorLike;
  targets?: AuditTargetLike[];
  metadata?: { [key: string]: AuditJsonValue };
  description?: string;
}

/** Anything with an `@xtandard/audit`-compatible `record`. */
export interface AuditRecorderLike {
  record(input: AuditRecordInputLike): unknown;
}

/** Options for {@link auditHooks}. */
export interface AuditHooksOptions {
  /** Tenant for every event, or per event. Omit to use the audit log's ambient context tenant. */
  tenant?: string | ((event: AfterEvent) => string | undefined);
  /** Action prefix. Default `"permissions."` (→ `permissions.granted`). */
  actionPrefix?: string;
  /** Only record these hook event types (default: all). */
  events?: readonly AfterEventType[];
}

const actorOf = (actor: Actor | null): AuditActorLike | undefined => {
  if (!actor) return undefined;
  const out: AuditActorLike = { id: actor.id };
  if (actor.type) out.type = actor.type;
  if (actor.name) out.name = actor.name;
  if (actor.email) out.email = actor.email;
  return out;
};

/** Targets, metadata and a one-line description for an event. */
function describe(event: AfterEvent): {
  targets: AuditTargetLike[];
  metadata: { [key: string]: AuditJsonValue };
  description: string;
} {
  const subject: AuditTargetLike = { type: "subject", id: event.subject };
  switch (event.type) {
    case "grant.created":
    case "grant.revoked": {
      const g = event.grant;
      const created = event.type === "grant.created";
      return {
        targets: [subject, { type: "permission", id: g.permission }],
        metadata: toJson({
          permission: g.permission,
          grantedBy: g.grantedBy,
          grantedAt: g.grantedAt,
          expiresAt: g.expiresAt ?? undefined,
          // A revoke's reason is the revoker's; a grant's is on the grant.
          reason: created ? g.reason : event.type === "grant.revoked" ? event.reason : undefined,
        }),
        description: `${created ? "Granted" : "Revoked"} ${g.permission}`,
      };
    }
    case "role.changed": {
      const { role, previous } = event;
      return {
        targets: role === null ? [subject] : [subject, { type: "role", id: role }],
        metadata: toJson({ role, previous, reason: event.reason }),
        description:
          role === null
            ? `Cleared the stored role${previous ? ` (was ${previous})` : ""}`
            : previous
              ? `Role ${previous} → ${role}`
              : `Role set to ${role}`,
      };
    }
    case "relationship.written":
    case "relationship.deleted": {
      const r = event.relationship;
      const written = event.type === "relationship.written";
      return {
        targets: [subject, { type: "object", id: r.object }],
        metadata: toJson({
          object: r.object,
          relation: r.relation,
          subject: r.subject,
          createdBy: r.createdBy,
          createdAt: r.createdAt,
          reason: written
            ? r.reason
            : event.type === "relationship.deleted"
              ? event.reason
              : undefined,
        }),
        description: `${written ? "Related" : "Unrelated"} ${r.subject} ${written ? "as" : "from"} ${r.object}#${r.relation}`,
      };
    }
  }
}

/**
 * `after` hooks that record permissions changes as audit events
 * (`permissions.granted` / `.revoked` / `.role_changed` /
 * `.relationship_written` / `.relationship_deleted`, the subject and the
 * permission, role or object as targets, a compact metadata summary). Recording errors
 * are isolated by the engine's hook runner (`onHookError`): a failing audit log
 * never undoes a grant.
 */
export function auditHooks(
  audit: AuditRecorderLike,
  options: AuditHooksOptions = {},
): PermissionsHooks {
  const prefix = options.actionPrefix ?? "permissions.";
  const only = options.events ? new Set<AfterEventType>(options.events) : undefined;
  return {
    async after(event) {
      if (only && !only.has(event.type)) return;
      const { targets, metadata, description } = describe(event);
      const input: AuditRecordInputLike = {
        action: `${prefix}${EVENT_NAMES[event.type]}`,
        occurredAt: event.at,
        targets,
        metadata,
        description,
      };
      const tenant = typeof options.tenant === "function" ? options.tenant(event) : options.tenant;
      if (tenant) input.tenant = tenant;
      const actor = actorOf(event.actor);
      if (actor) input.actor = actor;
      await audit.record(input);
    },
  };
}
