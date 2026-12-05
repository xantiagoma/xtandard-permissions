/**
 * `@xtandard/permissions/react` — gate your product UI on what the signed-in
 * subject may do, with the **same catalog** the server checks against (ADR 0009).
 *
 * The provider holds a {@link PermissionsSnapshot} (`{ subject: { id, role }, permissions }`)
 * and rebuilds the subject's `Ability` from it with the shared catalog's
 * `createAbility`: rules are synchronous code, so every `useCan` / `<Can>` is
 * evaluated locally, with no request per check.
 *
 * ```tsx
 * import { Can, PermissionsProvider, useCan } from "@xtandard/permissions/react";
 * import { permissions } from "./permissions.ts"; // definePermissions(...)
 *
 * // SSR: pass `await perms.snapshot(subject)`; SPA: fetch it from the panel's `GET /api/me`.
 * <PermissionsProvider catalog={permissions} baseUrl="/permissions">
 *   <Can path="post.publish" data={post} fallback={<span>Read only</span>}>
 *     <PublishButton />
 *   </Can>
 * </PermissionsProvider>
 * ```
 *
 * Plain React (a peer), no other dependencies. For typed paths and data, bind
 * the hooks to your catalog once with {@link createPermissionsReact}.
 *
 * **Client-side gates are UX, not security.** Enforce on the server with
 * `perms.check()` or the adapters' `requirePermission` guards.
 *
 * @module
 */

import React from "react";
import type {
  AnyPermissionsCatalog,
  CtxOf,
  DefinitionOf,
  PermissionOf,
  PermissionsSubject,
  RoleOf,
} from "../catalog.ts";
import type { PathData } from "../engine.ts";
import type { Ability, CheckExplanation, Definition, RulesPaths } from "../policy.ts";
import type { PermissionsSnapshot } from "../schema.ts";

export type { PermissionsSnapshot } from "../schema.ts";

/* ─── Types ─────────────────────────────────────────────────────────────────── */

/** Extra facts about the signed-in subject that the rules may read (a snapshot carries only id + role). */
export interface SubjectFacts {
  name?: string;
  email?: string;
  /** Claims / profile fields your rules read from `user.attributes`. */
  attributes?: Record<string, unknown>;
}

/** Props for {@link PermissionsProvider}. Give one source: `snapshot`, `fetchSnapshot` or `baseUrl`. */
export interface PermissionsProviderProps<C extends AnyPermissionsCatalog = AnyPermissionsCatalog> {
  /** The catalog from `definePermissions()`: the same module the server imports. */
  catalog: C;
  /**
   * A server-rendered snapshot (`await perms.snapshot(subject)`): rendered immediately, no fetch on
   * mount. `null` renders as a guest. Call `refresh()` to reload from `fetchSnapshot` / `baseUrl`.
   */
  snapshot?: PermissionsSnapshot<RoleOf<C>, PermissionOf<C>> | null;
  /** Load the snapshot yourself (your own route, a server action, a test double). */
  fetchSnapshot?: () => Promise<PermissionsSnapshot<RoleOf<C>, PermissionOf<C>>>;
  /** Where the panel is mounted (e.g. `"/permissions"`); the provider fetches `{baseUrl}/api/me`. */
  baseUrl?: string;
  /** `credentials` for the `baseUrl` fetch. Default `"same-origin"`. */
  credentials?: RequestCredentials;
  /** Extra subject facts for the rules (`user.name`, `user.email`, `user.attributes`). */
  subject?: SubjectFacts;
  /** The rule context (`ctx`) when the catalog's rules read one. */
  ctx?: CtxOf<C>;
  /** Re-fetch every N ms (e.g. to pick up new grants). Off by default. */
  refreshInterval?: number;
  /** Called when a load fails (the last good snapshot is kept). */
  onError?: (error: unknown) => void;
  children?: React.ReactNode;
}

// oxlint-disable-next-line typescript/no-explicit-any -- variance: an ability's `can` is contravariant in the definition.
type AnyDefinition = any;

/** What {@link usePermissions} returns. */
export interface PermissionsContextValue<
  D extends Definition = AnyDefinition,
  R extends string = string,
  P extends string = string,
> {
  /** The current snapshot (`null` until the first load). */
  snapshot: PermissionsSnapshot<R, P> | null;
  /** The subject's ability, rebuilt from the snapshot (`null` until the first load). */
  ability: Ability<D, R, P, PermissionsSubject> | null;
  /** True until the first load settles. */
  loading: boolean;
  /** The last load error (the snapshot stays at its last good value). */
  error: unknown;
  /** Reload from `fetchSnapshot` / `baseUrl`. Resolves when the load settles. */
  refresh: () => Promise<void>;
  /** Replace the snapshot (e.g. after a sign-in, from your own data). */
  setSnapshot: (snapshot: PermissionsSnapshot<R, P> | null) => void;
}

/* ─── Snapshot → ability ────────────────────────────────────────────────────── */

