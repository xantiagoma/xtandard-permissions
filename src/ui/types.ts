/**
 * UI-facing types. Entity shapes are re-exported from the package schema and
 * engine (types only — safe to bundle); the UI adds the wire shapes the panel's
 * JSON API serves (ADR 0008, `GET /api/openapi.json`) and its error type.
 *
 * @module
 */

export type {
  CheckReason,
  CheckResult,
  Grant,
  HistoryEntry,
  HistoryPage,
  HistoryType,
  PermissionsSnapshot,
  Relationship,
  RelationshipPage,
  RoleSource,
  RoleSourceMode,
  SubjectRecord,
} from "../schema.ts";
import type { RoleSource, RoleSourceMode } from "../schema.ts";
export type { RelationTypeView, RelationView } from "../relationships.ts";
import type { RelationTypeView } from "../relationships.ts";
export type { SubjectSummary, SubjectView } from "../engine.ts";
import type { SubjectView } from "../engine.ts";
export type { CheckExplanation } from "../policy.ts";

import { ApiError as KitApiError, type ApiErrorBody, type ShellConfigBase } from "@xtandard/kit/ui";

/**
 * An authorization action of the panel (ADR 0008). The UI hides what
 * `/config.allowed` does not list. Open-ended so a newer server's actions
 * don't break an older bundle.
 */
export type PanelAction =
  | "catalog:read"
  | "subjects:read"
  | "grants:read"
  | "history:read"
  | "check:run"
  | "relationships:read"
  | "grants:write"
  | "roles:write"
  | "relationships:write"
  | (string & {});

/** `GET /config` (and the bootstrap the panel injects into `index.html`). */
export interface PanelConfig extends ShellConfigBase {
  title: string;
  readonly: boolean;
  basePath?: string;
  logoUrl?: string;
  /**
   * Who owns roles: `"external"` (the auth provider) hides every role change. Absent (an older
   * server) = `"stored"`.
   */
  roleSource?: RoleSourceMode;
  /** Whether the request carried an authenticated principal. */
  authenticated?: boolean;
  /** The caller, with its effective catalog role; `null` when not authenticated. */
  principal?: {
    id: string;
    role: string;
    roleSource?: RoleSource;
    name?: string;
    email?: string;
  } | null;
  /**
   * The actions the caller may run (writes are left out of a readonly panel).
   * Absent (the bootstrap before `/config` answers) = everything.
   */
  allowed?: PanelAction[];
}

/** `GET /api/subjects/:id`: the stored view plus the effective role and active permissions. */
export interface SubjectDetail extends SubjectView {
  /** The role checks use; `roleSource` says what decided it. */
  effectiveRole: string;
  /** The non-expired, assignable granted permissions. */
  permissions: string[];
}

/** A role or permission with its label. */
export interface LabeledKey {
  key: string;
  label: string;
  description?: string;
}

/** `GET /api/catalog`. */
export interface CatalogView {
  /** Least → most privileged. */
  roles: LabeledKey[];
  guestRole: string;
  defaultRole: string;
  managerRoles: string[];
  assignable: LabeledKey[];
  directGrants: boolean;
  /** Who owns roles; absent (an older server) = `"stored"`. */
  roleSource?: RoleSourceMode;
  /** Every leaf rule path (`"post.publish"`) of every role, sorted, for the playground. */
  paths: string[];
  /** The relation schema (ReBAC); `null` (or absent, an older server) when there is none. */
  relations?: RelationTypeView[] | null;
}

/** `POST /api/relationships` / `DELETE /api/relationships` body. */
export interface RelationshipBody {
  object: string;
  relation: string;
  subject: string;
  reason?: string;
}

/** `POST /api/relationships/check` result: the decision and the chain of relations. */
export interface RelationCheckResult {
  allowed: boolean;
  path: string[];
}

/** `POST /api/grants` body. */
export interface GrantBody {
  subject: string;
  permission: string;
  reason?: string;
  expiresAt?: string | null;
}

/** `PUT /api/subjects/:id` body. */
export interface SubjectUpdateBody {
  role?: string | null;
  name?: string | null;
  email?: string | null;
  reason?: string;
}

/** `POST /api/check` body: a stored subject, a bare role, both, or neither (a guest). */
export interface CheckBody {
  subject?: string | null;
  role?: string;
  path: string;
  data?: unknown;
}

/** The JSON error body the API answers with (`{ error, code?, errors? }` plus the status). */
export type ApiError = ApiErrorBody;

/** A non-2xx API response, with the real HTTP `status` and the parsed `body`. */
export class PermissionsApiError extends KitApiError {
  override name = "PermissionsApiError";
}

/** A human message for any thrown value (API errors carry the server's message). */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "Something went wrong";
}
