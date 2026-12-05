/**
 * The data model (what is stored and what checks return) and the valibot
 * schemas of the engine's write inputs. The engine validates every write with
 * them, and the HTTP layer reuses them for request bodies.
 *
 * @module schema
 */

import type { Actor } from "@xtandard/kit/util";
import * as v from "valibot";
import type { CheckExplanation } from "./policy.ts";

export type { Actor };

// ─── Stored ─────────────────────────────────────────────────────────────────────────────────

/** A permission granted to one subject. Stored at `perm/grants/{subject}/{permission}`. */
export interface Grant<P extends string = string> {
  /** The subject id. */
  subject: string;
  /** The permission (one of the catalog's `assignable`). */
  permission: P;
  /** The actor id that granted it: plain data, never a reference (ADR 0003). */
  grantedBy: string | null;
  /** ISO-8601. */
  grantedAt: string;
  /** Why it was granted. */
  reason?: string;
  /** ISO-8601; the grant stops counting at this instant. `null` / absent: never expires. */
  expiresAt?: string | null;
}

/** Optional per-subject data. Stored at `perm/subjects/{subject}`. */
export interface SubjectRecord {
  id: string;
  /** A stored role assignment; when absent, the auth provider's role (or `defaultRole`) applies. */
  role?: string;
  name?: string;
  email?: string;
  /** ISO-8601. */
  updatedAt: string;
}

/**
 * A stored relationship (ReBAC tuple, ADR 0013): `subject` has `relation` on `object`. Stored at
 * `perm/rel/{objectType}/{objectId}/{relation}/{subject}`, plus a reverse key for listing.
 */
export interface Relationship {
  /** The object: `"doc:1"`. */
  object: string;
  /** A relation of the object's type: `"viewer"`. */
  relation: string;
  /** Who: `"user:ana"`, a userset `"group:eng#member"`, or a wildcard `"user:*"`. */
  subject: string;
  /** The actor id that wrote it: plain data, never a reference (ADR 0003). */
  createdBy: string | null;
  /** ISO-8601. */
  createdAt: string;
  /** Why it was written. */
  reason?: string;
}

/** The kinds of {@link HistoryEntry}. */
export type HistoryType = "grant" | "revoke" | "role" | "relate" | "unrelate";

/**
 * One append-only history entry. Stored at `perm/history/{subject}/{at}-{id}`; for `relate` /
 * `unrelate` the subject is the tuple's subject reference (`user:ana`, `group:eng#member`).
 */
export interface HistoryEntry {
  id: string;
  type: HistoryType;
  subject: string;
  /** For `relate` / `unrelate`: the tuple's object. */
  object?: string;
  /** For `relate` / `unrelate`: the tuple's relation. */
  relation?: string;
  /** For `grant` / `revoke`. */
  permission?: string;
  /** For `role`: the new role, `null` when the assignment was cleared. */
  role?: string | null;
  /** For `role`: the role before the change (`null`: none was stored). */
  previousRole?: string | null;
  /** For `grant`: the expiry the grant was created with. */
  expiresAt?: string | null;
  /** The actor id. */
  actor: string | null;
  reason?: string;
  /** ISO-8601. */
  at: string;
}

// ─── Decisions ──────────────────────────────────────────────────────────────────────────────

/**
 * Why a check came out the way it did (ADR 0005):
 *
 * - `grant`: `directGrants` is on and a non-expired grant named like the path allowed it;
 * - `role-rule`: the role's rule allowed it;
 * - `denied-by-rule`: the role's rule denied it (a `false` constant or a predicate that did not
 *   return `true`);
 * - `rule-threw`: the rule threw (denied);
 * - `unknown-path`: the role has no rule at that path (denied).
 */
export type CheckReason = "grant" | "role-rule" | "denied-by-rule" | "rule-threw" | "unknown-path";

/** The outcome of `check()`. */
export interface CheckResult<R extends string = string, P extends string = string> {
  allowed: boolean;
  /** The permix path, e.g. `"post.publish"`. */
  path: string;
  /** The subject id, `null` for a guest. */
  subject: string | null;
  /** The effective role the rules ran as. */
  role: R;
  /** Which source decided {@link role} (absent for a guest). See {@link RoleSource}. */
  roleSource?: RoleSource;
  reason: CheckReason;
  /** The lib's `explain()` detail of the rule alone (role, permissions seen, what decided). */
  explanation: CheckExplanation<R, P>;
}

