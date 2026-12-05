/**
 * The engine: `createPermissions({ catalog, storage, hooks, cache, now, readonly })`.
 *
 * Writes (grant, revoke, role assignment, subject records) go to the storage
 * under the `perm/` key root (ADR 0003) and fire the hooks. Checks load the
 * subject's stored role and grants (async, cached per subject), resolve the
 * effective role from the `roleSource` (ADR 0014), then evaluate
 * the catalog's rules **synchronously** with `@xtandard/lib/policy/permix`
 * (ADR 0005).
 *
 * @example
 * ```ts
 * import { createPermissions } from "@xtandard/permissions";
 * import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
 * import { permissions } from "./permissions.ts"; // definePermissions(...)
 *
 * const perms = createPermissions({ catalog: permissions, storage: createMemoryStorage() });
 * await perms.grant({ subject: "user_1", permission: "post:moderate", actor: "admin_1" });
 * await perms.can({ id: "user_1", role: "member" }, "post.publish", post); // true
 * ```
 *
 * @module
 */

import { createIdGenerator } from "@xtandard/kit/util/core";
import { parseInput, ValidationError } from "@xtandard/kit/util";
import type { PermissionsCatalog, PermissionsSubject, SubjectIdentity } from "./catalog.ts";

export type { SubjectIdentity } from "./catalog.ts";
import {
  ExternalRolesError,
  NoSubjectError,
  ReadonlyError,
  UnknownPermissionError,
  UnknownRoleError,
} from "./errors.ts";
import {
  defaultHookErrorReporter,
  normalizeHooks,
  runAfter,
  runBefore,
  type HookErrorReporter,
  type PermissionsHooksInput,
} from "./hooks/contract.ts";
import {
  grantKey,
  grantsPrefix,
  historyKey,
  historyPrefix,
  parseKey,
  ROOT,
  subjectGrantsPrefix,
  subjectHistoryPrefix,
  subjectKey,
  subjectsPrefix,
} from "./keys.ts";
import type { Ability, DataAtPath, Definition, RelationSchema, RulesPaths } from "./policy.ts";
import {
  createRelationships,
  type RelationshipsApi,
  type RelationsOptions,
} from "./relationships.ts";
import {
  grantInputSchema,
  historyQuerySchema,
  listQuerySchema,
  revokeInputSchema,
  setRoleInputSchema,
  upsertSubjectInputSchema,
  type Actor,
  type CheckResult,
  type Grant,
  type GrantInput,
  type HistoryEntry,
  type HistoryPage,
  type HistoryQuery,
  type InstantInput,
  type ListQuery,
  type PermissionsSnapshot,
  type RevokeInput,
  type RoleSource,
  type RoleSourceMode,
  type SetRoleInput,
  type SubjectRecord,
  type UpsertSubjectInput,
} from "./schema.ts";
import { isCompareAndSwap, isWatchable, type PermissionsStorage } from "./storage/contract.ts";

// ─── Public types ───────────────────────────────────────────────────────────────────────────

/** Options for {@link createPermissions}. */
export interface PermissionsOptions<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
  S extends RelationSchema = RelationSchema,
> {
  /** The catalog from `definePermissions()`. */
  catalog: PermissionsCatalog<D, R, P, X, S>;
  /** Where grants, role assignments and history live (any `@xtandard/permissions/storage/*`). */
  storage: PermissionsStorage;
  /** `before` (veto) / `after` (side effects) hooks around grant, revoke and role writes. */
  hooks?: PermissionsHooksInput;
  /** Receives errors thrown by `after` hooks. Default: a prefixed `console.warn`. */
  onHookError?: HookErrorReporter;
  /**
   * Per-subject cache of the stored role and grants used by checks (and of `lookupSubject`
   * results). Entries expire after `ttlMs`
   * (default 5 000), are dropped on this engine's writes and, when the storage is watchable, on
   * every change it reports. `false` disables it (every check reads the storage).
   */
  cache?: false | { ttlMs?: number; max?: number };
  /** Clock (unix ms). Default `Date.now`. Decides grant expiry and every stored timestamp. */
  now?: () => number;
  /** When `true`, every write throws {@link ReadonlyError}. */
  readonly?: boolean;
  /** Where operational warnings go. Default: a prefixed `console.warn`. */
  logger?: { warn(message: string, error?: unknown): void };
  /** ReBAC tuning (the catalog's `relations`): `maxDepth` of checks and listing walks. */
  relations?: RelationsOptions;
  /**
   * Who owns roles (ADR 0014). `"stored"` (default, the 0.1 behaviour): a role set with
   * `setRole()` wins over the auth provider's. `"external"`: the auth provider owns roles; stored
   * roles are ignored and `setRole()` throws {@link ExternalRolesError}.
   */
  roleSource?: RoleSourceMode;
  /**
   * Resolve a subject by id when a check (or the panel) only has the id, not a session: returns
   * the auth provider's identity (`role`, `name`, `email`). Used in both role-source modes, only
   * when the identity passed carries no `role`; cached with the per-subject cache. Needed for the
   * panel to show the provider's role of subjects other than the caller. Every bundled auth
   * provider can supply one (`provider.lookupSubject`).
   */
  lookupSubject?: SubjectLookup | undefined;
}

