/**
 * better-auth as a {@link PermissionsAuthProvider} (ADR 0006/0007). The subject is the better-auth
 * user; the role comes from the admin plugin's `user.role` (comma-separated, e.g. `"admin,user"`)
 * or, with `roleSource: "organization"`, from the caller's member role in the active organization.
 *
 * No runtime import of better-auth: `auth` is typed structurally, so any `betterAuth()` instance
 * (with or without plugins) is accepted.
 *
 * @module
 */

import {
  identity,
  normalizeRoles,
  stringField,
  type PermissionsAuthProvider,
  type ProviderRoleOptions,
  type SubjectIdentity,
} from "./contract.ts";

/** The part of a `betterAuth()` instance this provider calls (structural). */
export interface BetterAuthLike {
  api: {
    /** `auth.api.getSession({ headers })` → `{ session, user } | null`. */
    getSession(context: { headers: Headers }): Promise<unknown>;
    /** Organization plugin: `auth.api.getActiveMemberRole({ headers })` → `{ role }`. */
    getActiveMemberRole?(context: { headers: Headers }): Promise<unknown>;
  };
  /**
   * `auth.$context`: its `internalAdapter.findUserById(id)` backs `lookupSubject` (server-side, no
   * headers). Every `betterAuth()` instance has it.
   */
  $context?: PromiseLike<{
    internalAdapter: { findUserById(id: string): Promise<unknown> };
  }>;
}

/** {@link betterAuthProvider}'s provider: `lookupSubject` is always there. */
export interface BetterAuthPermissionsProvider extends PermissionsAuthProvider {
  /**
   * The better-auth user by id (`internalAdapter.findUserById`), its admin-plugin `user.role` split
   * and mapped like `getSubject`'s; `null` for an unknown id. With `roleSource: "organization"`
   * the role is `null` (an organization role needs a session's active organization).
   */
  lookupSubject(id: string): Promise<SubjectIdentity | null>;
}

/** The session shape the provider reads (a structural subset of better-auth's). */
export interface BetterAuthSessionLike {
  user: {
    id: string;
    name?: string | null;
    email?: string | null;
    role?: string | string[] | null;
    [key: string]: unknown;
  };
  session: { activeOrganizationId?: string | null; [key: string]: unknown };
}

/** Options for {@link betterAuthProvider}. */
export interface BetterAuthProviderOptions extends ProviderRoleOptions {
  /**
   * Where the raw role comes from. `"user"` (default): the admin plugin's `user.role`.
   * `"organization"`: the caller's role in `session.activeOrganizationId` (organization plugin);
   * without an active organization the role is empty (the catalog's `defaultRole`).
   */
  roleSource?: "user" | "organization";
  /** Extra subject attributes from the session (merged after `activeOrganizationId`). */
  attributes?(session: BetterAuthSessionLike): Record<string, unknown> | undefined;
}

/** Narrow better-auth's `getSession` result. */
export function asBetterAuthSession(value: unknown): BetterAuthSessionLike | null {
  if (!value || typeof value !== "object") return null;
  const { user, session } = value as { user?: unknown; session?: unknown };
  if (!stringField(user, "id") || !session || typeof session !== "object") return null;
  return value as BetterAuthSessionLike;
}

/**
 * Resolve the raw role for a better-auth session (shared with the server plugin).
 * @internal
 */
export async function betterAuthRole(
  auth: BetterAuthLike,
  session: BetterAuthSessionLike,
  headers: Headers,
  options: BetterAuthProviderOptions,
): Promise<string[] | null> {
  if (options.roleSource !== "organization")
    return normalizeRoles(session.user.role, options.mapRole);
  if (!session.session.activeOrganizationId) return null;
  const member = await auth.api.getActiveMemberRole!({ headers });
  return normalizeRoles((member as { role?: unknown } | null)?.role, options.mapRole);
}

/**
 * The subject identity of a better-auth session (shared with the server plugin).
 * @internal
 */