/**
 * Who owns role assignments (the engine's `roleSource` option, ADR 0014). `"stored"` (default): a
 * role set with `setRole()` wins over the auth provider's. `"external"`: the auth provider owns
 * roles; stored roles are ignored and `setRole()` throws `ExternalRolesError`.
 */
export type RoleSourceMode = "stored" | "external";

/**
 * Which source decided a subject's effective role: a stored assignment (`"stored"`), the auth
 * provider's role — passed with the identity or from `lookupSubject` (`"provider"`), or the
 * catalog's `defaultRole` because neither gave a known role (`"default"`).
 */
export type RoleSource = "stored" | "provider" | "default";

/** The serializable state a client needs to rebuild a subject's ability (React, SSR). */
export interface PermissionsSnapshot<R extends string = string, P extends string = string> {
  /** The subject and its effective role; `roleSource` is absent for a guest. */
  subject: { id: string | null; role: R; roleSource?: RoleSource };
  /** The non-expired, assignable granted permissions. */
  permissions: P[];
}

// ─── Inputs ─────────────────────────────────────────────────────────────────────────────────

const nonEmpty = v.pipe(v.string(), v.minLength(1, "must not be empty"));

/** Who performs a write: an actor id, an {@link Actor}, or `null` (system). */
export const actorSchema = v.nullable(
  v.union([
    nonEmpty,
    v.object({
      id: nonEmpty,
      type: v.optional(v.string()),
      name: v.optional(v.string()),
      email: v.optional(v.string()),
    }),
  ]),
);

const reasonSchema = v.pipe(v.string(), v.maxLength(1000, "must be at most 1000 characters"));

const instantSchema = v.union([
  v.pipe(
    v.string(),
    v.check((s) => !Number.isNaN(Date.parse(s)), "must be an ISO-8601 date"),
  ),
  v.pipe(
    v.date(),
    v.check((date) => !Number.isNaN(date.getTime()), "must be a valid date"),
  ),
  v.pipe(v.number(), v.finite()),
]);

/** Input of `grant()`. */
export const grantInputSchema = v.object({
  subject: nonEmpty,
  permission: nonEmpty,
  actor: v.optional(actorSchema),
  reason: v.optional(reasonSchema),
  /** ISO string, `Date` or unix ms; `null` = never. */
  expiresAt: v.optional(v.nullable(instantSchema)),
});

/** Input of `revoke()`. */
export const revokeInputSchema = v.object({
  subject: nonEmpty,
  permission: nonEmpty,
  actor: v.optional(actorSchema),
  reason: v.optional(reasonSchema),
});

/** Input of `setRole()`; `role: null` clears the stored assignment. */
export const setRoleInputSchema = v.object({
  subject: nonEmpty,
  role: v.nullable(nonEmpty),
  actor: v.optional(actorSchema),
  reason: v.optional(reasonSchema),
});

/** Input of `upsertSubject()`. `null` clears a field. */
export const upsertSubjectInputSchema = v.object({
  id: nonEmpty,
  name: v.optional(v.nullable(v.pipe(v.string(), v.maxLength(500)))),
  email: v.optional(v.nullable(v.pipe(v.string(), v.maxLength(500)))),
});

/** Query of `list()`. */
export const listQuerySchema = v.object({
  subject: v.optional(nonEmpty),
  permission: v.optional(nonEmpty),
  includeExpired: v.optional(v.boolean()),
});

const refPart = "[^:#]+";
/** `type:id` (the id may hold `:`, `/`, `%`, non-ASCII, but not `#`, which starts a userset). */
const objectRefSchema = v.pipe(
  v.string(),
  v.maxLength(512, "must be at most 512 characters"),
  v.regex(new RegExp(`^${refPart}:[^#]+$`), 'must be "type:id" (no "#" in the id)'),
);
/** `type:id`, `type:id#relation` or `type:*`. */
const subjectRefSchema = v.pipe(
  v.string(),
  v.maxLength(512, "must be at most 512 characters"),
  v.regex(
    new RegExp(`^${refPart}:[^#]+(#${refPart})?$`),
    'must be "type:id", "type:id#relation" or "type:*"',
  ),
);

