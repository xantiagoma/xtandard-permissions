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
} from "./contract.ts";

/** The part of a `betterAuth()` instance this provider calls (structural). */
export interface BetterAuthLike {
  api: {
    /** `auth.api.getSession({ headers })` → `{ session, user } | null`. */
    getSession(context: { headers: Headers }): Promise<unknown>;
    /** Organization plugin: `auth.api.getActiveMemberRole({ headers })` → `{ role }`. */
    getActiveMemberRole?(context: { headers: Headers }): Promise<unknown>;
  };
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
 * A {@link PermissionsAuthProvider} over a `betterAuth()` instance.
 *
 * @example
 * ```ts
 * import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
 *
 * const provider = betterAuthProvider(auth, { mapRole: { user: "member" } });
 * const { auth: kitAuth, authorization } = toKitAuth(provider, perms);
 * ```
 */
export function betterAuthProvider(
  auth: BetterAuthLike,
  options: BetterAuthProviderOptions = {},
): PermissionsAuthProvider {
  assertRoleSource(auth, options);
  const provider: PermissionsAuthProvider = {
    async getSubject(request) {
      const session = asBetterAuthSession(await auth.api.getSession({ headers: request.headers }));
      if (!session) return null;
      return betterAuthIdentity(auth, session, request.headers, options);
    },
  };
  if (options.canManage) provider.canManage = options.canManage;
  return provider;
}
