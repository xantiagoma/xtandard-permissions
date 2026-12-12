/**
 * The public event names both bridges use (ADR 0011): the engine's `after` hook types mapped to
 * past-tense names that read well in an audit log and a webhooks catalog.
 *
 * @module
 */

import type { AfterEventType } from "../hooks/contract.ts";

/** A bridged event name (without the `permissions.` prefix). */
export type PermissionsEventName =
  | "granted"
  | "revoked"
  | "role_changed"
  | "relationship_written"
  | "relationship_deleted";

/** `after` hook type → bridged event name. */
export const EVENT_NAMES: Readonly<Record<AfterEventType, PermissionsEventName>> = {
  "grant.created": "granted",
  "grant.revoked": "revoked",
  "role.changed": "role_changed",
  "relationship.written": "relationship_written",
  "relationship.deleted": "relationship_deleted",
};

/** One sentence per bridged event: the webhooks event-type and audit action descriptions. */
export const EVENT_DESCRIPTIONS: Readonly<Record<PermissionsEventName, string>> = {
  granted: "A permission was granted to a subject.",
  revoked: "A permission was revoked from a subject.",
  role_changed: "A subject's stored role was set, changed or cleared.",
  relationship_written: "A relationship (ReBAC tuple) was written.",
  relationship_deleted: "A relationship (ReBAC tuple) was deleted.",
};

/** A JSON-safe copy (drops `undefined` fields). */
export const toJson = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;