/**
 * Looks a subject up by id in the auth provider (see {@link PermissionsOptions.lookupSubject}).
 * `null` = unknown subject (the catalog's `defaultRole` applies). A throw fails the check.
 */
export type SubjectLookup = (
  id: string,
) => SubjectIdentity | null | undefined | Promise<SubjectIdentity | null | undefined>;

/** A subject id, an identity, or `null` / `undefined` for a guest (no session). */
export type SubjectInput = string | SubjectIdentity | null | undefined;

/** The app context argument of checks: required when the catalog's context type is. */
export type FactsArgs<X> = undefined extends X ? [facts?: { ctx?: X }] : [facts: { ctx: X }];

/** The data a typed check at `Path` takes (`undefined` when the action takes none). */
export type PathData<D extends Definition, Path extends string> =
  DataAtPath<D, Path> extends readonly [] ? undefined : DataAtPath<D, Path>[0];

/** The lib `Ability` of one subject, plus the engine's decision with reasons. */
export interface PermissionsAbility<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
> extends Ability<D, R, P, PermissionsSubject> {
  /** The subject id, `null` for a guest. */
  subject: string | null;
  /** The non-expired grants the ability was built from (assignable or not). */
  grants: readonly Grant<P>[];
  /**
   * Decide `path` with reasons (see {@link CheckResult}). Takes an untyped path (e.g. from an HTTP
   * request); an unknown path is denied with `reason: "unknown-path"`. Throws `AsyncRuleError` when
   * the rule returns a Promise (the check denies).
   */
  check(path: string, data?: unknown): CheckResult<R, P>;
  /**
   * Like {@link check}, and also evaluates rules wrapped in the lib's `asyncRule()` (which the
   * synchronous `check` refuses with `AsyncRuleError`). The engine's `check()` / `can()` use it.
   */
  checkAsync(path: string, data?: unknown): Promise<CheckResult<R, P>>;
}

/** What `revoke()` returns. */
export interface RevokeResult<P extends string = string> {
  /** `false` when there was nothing to revoke. */
  removed: boolean;
  /** The revoked grant, when there was one. */
  grant: Grant<P> | null;
}

/** What `setRole()` returns. */
export interface SetRoleResult {
  /** The subject record after the write (`null` when none exists and the role was cleared). */
  record: SubjectRecord | null;
  /** `false` when the stored role already was the requested one. */
  changed: boolean;
}

/** A subject as stored: its record and grants. */
export interface SubjectView<R extends string = string, P extends string = string> {
  id: string;
  /** The stored record, `null` when the subject has none. */
  record: SubjectRecord | null;
  /**
   * The stored role assignment when it is a known, assignable role; else `null`. Ignored by checks
   * when the engine's `roleSource` is `"external"`.
   */
  role: R | null;
  /** The role checks use: see {@link roleSource} for what decided it. */
  effectiveRole: R;
  /** Which source decided {@link effectiveRole}. */
  roleSource: RoleSource;
  /** The subject's grants (non-expired unless `includeExpired`). */
  grants: Grant<P>[];
}

/** One row of `listSubjects()`. */
export interface SubjectSummary {
  id: string;
  /** The stored role assignment, if any (ignored by checks when `roleSource` is `"external"`). */
  role: string | null;
  /** The role checks use (the stored role, the auth provider's, or `defaultRole`). */
  effectiveRole: string;
  /** Which source decided {@link effectiveRole}. */
  roleSource: RoleSource;
  name?: string;
  email?: string;
  /** Stored grants (expired ones included). */
  grantCount: number;
}

/**
 * The engine. The relationship methods (`writeRelationship`, `checkRelation`, `listObjects`, …;
 * see {@link RelationshipsApi}) need the catalog's `relations`.
 */
export interface Permissions<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
  S extends RelationSchema = RelationSchema,
