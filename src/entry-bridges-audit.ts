/**
 * Audit bridge (ADR 0011): `auditHooks(audit)` records grants, revokes and
 * role changes into `@xtandard/audit` as `permissions.granted`,
 * `permissions.revoked` and `permissions.role_changed` — structural types, no
 * runtime dependency.
 *
 * @module bridges/audit
 */
export { auditHooks } from "./bridges/audit.ts";
export type {
  AuditActorLike,
  AuditHooksOptions,
  AuditJsonValue,
  AuditRecorderLike,
  AuditRecordInputLike,
  AuditTargetLike,
} from "./bridges/audit.ts";
export type { PermissionsEventName } from "./bridges/events.ts";