/** A guest snapshot of a catalog: the guest role, no permissions. */
export function guestSnapshot<C extends AnyPermissionsCatalog>(
  catalog: C,
): PermissionsSnapshot<RoleOf<C>, PermissionOf<C>> {
  return { subject: { id: null, role: catalog.guestRole }, permissions: [] };
}

/**
 * Rebuild a subject's `Ability` from a snapshot with the shared catalog, exactly as the engine
 * does on the server (minus the storage read). Useful outside React (a worker, a test).
 */
export function abilityFromSnapshot<C extends AnyPermissionsCatalog>(
  catalog: C,
  snapshot: PermissionsSnapshot | null,
  options: { subject?: SubjectFacts; ctx?: CtxOf<C> } = {},
): Ability<DefinitionOf<C>, RoleOf<C>, PermissionOf<C>, PermissionsSubject> {
  const id = snapshot?.subject.id ?? null;
  const facts = options.subject ?? {};
  const user: PermissionsSubject | undefined =
    id === null
      ? undefined
      : {
          id,
          role: snapshot!.subject.role,
          ...(facts.name !== undefined ? { name: facts.name } : {}),
          ...(facts.email !== undefined ? { email: facts.email } : {}),
          ...(facts.attributes !== undefined ? { attributes: facts.attributes } : {}),
        };
  const createAbility = catalog.authorization.createAbility as (
    user: PermissionsSubject | undefined,
    facts: { permissions: readonly string[]; ctx?: unknown },
  ) => Ability<DefinitionOf<C>, RoleOf<C>, PermissionOf<C>, PermissionsSubject>;
  return createAbility(user, {
    permissions: snapshot?.permissions ?? [],
    ...(options.ctx !== undefined ? { ctx: options.ctx } : {}),
  });
}

/**
 * Decide `path` on an ability without throwing: an unknown path, a rule that throws, or a rule that
 * returns a Promise (a programming error, reported to the console) all deny.
 */
export function canWith(
  ability: Pick<Ability<Definition>, "checkUnknown"> | null | undefined,
  path: string,
  data?: unknown,
): boolean {
  if (!ability) return false;
  try {
    return ability.checkUnknown({ path, data }).type === "allowed";
  } catch (error) {
    if ((error as { name?: unknown } | null)?.name === "AsyncRuleError") {
      console.error(`[@xtandard/permissions/react] the rule at "${path}" is async:`, error);
    }
    return false;
  }
}

/* ─── Provider ──────────────────────────────────────────────────────────────── */

const Ctx = React.createContext<PermissionsContextValue | null>(null);