/** Input of `writeRelationship()` / `deleteRelationship()`. */
export const relationshipInputSchema = v.object({
  object: objectRefSchema,
  relation: nonEmpty,
  subject: subjectRefSchema,
  actor: v.optional(actorSchema),
  reason: v.optional(reasonSchema),
});

/** Query of `readRelationships()`. */
export const relationshipQuerySchema = v.object({
  /** `type:id`, or just `type` for every object of a type. */
  object: v.optional(v.pipe(v.string(), v.minLength(1, "must not be empty"))),
  relation: v.optional(nonEmpty),
  subject: v.optional(subjectRefSchema),
  limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1000))),
  cursor: v.optional(v.string()),
});

/** Input of `checkRelation()`. */
export const relationCheckSchema = v.object({
  subject: subjectRefSchema,
  relation: nonEmpty,
  object: objectRefSchema,
});

/** Query of `listObjects()`. */
export const listObjectsQuerySchema = v.object({
  subject: subjectRefSchema,
  relation: nonEmpty,
  type: nonEmpty,
});

/** Query of `listRelationSubjects()`. */
export const listRelationSubjectsQuerySchema = v.object({
  object: objectRefSchema,
  relation: nonEmpty,
  /** Only subjects of this type. */
  type: v.optional(nonEmpty),
});

/** Query of `history()`. */
export const historyQuerySchema = v.object({
  subject: v.optional(nonEmpty),
  limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1000))),
  cursor: v.optional(v.string()),
});

/** An ISO string, `Date` or unix ms. */
export type InstantInput = string | Date | number;

/** Input of `grant()`, typed with the catalog's permissions. */
export interface GrantInput<P extends string = string> {
  subject: string;
  permission: P;
  actor?: string | Actor | null;
  reason?: string;
  /** When the grant stops counting; `null` / absent = never. */
  expiresAt?: InstantInput | null;
}

/** Input of `revoke()`. */
export interface RevokeInput<P extends string = string> {
  subject: string;
  permission: P;
  actor?: string | Actor | null;
  reason?: string;
}

/** Input of `setRole()`. */
export interface SetRoleInput<R extends string = string> {
  subject: string;
  /** `null` clears the stored role (the auth provider's role, or `defaultRole`, applies again). */
  role: R | null;
  actor?: string | Actor | null;
  reason?: string;
}

/** Input of `upsertSubject()`. A field left out is kept; `null` clears it. */
export interface UpsertSubjectInput {
  id: string;
  name?: string | null;
  email?: string | null;
}

/** Query of `list()`. Neither: every grant. */
export interface ListQuery<P extends string = string> {
  subject?: string;
  permission?: P;
  /** Include grants whose `expiresAt` has passed. Default `false`. */
  includeExpired?: boolean;
}

/** Query of `history()`. */
export interface HistoryQuery {
  /** One subject's history; absent = everyone's. */
  subject?: string;
  /** Page size, 1–1000. Default 50. */
  limit?: number;
  /** The `nextCursor` of the previous page. */
  cursor?: string;
}

/** Input of `writeRelationship()` / `deleteRelationship()`. */
export interface RelationshipInput {
  object: string;
  relation: string;
  subject: string;
  actor?: string | Actor | null;
  reason?: string;
}

/** Query of `readRelationships()`. Every field narrows; none: every relationship. */
export interface RelationshipQuery {
  /** `"doc:1"`, or a bare type (`"doc"`) for every object of that type. */
  object?: string;
  relation?: string;
  /** Exactly this subject reference (`user:ana`, `group:eng#member`, `user:*`). */
  subject?: string;
  /** Page size, 1–1000. Default 100. */
  limit?: number;
  /** The `nextCursor` of the previous page. */
  cursor?: string;
}

/** A page of relationships, sorted by object, relation, subject. */
export interface RelationshipPage {
  relationships: Relationship[];
  /** Pass as `cursor` for the next page; `null` at the end. */
  nextCursor: string | null;
}

/** A page of history, newest first. */
export interface HistoryPage {
  entries: HistoryEntry[];
  /** Pass as `cursor` for the next (older) page; `null` at the end. */
  nextCursor: string | null;
}