> extends RelationshipsApi<S> {
  readonly catalog: PermissionsCatalog<D, R, P, X, S>;
  readonly storage: PermissionsStorage;
  readonly readonly: boolean;
  /** Who owns roles: `"stored"` (default) or `"external"` (the auth provider; ADR 0014). */
  readonly roleSource: RoleSourceMode;

  /**
   * Grant a permission. Idempotent: re-granting returns the existing grant with `created: false`
   * (no history entry, no hooks). An **expired** existing grant is replaced (`created: true`).
   *
   * @throws {NoSubjectError} empty subject. {@link UnknownPermissionError} not assignable.
   * `ValidationError` malformed input or `expiresAt` not in the future. {@link ReadonlyError}.
   */
  grant(input: GrantInput<P>): Promise<{ grant: Grant<P>; created: boolean }>;
  /** Revoke a permission. Idempotent (`removed: false` when absent). Validates like `grant`. */
  revoke(input: RevokeInput<P>): Promise<RevokeResult<P>>;
  /**
   * Grants by subject, by permission (a key scan with a suffix filter), both, or all. Expired
   * grants are left out unless `includeExpired`. Sorted by subject, then permission.
   */
  list(query?: ListQuery<P>): Promise<Grant<P>[]>;
  /**
   * Store a role assignment (overrides the auth provider's role); `role: null` clears it.
   *
   * @throws {UnknownRoleError} not one of `roles`, or the guest role. {@link ExternalRolesError}
   * when `roleSource` is `"external"` (the auth provider owns roles).
   */
  setRole(input: SetRoleInput<R>): Promise<SetRoleResult>;
  /**
   * A subject's stored record and grants (an empty view when nothing is stored), with its effective
   * role and the source that decided it (the auth provider's role comes from `lookupSubject`).
   */
  getSubject(id: string, options?: { includeExpired?: boolean }): Promise<SubjectView<R, P>>;
  /**
   * Every subject with a record or a grant, sorted by id, with effective roles. A failing
   * `lookupSubject` is logged and reported as `roleSource: "default"` (the list still loads).
   */
  listSubjects(): Promise<SubjectSummary[]>;
  /** Create or update a subject's display fields (`null` clears one). Keeps the stored role. */
  upsertSubject(input: UpsertSubjectInput): Promise<SubjectRecord>;
  /** The grant / revoke / role history, newest first, paginated by `cursor`. */
  history(query?: HistoryQuery): Promise<HistoryPage>;

  /**
   * A synchronous ability for many checks against one loaded snapshot of the subject. `null` /
   * `undefined` is a guest (the guest role, no grants).
   */
  ability(subject: SubjectInput, ...facts: FactsArgs<X>): Promise<PermissionsAbility<D, R, P>>;
  /** Decide one typed path with reasons. */
  check<Path extends RulesPaths<D>>(
    subject: SubjectInput,
    path: Path,
    data?: PathData<D, Path>,
    ...facts: FactsArgs<X>
  ): Promise<CheckResult<R, P>>;
  /** `(await check(...)).allowed`. */
  can<Path extends RulesPaths<D>>(
    subject: SubjectInput,
    path: Path,
    data?: PathData<D, Path>,
    ...facts: FactsArgs<X>
  ): Promise<boolean>;
  /** The effective role and active assignable permissions, for client hydration (ADR 0009). */
  snapshot(subject: SubjectInput): Promise<PermissionsSnapshot<R, P>>;

  /** Drop one subject's cache entry, or all of them. */
  invalidate(subject?: string): void;
  /** Stop watching the storage. */
  close(): Promise<void>;
}

/** Any engine, generics erased (for integrations: auth providers, servers, bridges). */
// oxlint-disable-next-line typescript/no-explicit-any -- variance: the catalog's rules are contravariant in the role type.
export type AnyPermissions = Permissions<any, any, any, any, any>;

// ─── Implementation ─────────────────────────────────────────────────────────────────────────

interface CacheEntry {
  record: SubjectRecord | null;
  grants: Grant[];
  loadedAt: number;
}

const DEFAULT_HISTORY_LIMIT = 50;
const CAS_ATTEMPTS = 8;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

function requireSubjectId(value: unknown): string {
  if (!isNonEmptyString(value)) throw new NoSubjectError();
  return value;
}

function toActor(actor: string | Actor | null | undefined): Actor | null {
  if (actor === undefined || actor === null) return null;
  return typeof actor === "string" ? { id: actor } : actor;
}

function toIso(at: InstantInput): string {
  const ms = typeof at === "number" ? at : typeof at === "string" ? Date.parse(at) : at.getTime();
  return new Date(ms).toISOString();
}

/** Last segment of a history key, decoded: the `{at}-{id}` sort token. */
function historyToken(key: string): string {
  const segment = key.slice(key.lastIndexOf("/") + 1);
  try {
    return `${decodeURIComponent(segment)}\u0000${key}`;
  } catch {
    return `\u0000${key}`;
  }
}

/**
 * Create the engine.
 *
 * @example
 * ```ts
 * const perms = createPermissions({ catalog, storage, cache: { ttlMs: 5_000 } });
 * const decision = await perms.check({ id: "u1", role: "member" }, "post.publish", post);
 * // { allowed, path, subject, role, reason: "role-rule" | "denied-by-rule" | …, explanation }
 * ```
 */
