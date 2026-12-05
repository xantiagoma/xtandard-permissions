/**
 * Key layout (ADR 0003). Pure string helpers; every id segment is
 * `encodeURIComponent`-ed, so any subject id or permission name is safe in a
 * key and can't contain the `/` separator.
 *
 * ```txt
 * perm/grants/{subject}/{permission}   -> Grant          one key per pair: unique on every driver
 * perm/subjects/{subject}              -> SubjectRecord  optional role assignment + display fields
 * perm/history/{subject}/{at}-{id}     -> HistoryEntry   append-only; sortable by the last segment
 * ```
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
