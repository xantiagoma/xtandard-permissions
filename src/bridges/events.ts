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

/** A JSON-safe copy (drops `undefined` fields). */
export const toJson = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;