export function createPermissions<
  D extends Definition,
  R extends string,
  P extends string,
  X,
  S extends RelationSchema = RelationSchema,
>(options: PermissionsOptions<D, R, P, X, S>): Permissions<D, R, P, X, S> {
  const { catalog, storage } = options;
  const now = options.now ?? Date.now;
  const readonly = options.readonly ?? false;
  const hooks = normalizeHooks(options.hooks);
  const onHookError = options.onHookError ?? defaultHookErrorReporter;
  const logger = options.logger ?? {
    warn: (message: string, error?: unknown) =>
      console.warn(`[@xtandard/permissions] ${message}`, ...(error === undefined ? [] : [error])),
  };
  const cacheEnabled = options.cache !== false;
  const cacheTtl = (options.cache ? options.cache.ttlMs : undefined) ?? 5_000;
  const cacheMax = (options.cache ? options.cache.max : undefined) ?? 10_000;
  const roleSource: RoleSourceMode = options.roleSource ?? "stored";
  if (roleSource !== "stored" && roleSource !== "external") {
    throw new TypeError(`createPermissions: roleSource must be "stored" or "external"`);
  }
  const lookupSubject = options.lookupSubject;
  const ids = createIdGenerator({ format: "ulid-lower22" });
  const nowIso = () => new Date(now()).toISOString();
  const active = (grant: Grant) =>
    grant.expiresAt === undefined ||
    grant.expiresAt === null ||
    Date.parse(grant.expiresAt) > now();

  const assertWritable = (operation: string) => {
    if (readonly) throw new ReadonlyError(operation);
  };
  const requirePermission = (permission: unknown): P => {
    if (!catalog.isAssignable(permission)) throw new UnknownPermissionError(permission);
    return permission;
  };

  // --- per-key in-process lock ----------------------------------------------------------------

  const locks = new Map<string, Promise<unknown>>();
  async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((resolve) => (release = resolve));
    const chained = prev.then(() => mine);
    locks.set(key, chained);
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(key) === chained) locks.delete(key);
    }
  }

  /** Write `next` if the key still holds `expected` (CAS), or unconditionally without CAS. */
  async function swap<T>(key: string, expected: T | null, next: T): Promise<boolean> {
    if (isCompareAndSwap(storage)) return storage.compareAndSwap({ key, expected, next });
    await storage.setItem(key, next);
    return true;
  }

  // --- subject cache --------------------------------------------------------------------------

  const cache = new Map<string, CacheEntry>();
  /** `lookupSubject` results: same TTL, size bound and invalidation as {@link cache}. */
  const lookups = new Map<string, { identity: Promise<SubjectIdentity | null>; at: number }>();
  const generations = new Map<string, number>();
  const inflight = new Map<string, Promise<CacheEntry>>();
  let unwatch: (() => void) | null = null;
  let watching: Promise<void> | null = null;

  const invalidate = (subject?: string) => {
    if (subject === undefined) {
      cache.clear();
      lookups.clear();
      inflight.clear();
      for (const key of generations.keys()) generations.set(key, (generations.get(key) ?? 0) + 1);
      return;
    }
    cache.delete(subject);
    lookups.delete(subject);
    inflight.delete(subject);
    generations.set(subject, (generations.get(subject) ?? 0) + 1);
  };

  const ensureWatch = () => {
    if (watching || !cacheEnabled || !isWatchable(storage)) return;
    watching = storage
      .watch(`${ROOT}/`, (event) => {
        const parsed = parseKey(event.key);
        if (parsed && parsed.area !== "history") invalidate(parsed.subject);
      })
      .then((off) => {
        unwatch = off;
      })
      .catch((error) => logger.warn("storage watch failed; relying on the cache TTL", error));
  };

  async function readSubject(subject: string): Promise<Omit<CacheEntry, "loadedAt">> {
    const [record, keys] = await Promise.all([
      storage.getItem<SubjectRecord>(subjectKey(subject)),
      storage.getKeys(subjectGrantsPrefix(subject)),
    ]);
    const grants = (await Promise.all(keys.map((key) => storage.getItem<Grant>(key)))).filter(
      (grant): grant is Grant => grant !== null && typeof grant === "object",
    );
    return { record: record ?? null, grants };
  }

  function load(subject: string): Promise<CacheEntry> {
    if (!cacheEnabled) return readSubject(subject).then((e) => ({ ...e, loadedAt: now() }));
    ensureWatch();
    const cached = cache.get(subject);
    if (cached && now() - cached.loadedAt < cacheTtl) return Promise.resolve(cached);
    const pending = inflight.get(subject);
    if (pending) return pending;
    const generation = generations.get(subject) ?? 0;
    const promise = readSubject(subject)
      .then((data) => {
        const entry: CacheEntry = { ...data, loadedAt: now() };
        // A write (or a watch event) during the read makes it stale: serve it, don't keep it.
        if ((generations.get(subject) ?? 0) === generation) {
          cache.delete(subject);
          cache.set(subject, entry);
          while (cache.size > cacheMax) cache.delete(cache.keys().next().value as string);
        }
        return entry;
      })
      .finally(() => {
        if (inflight.get(subject) === promise) inflight.delete(subject);
      });
    inflight.set(subject, promise);
    return promise;
  }

  // --- history --------------------------------------------------------------------------------

  async function appendHistory(entry: Omit<HistoryEntry, "id" | "at">, at: string): Promise<void> {
    const id = ids.newId("hst", Date.parse(at));
    const full = { id, at, ...entry } as HistoryEntry;
    await storage.setItem(historyKey(entry.subject, at, id), full);
  }

  // --- subject resolution ---------------------------------------------------------------------

  const storedRole = (record: SubjectRecord | null): R | null =>
    record?.role !== undefined && catalog.isRole(record.role) && record.role !== catalog.guestRole
      ? record.role
      : null;

  /** The provider's identity of `id` from `lookupSubject` (cached; `null` without one). */
  function lookup(id: string): Promise<SubjectIdentity | null> {
    if (!lookupSubject) return Promise.resolve(null);
    const cached = cacheEnabled ? lookups.get(id) : undefined;
    if (cached && now() - cached.at < cacheTtl) return cached.identity;
    const identity = Promise.resolve()
      .then(() => lookupSubject(id))
      .then((found) => (found && typeof found === "object" ? found : null));
    if (cacheEnabled) {
      // Kept until invalidated (a write, a watch event) or expired; a failure is not kept.
      lookups.delete(id);
      lookups.set(id, { identity, at: now() });
      while (lookups.size > cacheMax) lookups.delete(lookups.keys().next().value as string);
      identity.catch(() => {
        if (lookups.get(id)?.identity === identity) lookups.delete(id);
      });
    }
    return identity;
  }

  /** True when a raw provider role names a known, non-guest role (else `defaultRole` applies). */
  const knownRole = (raw: SubjectIdentity["role"]): boolean => {
    const candidates =
      typeof raw === "string" ? raw.split(",").map((s) => s.trim()) : Array.isArray(raw) ? raw : [];
    return candidates.some((c) => catalog.isRole(c) && c !== catalog.guestRole);
  };

  interface RoleDecision {
    role: R;
    source: RoleSource;
    /** The `lookupSubject` result, when it was consulted. */
    looked: SubjectIdentity | null;
  }

  /**
   * The effective role (ADR 0014). `external`: the provider's role (passed with the identity, else
   * looked up), else `defaultRole`. `stored`: the stored role, else the same. The lookup runs only
   * when the identity carries no `role` (`null` means "the provider says none": no lookup).
   */
  async function decideRole(
    id: string,
    record: SubjectRecord | null,
    identity: SubjectIdentity | null,
    lookupFailed?: (error: unknown) => SubjectIdentity | null,
  ): Promise<RoleDecision> {
    if (roleSource === "stored") {
      const stored = storedRole(record);
      if (stored !== null) return { role: stored, source: "stored", looked: null };
    }
    let looked: SubjectIdentity | null = null;
    let raw = identity?.role;
    if (raw === undefined) {
      looked = lookupFailed ? await lookup(id).catch(lookupFailed) : await lookup(id);
      raw = looked?.role;
    }
    return knownRole(raw)
      ? { role: catalog.effectiveRole(raw), source: "provider", looked }
      : { role: catalog.defaultRole, source: "default", looked };
  }

  interface Resolved {
    id: string | null;
    role: R;
    /** `undefined` for a guest. */
    roleSource: RoleSource | undefined;
    user: PermissionsSubject | undefined;
    grants: Grant<P>[];
  }

  async function resolve(input: SubjectInput): Promise<Resolved> {
    if (input === null || input === undefined) {
      return {
        id: null,
        role: catalog.guestRole,
        roleSource: undefined,
        user: undefined,
        grants: [],
      };
    }
    const identity: SubjectIdentity = typeof input === "string" ? { id: input } : input;
    const id = requireSubjectId(identity.id);
    const entry = await load(id);
    const { role, source, looked } = await decideRole(id, entry.record, identity);
    const name = identity.name ?? entry.record?.name ?? looked?.name;
    const email = identity.email ?? entry.record?.email ?? looked?.email;
    const attributes = identity.attributes ?? looked?.attributes;
    const user: PermissionsSubject = {
      id,
      role,
      ...(name !== undefined ? { name } : {}),
      ...(email !== undefined ? { email } : {}),
      ...(attributes !== undefined ? { attributes } : {}),
    };
    return {
      id,
      role,
      roleSource: source,
      user,
      grants: entry.grants.filter(active) as Grant<P>[],
    };
  }

  async function buildAbility(
    input: SubjectInput,
    facts: { ctx?: X } | undefined,
  ): Promise<PermissionsAbility<D, R, P>> {
    const resolved = await resolve(input);
    const createAbility = catalog.authorization.createAbility as (
      user: PermissionsSubject | undefined,
      facts: { permissions: string[]; ctx?: X },
    ) => Ability<D, R, P, PermissionsSubject>;
    const ability = createAbility(resolved.user, {
      permissions: resolved.grants.map((grant) => grant.permission),
      ...(facts && "ctx" in facts ? { ctx: facts.ctx } : {}),
    });
    const decide = (
      path: string,
      explanation: CheckResult<R, P>["explanation"],
    ): CheckResult<R, P> => {
      const base = {
        path,
        subject: resolved.id,
        role: ability.role,
        ...(resolved.roleSource !== undefined ? { roleSource: resolved.roleSource } : {}),
        explanation,
      };
      if (catalog.directGrants && resolved.id !== null && ability.permissions.has(path as P)) {
        return { ...base, allowed: true, reason: "grant" };
      }
      if (explanation.type === "allowed") return { ...base, allowed: true, reason: "role-rule" };
      if (explanation.type === "unknown_path") {
        return { ...base, allowed: false, reason: "unknown-path" };
      }
      return {
        ...base,
        allowed: false,
        reason: explanation.decidedBy === "threw" ? "rule-threw" : "denied-by-rule",
      };
    };
    // Always evaluate the rule, even when a direct grant would allow: an async rule outside
    // `asyncRule()` is a bug, and must surface as AsyncRuleError.
    const check = (path: string, data?: unknown): CheckResult<R, P> =>
      decide(path, ability.explain({ path, data }));
    const checkAsync = async (path: string, data?: unknown): Promise<CheckResult<R, P>> =>
      decide(path, await ability.explainAsync({ path, data }));
    return { ...ability, subject: resolved.id, grants: resolved.grants, check, checkAsync };
  }

  // --- writes ---------------------------------------------------------------------------------

  async function grant(input: GrantInput<P>): Promise<{ grant: Grant<P>; created: boolean }> {
    assertWritable("grant");
    const subject = requireSubjectId(input?.subject);
    const permission = requirePermission(input.permission);
    const parsed = parseInput(grantInputSchema, input);
    const actor = toActor(parsed.actor);
    const expiresAt =
      parsed.expiresAt === undefined || parsed.expiresAt === null ? null : toIso(parsed.expiresAt);
    if (expiresAt !== null && Date.parse(expiresAt) <= now()) {
      throw new ValidationError([{ path: "expiresAt", message: "must be in the future" }]);
    }
    const key = grantKey(subject, permission);
    return withLock(key, async () => {
      for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
        const existing = await storage.getItem<Grant<P>>(key);
        if (existing && active(existing)) return { grant: existing, created: false };
        const at = nowIso();
        const next: Grant<P> = {
          subject,
          permission,
          grantedBy: actor?.id ?? null,
          grantedAt: at,
          ...(parsed.reason !== undefined ? { reason: parsed.reason } : {}),
          ...(expiresAt !== null ? { expiresAt } : {}),
        };
        await runBefore(hooks, { type: "grant.create", subject, grant: next, actor });
        // Another process may have written the key meanwhile: re-read and decide again.
        if (!(await swap(key, existing ?? null, next))) continue;
        invalidate(subject);
        await appendHistory(
          {
            type: "grant",
            subject,
            permission,
            actor: actor?.id ?? null,
            ...(parsed.reason !== undefined ? { reason: parsed.reason } : {}),
            ...(expiresAt !== null ? { expiresAt } : {}),
          },
          at,
        );
        await runAfter(
          hooks,
          { type: "grant.created", subject, grant: next, actor, at },
          onHookError,
        );
        return { grant: next, created: true };
      }
      throw new Error(`grant: storage kept changing "${key}"; giving up`);
    });
  }

  async function revoke(input: RevokeInput<P>): Promise<RevokeResult<P>> {
    assertWritable("revoke");
    const subject = requireSubjectId(input?.subject);
    const permission = requirePermission(input.permission);
    const parsed = parseInput(revokeInputSchema, input);
    const actor = toActor(parsed.actor);
    const key = grantKey(subject, permission);
    return withLock(key, async () => {
      const existing = await storage.getItem<Grant<P>>(key);
      if (!existing) return { removed: false, grant: null };
      const reason = parsed.reason !== undefined ? { reason: parsed.reason } : {};
      await runBefore(hooks, { type: "grant.revoke", subject, grant: existing, actor, ...reason });
      await storage.removeItem(key);
      invalidate(subject);
      const at = nowIso();
      await appendHistory(
        { type: "revoke", subject, permission, actor: actor?.id ?? null, ...reason },
        at,
      );
      await runAfter(
        hooks,
        { type: "grant.revoked", subject, grant: existing, actor, ...reason, at },
        onHookError,
      );
      return { removed: true, grant: existing };
    });
  }

  async function setRole(input: SetRoleInput<R>): Promise<SetRoleResult> {
    if (roleSource === "external") throw new ExternalRolesError();
    assertWritable("set role");
    const subject = requireSubjectId(input?.subject);
    const role = input.role;
    if (role !== null) {
      if (!catalog.isRole(role)) throw new UnknownRoleError(role);
      if (role === catalog.guestRole) {
        throw new UnknownRoleError(
          role,
          `The guest role "${role}" can't be assigned to a subject.`,
        );
      }
    }
    const parsed = parseInput(setRoleInputSchema, input);
    const actor = toActor(parsed.actor);
    const reason = parsed.reason !== undefined ? { reason: parsed.reason } : {};
    const key = subjectKey(subject);
    return withLock(key, async () => {
      for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
        const current = await storage.getItem<SubjectRecord>(key);
        const previous = current?.role ?? null;
        if (previous === role) return { record: current ?? null, changed: false };
        const at = nowIso();
        const { role: _old, ...rest } = current ?? { id: subject };
        const next: SubjectRecord = {
          ...rest,
          id: subject,
          ...(role !== null ? { role } : {}),
          updatedAt: at,
        };
        await runBefore(hooks, { type: "role.set", subject, role, previous, actor, ...reason });
        if (!(await swap(key, current ?? null, next))) continue;
        invalidate(subject);
        await appendHistory(
          {
            type: "role",
            subject,
            role,
            previousRole: previous,
            actor: actor?.id ?? null,
            ...reason,
          },
          at,
        );
        await runAfter(
          hooks,
          { type: "role.changed", subject, role, previous, record: next, actor, ...reason, at },
          onHookError,
        );
        return { record: next, changed: true };
      }
      throw new Error(`setRole: storage kept changing "${key}"; giving up`);
    });
  }

  async function upsertSubject(input: UpsertSubjectInput): Promise<SubjectRecord> {
    assertWritable("update subject");
    const subject = requireSubjectId(input?.id);
    const parsed = parseInput(upsertSubjectInputSchema, input);
    const key = subjectKey(subject);
    return withLock(key, async () => {
      for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
        const current = await storage.getItem<SubjectRecord>(key);
        const next: SubjectRecord = { ...current, id: subject, updatedAt: nowIso() };
        for (const field of ["name", "email"] as const) {
          const value = parsed[field];
          if (value === null) delete next[field];
          else if (value !== undefined) next[field] = value;
        }
        if (!(await swap(key, current ?? null, next))) continue;
        invalidate(subject);
        return next;
      }
      throw new Error(`upsertSubject: storage kept changing "${key}"; giving up`);
    });
  }

  // --- reads ----------------------------------------------------------------------------------

  async function list(query: ListQuery<P> = {}): Promise<Grant<P>[]> {
    const parsed = parseInput(listQuerySchema, query);
    let keys: string[];
    if (parsed.subject !== undefined && parsed.permission !== undefined) {
      keys = [grantKey(parsed.subject, parsed.permission)];
    } else if (parsed.subject !== undefined) {
      keys = await storage.getKeys(subjectGrantsPrefix(parsed.subject));
    } else {
      keys = await storage.getKeys(grantsPrefix());
      if (parsed.permission !== undefined) {
        const permission = parsed.permission;
        keys = keys.filter((key) => {
          const p = parseKey(key);
          return p?.area === "grants" && p.rest === permission;
        });
      }
    }
    const grants = (await Promise.all(keys.map((key) => storage.getItem<Grant<P>>(key)))).filter(
      (grant): grant is Grant<P> =>
        grant !== null &&
        typeof grant === "object" &&
        (parsed.includeExpired === true || active(grant)),
    );
    return grants.sort((a, b) =>
      a.subject === b.subject
        ? a.permission < b.permission
          ? -1
          : a.permission > b.permission
            ? 1
            : 0
        : a.subject < b.subject
          ? -1
          : 1,
    );
  }

  async function getSubject(
    id: string,
    opts: { includeExpired?: boolean } = {},
  ): Promise<SubjectView<R, P>> {
    const subject = requireSubjectId(id);
    const { record, grants } = await readSubject(subject);
    const { role, source } = await decideRole(subject, record, null);
    const shown = (opts.includeExpired ? grants : grants.filter(active)) as Grant<P>[];
    shown.sort((a, b) => (a.permission < b.permission ? -1 : a.permission > b.permission ? 1 : 0));
    return {
      id: subject,
      record,
      role: storedRole(record),
      effectiveRole: role,
      roleSource: source,
      grants: shown,
    };
  }

  async function listSubjects(): Promise<SubjectSummary[]> {
    const [recordKeys, grantKeys] = await Promise.all([
      storage.getKeys(subjectsPrefix()),
      storage.getKeys(grantsPrefix()),
    ]);
    const counts = new Map<string, number>();
    for (const key of grantKeys) {
      const parsed = parseKey(key);
      if (parsed?.area === "grants")
        counts.set(parsed.subject, (counts.get(parsed.subject) ?? 0) + 1);
    }
    const records = new Map<string, SubjectRecord>();
    await Promise.all(
      recordKeys.map(async (key) => {
        const parsed = parseKey(key);
        if (parsed?.area !== "subjects" || parsed.rest !== undefined) return;
        const record = await storage.getItem<SubjectRecord>(key);
        if (record) records.set(parsed.subject, record);
      }),
    );
    const ids = [...new Set([...records.keys(), ...counts.keys()])].sort();
    return Promise.all(
      ids.map(async (id) => {
        const record = records.get(id) ?? null;
        const { role, source, looked } = await decideRole(id, record, null, (error) => {
          logger.warn(`lookupSubject("${id}") failed; listing its default role`, error);
          return null;
        });
        const name = record?.name ?? looked?.name;
        const email = record?.email ?? looked?.email;
        return {
          id,
          role: record?.role ?? null,
          effectiveRole: role,
          roleSource: source,
          ...(name !== undefined ? { name } : {}),
          ...(email !== undefined ? { email } : {}),
          grantCount: counts.get(id) ?? 0,
        };
      }),
    );
  }

  async function history(query: HistoryQuery = {}): Promise<HistoryPage> {
    const parsed = parseInput(historyQuerySchema, query);
    const limit = parsed.limit ?? DEFAULT_HISTORY_LIMIT;
    const keys = await storage.getKeys(
      parsed.subject !== undefined ? subjectHistoryPrefix(parsed.subject) : historyPrefix(),
    );
    let tokens = keys.map((key) => ({ key, token: historyToken(key) }));
    tokens.sort((a, b) => (a.token < b.token ? 1 : a.token > b.token ? -1 : 0));
    if (parsed.cursor !== undefined) {
      const after = historyToken(parsed.cursor);
      tokens = tokens.filter((t) => t.token < after);
    }
    const page = tokens.slice(0, limit);
    const entries = (
      await Promise.all(page.map((t) => storage.getItem<HistoryEntry>(t.key)))
    ).filter((entry): entry is HistoryEntry => entry !== null && typeof entry === "object");
    const last = page[page.length - 1];
    return { entries, nextCursor: tokens.length > limit && last ? last.key : null };
  }

  // --- checks ---------------------------------------------------------------------------------

  const relationships = createRelationships<S>({
    storage,
    schema: catalog.relations,
    options: options.relations,
    hooks,
    onHookError,
    nowIso,
    assertWritable,
    withLock,
    appendHistory,
    toActor,
  });

  const engine: Permissions<D, R, P, X, S> = {
    ...relationships,
    catalog,
    storage,
    readonly,
    roleSource,
    grant,
    revoke,
    list,
    setRole,
    getSubject,
    listSubjects,
    upsertSubject,
    history,
    ability: (subject, ...[facts]) => buildAbility(subject, facts),
    check: async (subject, path, data, ...[facts]) =>
      (await buildAbility(subject, facts)).checkAsync(path, data),
    can: async (subject, path, data, ...[facts]) =>
      (await (await buildAbility(subject, facts)).checkAsync(path, data)).allowed,
    async snapshot(subject) {
      const resolved = await resolve(subject);
      const permissions = [
        ...new Set(resolved.grants.map((grant) => grant.permission).filter(catalog.isAssignable)),
      ].sort();
      const who = {
        id: resolved.id,
        role: resolved.role,
        ...(resolved.roleSource !== undefined ? { roleSource: resolved.roleSource } : {}),
      };
      return { subject: who, permissions };
    },
    invalidate,
    async close() {
      // Unsubscribe exactly once: a driver's unwatch may throw when called twice (node-redis
      // rejects disconnecting a closed client). Wait for a pending subscription first.
      await watching;
      const off = unwatch;
      unwatch = null;
      off?.();
    },
  };
  return engine;
}