async function fetchMe(baseUrl: string, credentials: RequestCredentials) {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/me`, {
    credentials,
    headers: { accept: "application/json" },
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      message = body.message ?? body.error ?? message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  return (await res.json()) as PermissionsSnapshot;
}

/**
 * Holds the subject's snapshot and its ability for every hook and `<Can>` below it. Re-renders
 * only when the snapshot (or the subject facts / context) change.
 */
export function PermissionsProvider<C extends AnyPermissionsCatalog>({
  catalog,
  snapshot: initial,
  fetchSnapshot,
  baseUrl,
  credentials = "same-origin",
  subject,
  ctx,
  refreshInterval,
  onError,
  children,
}: PermissionsProviderProps<C>): React.ReactElement {
  const seeded = initial !== undefined;
  const [snapshot, setSnapshot] = React.useState<PermissionsSnapshot | null>(
    seeded ? (initial ?? guestSnapshot(catalog)) : null,
  );
  const [error, setError] = React.useState<unknown>(null);
  const [loading, setLoading] = React.useState(!seeded);

  // A new server-rendered snapshot (a navigation re-rendering the layout) replaces the state.
  const lastInitial = React.useRef(initial);
  if (lastInitial.current !== initial) {
    lastInitial.current = initial;
    if (initial !== undefined) setSnapshot(initial ?? guestSnapshot(catalog));
  }

  // Keep the latest source in a ref so `refresh` stays stable across renders.
  const source = React.useRef({ fetchSnapshot, baseUrl, credentials, onError });
  source.current = { fetchSnapshot, baseUrl, credentials, onError };

  const refresh = React.useCallback(async () => {
    const s = source.current;
    const load =
      s.fetchSnapshot ??
      (s.baseUrl !== undefined ? () => fetchMe(s.baseUrl!, s.credentials) : undefined);
    if (!load) {
      setLoading(false);
      return;
    }
    try {
      setSnapshot(await load());
      setError(null);
    } catch (e) {
      setError(e);
      s.onError?.(e);
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch on mount (and when the source changes) unless seeded by the server.
  React.useEffect(() => {
    if (!seeded) void refresh();
  }, [seeded, refresh, baseUrl, fetchSnapshot]);

  React.useEffect(() => {
    if (!refreshInterval || refreshInterval <= 0) return;
    const timer = setInterval(() => void refresh(), refreshInterval);
    return () => clearInterval(timer);
  }, [refresh, refreshInterval]);

  // Stable keys for the facts so an inline `subject={{ … }}` doesn't rebuild the ability every render.
  const subjectKey = JSON.stringify(subject ?? null);
  const ability = React.useMemo(
    () =>
      snapshot
        ? abilityFromSnapshot(catalog, snapshot, {
            ...(subject ? { subject } : {}),
            ...(ctx !== undefined ? { ctx } : {}),
          })
        : null,
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `subject` is tracked by its JSON key.
    [catalog, snapshot, subjectKey, ctx],
  );

  const value = React.useMemo<PermissionsContextValue>(
    () => ({ snapshot, ability, loading, error, refresh, setSnapshot }),
    [snapshot, ability, loading, error, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* ─── Hooks ─────────────────────────────────────────────────────────────────── */

/** The provider's state: snapshot, ability, loading, error, `refresh()`. Throws outside a provider. */
export function usePermissions(): PermissionsContextValue {
  const value = React.useContext(Ctx);
  if (!value) {
    throw new Error("usePermissions / useCan / <Can> must be used inside <PermissionsProvider>");
  }
  return value;
}

/** The subject's ability (`null` until the snapshot loads). */
export function useAbility(): Ability<AnyDefinition, string, string, PermissionsSubject> | null {
  return usePermissions().ability;
}

/**
 * `true` when the subject may do `path` (with `data` for rules that read it). Denies while the
 * snapshot loads, for an unknown path and when the rule throws.
 */
export function useCan(path: string, data?: unknown): boolean {
  const ability = useAbility();
  return canWith(ability, path, data);
}

/**
 * The full decision for `path`: the lib's `explain()` (role, the permissions the rules saw, and
 * whether a constant, a predicate, a throwing predicate or a missing rule decided). `null` while
 * the snapshot loads.
 */
export function useExplain(path: string, data?: unknown): CheckExplanation | null {
  const ability = useAbility();
  if (!ability) return null;
  try {
    return ability.explain({ path, data });
  } catch (error) {
    return {
      type: "denied",
      path,
      role: ability.role,
      permissions: [...ability.permissions],
      decidedBy: "threw",
      error,
    };
  }
}

/** Props for {@link Can}. */
export interface CanProps {
  /** The permix path, e.g. `"post.publish"`. */
  path: string;
  /** The checked resource, for rules that read it. */
  data?: unknown;
  /** Rendered when denied (and while loading unless `loading` is given). */
  fallback?: React.ReactNode;
  /** Rendered while the snapshot loads. Default: `fallback`. */
  loading?: React.ReactNode;
  /** Rendered when allowed; a function receives the decision. */
  children?: React.ReactNode | ((allowed: boolean) => React.ReactNode);
}

/**
 * Render `children` when the subject may do `path`, `fallback` otherwise. A function child is
 * always rendered with the decision: `<Can path="post.delete">{(ok) => <Button disabled={!ok} />}</Can>`.
 */
export function Can({ path, data, fallback = null, loading, children }: CanProps): React.ReactNode {
  const state = usePermissions();
  const allowed = canWith(state.ability, path, data);
  if (typeof children === "function") return children(allowed);
  if (state.loading && !state.ability && loading !== undefined) return loading;
  return allowed ? (children ?? null) : fallback;
}

/* ─── Typed bindings ────────────────────────────────────────────────────────── */

/** The typed hooks of one catalog (see {@link createPermissionsReact}). */
export interface PermissionsReact<C extends AnyPermissionsCatalog> {
  PermissionsProvider: (props: PermissionsProviderProps<C>) => React.ReactElement;
  usePermissions: () => PermissionsContextValue<DefinitionOf<C>, RoleOf<C>, PermissionOf<C>>;
  useAbility: () => Ability<DefinitionOf<C>, RoleOf<C>, PermissionOf<C>, PermissionsSubject> | null;
  useCan: <Path extends RulesPaths<DefinitionOf<C>>>(
    path: Path,
    data?: PathData<DefinitionOf<C>, Path>,
  ) => boolean;
  useExplain: <Path extends RulesPaths<DefinitionOf<C>>>(
    path: Path,
    data?: PathData<DefinitionOf<C>, Path>,
  ) => CheckExplanation<RoleOf<C>, PermissionOf<C>> | null;
  Can: <Path extends RulesPaths<DefinitionOf<C>>>(
    props: Omit<CanProps, "path" | "data"> & { path: Path; data?: PathData<DefinitionOf<C>, Path> },
  ) => React.ReactNode;
}

/**
 * Bind the hooks to a catalog's types once: paths are checked against the permix definition and
 * `data` is typed per path. The runtime is the same as the untyped exports.
 *
 * ```ts
 * export const { PermissionsProvider, useCan, Can } = createPermissionsReact<typeof permissions>();
 * useCan("post.publish", post); // typed
 * ```
 */
export function createPermissionsReact<C extends AnyPermissionsCatalog>(): PermissionsReact<C> {
  return {
    PermissionsProvider,
    usePermissions,
    useAbility,
    useCan,
    useExplain,
    Can,
  } as unknown as PermissionsReact<C>;
}
