/**
 * Audit bridge (ADR 0011): `auditHooks(audit)` records grants, revokes, role
 * changes and relationship writes into `@xtandard/audit` as
 * `permissions.granted`, `.revoked`, `.role_changed`, `.relationship_written`
 * and `.relationship_deleted`; `PERMISSIONS_AUDIT_ACTIONS` is that catalog for
 * `defineActions(...)`. Structural types, no runtime dependency.
 *
 * @module bridges/audit
 */
export {
  auditHooks,
  PERMISSIONS_AUDIT_ACTIONS,
  PERMISSIONS_SYSTEM_ACTOR,
  permissionsAuditActions,
} from "./bridges/audit.ts";
export type {
  AuditActorLike,
  AuditHooksOptions,
  AuditJsonValue,
  AuditRecorderLike,
  AuditRecordInputLike,
  AuditTargetLike,
  PermissionsAuditAction,
  PermissionsAuditActionSpec,
} from "./bridges/audit.ts";
export type { PermissionsEventName } from "./bridges/events.ts";
