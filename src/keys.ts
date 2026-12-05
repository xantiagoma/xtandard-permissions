/**
 * Key layout (ADR 0003). Pure string helpers; every id segment is
 * `encodeURIComponent`-ed, so any subject id or permission name is safe in a
 * key and can't contain the `/` separator.
 *
 * ```txt
 * perm/grants/{subject}/{permission}   -> Grant          one key per pair: unique on every driver
 * perm/subjects/{subject}              -> SubjectRecord  optional role assignment + display fields
 * perm/history/{subject}/{at}-{id}     -> HistoryEntry   append-only; sortable by the last segment
 *
 * perm/rel/{objectType}/{objectId}/{relation}/{subject}                       -> Relationship
 * perm/relrev/{subjectType}/{subjectId}/{subjectRel}/{objectType}/{objectId}/{relation}
 *                                                                              -> RelationshipRef
 * ```
 *
 * Relationships (ADR 0013): one forward key per tuple (unique on every driver, so writes are
 * idempotent), read by `(object, relation)` with one prefix scan; the reverse key serves
 * `listObjects` (every tuple naming a subject, plain or as a userset). `{subject}` is the whole
 * subject reference (`user:ana`, `group:eng#member`, `user:*`) as one segment; `{subjectRel}` is
 * `_` for a plain subject or a wildcard and `#{relation}` (encoded `%23…`) for a userset, so it
 * can't collide with a relation named `_`.
 *
 * @module
 */

/** Root namespace of every key. */
export const ROOT = "perm";

const e = encodeURIComponent;
const d = decodeURIComponent;

/** Prefix of every grant. */
export const grantsPrefix = (): string => `${ROOT}/grants/`;
/** Prefix of one subject's grants. */
export const subjectGrantsPrefix = (subject: string): string => `${grantsPrefix()}${e(subject)}/`;
/** One grant. */
export const grantKey = (subject: string, permission: string): string =>
  `${subjectGrantsPrefix(subject)}${e(permission)}`;

/** Prefix of every subject record. */
export const subjectsPrefix = (): string => `${ROOT}/subjects/`;
/** One subject record. */
export const subjectKey = (subject: string): string => `${subjectsPrefix()}${e(subject)}`;

/** Prefix of the whole history log. */
export const historyPrefix = (): string => `${ROOT}/history/`;
/** Prefix of one subject's history. */
export const subjectHistoryPrefix = (subject: string): string => `${historyPrefix()}${e(subject)}/`;
/** One history entry: the last segment (`{at}-{id}`) sorts by time. */
export const historyKey = (subject: string, at: string, id: string): string =>
  `${subjectHistoryPrefix(subject)}${e(`${at}-${id}`)}`;

// ─── Relationships ──────────────────────────────────────────────────────────────────────────

/** Split `type:id` (first colon). */
function splitRef(ref: string): [type: string, id: string] {
  const colon = ref.indexOf(":");
  return [ref.slice(0, colon), ref.slice(colon + 1)];
}

/** Split a subject `type:id` / `type:id#relation` into object ref and relation (first `#`). */
function splitSubject(subject: string): [object: string, relation: string | undefined] {
  const hash = subject.indexOf("#");
  return hash === -1 ? [subject, undefined] : [subject.slice(0, hash), subject.slice(hash + 1)];
}

/** The `{subjectRel}` segment of a reverse key. */
const subjectRelSegment = (relation: string | undefined): string =>
  relation === undefined ? "_" : e(`#${relation}`);

/** Prefix of every relationship (forward keys). */
export const relationshipsPrefix = (): string => `${ROOT}/rel/`;
/** Prefix of one object type's relationships. */
export const relationshipTypePrefix = (type: string): string =>
  `${relationshipsPrefix()}${e(type)}/`;
/** Prefix of one object's relationships (`doc:1`). */
export const objectRelationshipsPrefix = (object: string): string => {
  const [type, id] = splitRef(object);
  return `${relationshipTypePrefix(type)}${e(id)}/`;
};
/** Prefix of the subjects stored on `(object, relation)`: what a tuple reader scans. */
export const relationSubjectsPrefix = (object: string, relation: string): string =>
  `${objectRelationshipsPrefix(object)}${e(relation)}/`;
/** One relationship's forward key. */
export const relationshipKey = (object: string, relation: string, subject: string): string =>
  `${relationSubjectsPrefix(object, relation)}${e(subject)}`;

/** Prefix of every reverse key. */
export const reverseRelationshipsPrefix = (): string => `${ROOT}/relrev/`;
/** Prefix of the reverse keys of one subject object (`user:ana`), plain and as any userset. */
export const subjectObjectReversePrefix = (object: string): string => {
  const [type, id] = splitRef(object);
  return `${reverseRelationshipsPrefix()}${e(type)}/${e(id)}/`;
};
/** Prefix of the reverse keys of exactly `subject` (`user:ana`, `user:*`, `group:eng#member`). */
export const subjectReversePrefix = (subject: string): string => {
  const [object, relation] = splitSubject(subject);
  return `${subjectObjectReversePrefix(object)}${subjectRelSegment(relation)}/`;
};
/** One relationship's reverse key. */
export const reverseRelationshipKey = (
  object: string,
  relation: string,
  subject: string,
): string => {
  const [type, id] = splitRef(object);
  return `${subjectReversePrefix(subject)}${e(type)}/${e(id)}/${e(relation)}`;
};

/** A forward key back to its tuple; `null` when it is not one. */
export function parseRelationshipKey(
  key: string,
): { object: string; relation: string; subject: string } | null {
  const parts = key.split("/");
  if (parts.length !== 6 || parts[0] !== ROOT || parts[1] !== "rel") return null;
  try {
    const [type, id, relation, subject] = parts.slice(2).map(d) as [string, string, string, string];
    return { object: `${type}:${id}`, relation, subject };
  } catch {
    return null;
  }
}

/** A reverse key back to its tuple; `null` when it is not one. */
export function parseReverseRelationshipKey(
  key: string,
): { object: string; relation: string; subject: string } | null {
  const parts = key.split("/");
  if (parts.length !== 8 || parts[0] !== ROOT || parts[1] !== "relrev") return null;
  try {
    const [subjectType, subjectId, subjectRel, type, id, relation] = parts.slice(2).map(d) as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    if (subjectRel !== "_" && !subjectRel.startsWith("#")) return null;
    const subject = `${subjectType}:${subjectId}${subjectRel === "_" ? "" : subjectRel}`;
    return { object: `${type}:${id}`, relation, subject };
  } catch {
    return null;
  }
}

/** The decoded segments after the root's area (`grants`, `subjects`, `history`). */
export function parseKey(
  key: string,
): { area: "grants" | "subjects" | "history"; subject: string; rest?: string } | null {
  const parts = key.split("/");
  if (parts[0] !== ROOT || parts.length < 3) return null;
  const area = parts[1];
  if (area !== "grants" && area !== "subjects" && area !== "history") return null;
  try {
    const subject = d(parts[2]!);
    const rest = parts.length > 3 ? d(parts.slice(3).join("/")) : undefined;
    return rest === undefined ? { area, subject } : { area, subject, rest };
  } catch {
    return null;
  }
}