export async function betterAuthIdentity(
  auth: BetterAuthLike,
  session: BetterAuthSessionLike,
  headers: Headers,
  options: BetterAuthProviderOptions,
) {
  const attributes: Record<string, unknown> = {};
  const org = session.session.activeOrganizationId;
  if (typeof org === "string" && org) attributes.activeOrganizationId = org;
  Object.assign(attributes, options.attributes?.(session));
  return identity({
    id: session.user.id,
    role: await betterAuthRole(auth, session, headers, options),
    name: stringField(session.user, "name"),
    email: stringField(session.user, "email"),
    attributes,
  });
}

/** Throw early when `roleSource: "organization"` is used without the organization plugin. */
export function assertRoleSource(auth: BetterAuthLike, options: BetterAuthProviderOptions): void {
  if (options.roleSource === "organization" && typeof auth.api.getActiveMemberRole !== "function") {
    throw new TypeError(
      'betterAuthProvider: roleSource "organization" needs better-auth\'s organization plugin (auth.api.getActiveMemberRole)',
    );
  }
}

/**
 * The identity of a better-auth user looked up by id (shared with tests).
 * @internal
 */
export async function betterAuthLookup(
  auth: BetterAuthLike,
  id: string,
  options: BetterAuthProviderOptions,
): Promise<SubjectIdentity | null> {
  if (!auth.$context) {
    throw new TypeError(
      "betterAuthProvider: lookupSubject needs auth.$context (pass the betterAuth() instance)",
    );
  }
  const context = await auth.$context;
  const user = await context.internalAdapter.findUserById(id);
  const userId = stringField(user, "id");
  if (!userId) return null;
  const raw = (user as { role?: unknown }).role;
  return identity({
    id: userId,
    role: options.roleSource === "organization" ? null : normalizeRoles(raw, options.mapRole),
    name: stringField(user, "name"),
    email: stringField(user, "email"),
  });
}

/**
 * A `betterAuth()` instance, or a getter for one. Pass a getter when the instance is built **after**
 * the engine, which is the usual setup: `betterAuth({ plugins: [permissions({ engine })] })` needs
 * the engine, and the engine's `externalRoles(betterAuthProvider(...))` needs `auth`. The getter is
 * called only when a request or a lookup runs, by which time `auth` exists.
 */
export type BetterAuthSource = BetterAuthLike | (() => BetterAuthLike);

/**
 * A {@link PermissionsAuthProvider} over a `betterAuth()` instance, with `lookupSubject` (ADR 0014).
 *
 * @example
 * ```ts
 * import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
 *
 * const provider = betterAuthProvider(auth, { mapRole: { user: "member" } });
 * const { auth: kitAuth, authorization } = toKitAuth(provider, perms);
 * ```
 *
 * @example Engine first, `auth` later (the better-auth plugin needs the engine)
 * ```ts
 * const perms = createPermissions({
 *   catalog,
 *   storage,
 *   ...externalRoles(betterAuthProvider(() => auth)),
 * });
 * export const auth = betterAuth({ plugins: [permissions({ engine: perms })] });
 * ```
 */
export function betterAuthProvider(
  source: BetterAuthSource,
  options: BetterAuthProviderOptions = {},
): BetterAuthPermissionsProvider {
  let checked = false;
  const resolve = (): BetterAuthLike => {
    const auth = typeof source === "function" ? source() : source;
    if (!auth || typeof auth !== "object" || !auth.api) {
      throw new Error(
        "betterAuthProvider: the auth getter returned no betterAuth() instance yet (call it only after `auth` is created)",
      );
    }
    if (!checked) {
      assertRoleSource(auth, options);
      checked = true;
    }
    return auth;
  };
  // An instance passed directly is validated now, as before; a getter is validated on first use.
  if (typeof source !== "function") resolve();
  const provider: BetterAuthPermissionsProvider = {
    async getSubject(request) {
      const auth = resolve();
      const session = asBetterAuthSession(await auth.api.getSession({ headers: request.headers }));
      if (!session) return null;
      return betterAuthIdentity(auth, session, request.headers, options);
    },
    lookupSubject: async (id) => betterAuthLookup(resolve(), id, options),
  };
  if (options.canManage) provider.canManage = options.canManage;
  return provider;
}
