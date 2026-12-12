/**
 * Audit bridge (ADR 0011): record every committed grant, revoke, role change
 * and relationship write / delete into `@xtandard/audit` (or anything with a
 * compatible `record`) as `permissions.granted`, `permissions.revoked`,
 * `permissions.role_changed`, `permissions.relationship_written` and
 * `permissions.relationship_deleted`.
 *
 * The `audit` parameter is structural ({@link AuditRecorderLike}); this module
 * imports nothing from `@xtandard/audit`, so installing permissions never pulls
 * it in. {@link PERMISSIONS_AUDIT_ACTIONS} is the bridge's action catalog: spread
 * it into your `defineActions(...)` so a strict audit log accepts these actions.
 *
 * @example
 * ```ts
 * import { createAuditCore, defineActions } from "@xtandard/audit";
 * import { auditHooks, PERMISSIONS_AUDIT_ACTIONS } from "@xtandard/permissions/bridges/audit";
 *
 * const actions = defineActions({ ...myActions, ...PERMISSIONS_AUDIT_ACTIONS });
 * const audit = createAuditCore({ storage, actions });
 * const perms = createPermissions({ catalog, storage, hooks: auditHooks(audit, { tenant: "acme" }) });
 * // perms.grant(…) → audit event "permissions.granted"
 * ```
 *
 * @module bridges/audit
 */

import type { AfterEvent, AfterEventType, PermissionsHooks } from "../hooks/contract.ts";
import type { Actor } from "../schema.ts";
import { EVENT_DESCRIPTIONS, EVENT_NAMES, toJson, type PermissionsEventName } from "./events.ts";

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

/**
 * Anything with an `@xtandard/audit`-compatible `record`; the bridge calls it with an
 * {@link AuditRecordInputLike}. The parameter is typed `never` so a core typed by its action
 * catalog (`createAuditCore({ actions })`, whose `record` only accepts that catalog's actions) is
 * accepted too.
 */
export interface AuditRecorderLike {
  record(input: never): unknown;
}

/**
 * One action in the bridge's catalog: structurally an `@xtandard/audit` `ActionSpec`, so it fits
 * `defineActions(...)` as is. Metadata is untyped (no validator; this module has no runtime
 * dependencies).
 */
export interface PermissionsAuditActionSpec {
  description: string;
  group: string;
  /** The target types the action carries (the subject first). */
  targets: string[];
}

/** An action name this bridge records with a given prefix (default `permissions.`). */
export type PermissionsAuditAction<P extends string = "permissions."> =
  `${P}${PermissionsEventName}`;

const ACTION_TARGETS: Readonly<Record<PermissionsEventName, readonly string[]>> = {
  granted: ["subject", "permission"],
  revoked: ["subject", "permission"],
  role_changed: ["subject", "role"],
  relationship_written: ["subject", "object"],
  relationship_deleted: ["subject", "object"],
};

/**
 * The bridge's action catalog for an `actionPrefix` (pass the same prefix to {@link auditHooks}).
 * Most apps use {@link PERMISSIONS_AUDIT_ACTIONS}, the default-prefix catalog.
 */
export function permissionsAuditActions<P extends string = "permissions.">(
  prefix: P = "permissions." as P,
): { [K in PermissionsAuditAction<P>]: PermissionsAuditActionSpec } {
  const out: Record<string, PermissionsAuditActionSpec> = {};
  for (const name of Object.values(EVENT_NAMES)) {
    out[`${prefix}${name}`] = {
      description: EVENT_DESCRIPTIONS[name],
      group: "Permissions",
      targets: [...ACTION_TARGETS[name]],
    };
  }
  return out as { [K in PermissionsAuditAction<P>]: PermissionsAuditActionSpec };
}

/**
 * Every action {@link auditHooks} records (default prefix), as an `@xtandard/audit` action catalog.
 * With `defineActions`, an audit log is strict about action names: spread this in, or the log
 * rejects the bridge's events.
 *
 * @example
 * ```ts
 * const actions = defineActions({ ...myActions, ...PERMISSIONS_AUDIT_ACTIONS });
 * ```
 */
export const PERMISSIONS_AUDIT_ACTIONS: {
  readonly [K in PermissionsAuditAction]: PermissionsAuditActionSpec;
} = permissionsAuditActions();

/** The actor recorded for changes made without one (system writes, jobs, scripts). */
export const PERMISSIONS_SYSTEM_ACTOR: AuditActorLike = {
  id: "system:permissions",
  type: "system",
  name: "@xtandard/permissions",
};

/** Options for {@link auditHooks}. */
export interface AuditHooksOptions {
  /** Tenant for every event, or per event. Omit to use the audit log's ambient context tenant. */
  tenant?: string | ((event: AfterEvent) => string | undefined);
  /** Action prefix. Default `"permissions."` (→ `permissions.granted`). */
  actionPrefix?: string;
  /** Only record these hook event types (default: all). */
  events?: readonly AfterEventType[];
  /**
   * Actor for changes made without one (system writes, jobs, scripts): `@xtandard/audit` rejects
   * events without an actor. Default {@link PERMISSIONS_SYSTEM_ACTOR}; `false` leaves it out, so
   * the audit log's ambient context actor applies.
   */
  systemActor?: AuditActorLike | false;
  /** @deprecated Since 0.3.1: use `systemActor` (same meaning; `systemActor` wins when both are set). */
  actor?: AuditActorLike;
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
  const systemActor =
    options.systemActor === undefined
      ? (options.actor ?? PERMISSIONS_SYSTEM_ACTOR)
      : options.systemActor;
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
      const actor = actorOf(event.actor) ?? (systemActor ? { ...systemActor } : undefined);
      if (actor) input.actor = actor;
      await audit.record(input as never);
    },
  };
}
