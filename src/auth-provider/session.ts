/**
 * A generic session getter as a {@link PermissionsAuthProvider} (ADR 0006): you say how to load the
 * session for a request and how to read a subject from it. Covers Auth.js, Clerk, Lucia-style
 * session tables and home-grown cookies in a few lines (recipes below and in `docs/AUTH.md`).
 *
 * @example Auth.js (Next.js) — the role exists only if your `jwt`/`session` callbacks copy it
 * ```ts
 * import { auth } from "@/auth";
 * sessionProvider({
 *   getSession: () => auth(),
 *   map: (s) => (s.user?.id ? { id: s.user.id, role: s.user.role, name: s.user.name, email: s.user.email } : null),
 * });
 * ```
 *
 * @example Auth.js (any framework, `@auth/core`)
 * ```ts
 * import { Auth } from "@auth/core";
 * sessionProvider({
 *   getSession: async (request) => {
 *     const url = new URL("/auth/session", request.url); // your Auth.js basePath
 *     const res = await Auth(new Request(url, { headers: request.headers }), authConfig);
 *     const data = await res.json();
 *     return data && Object.keys(data).length ? data : null;
 *   },
 *   map: (s) => (s.user?.id ? { id: s.user.id, role: s.user.role } : null),
 * });
 * ```
 *
 * @example Clerk (`@clerk/backend`) — `orgRole` is namespaced (`"org:admin"`)
 * ```ts
 * sessionProvider({
 *   getSession: async (request) => {
 *     const state = await clerkClient.authenticateRequest(request, { authorizedParties });
 *     return state.isAuthenticated ? state.toAuth() : null;
 *   },
 *   map: (a) => ({ id: a.userId, role: a.orgRole ?? a.sessionClaims?.metadata?.role }),
 *   mapRole: { "org:admin": "admin", "org:member": "member" },
 * });
 * ```
 *
 * @example Lucia-style session table
 * ```ts
 * sessionProvider({
 *   getSession: (request) => {
 *     const token = parseCookie(request.headers.get("cookie"))["session"];
 *     return token ? validateSessionToken(token) : null; // → { session, user } | null
 *   },
 *   map: ({ user }) => ({ id: user.id, role: user.role, email: user.email }),
 * });
 * ```
 *
 * @module
 */

import {
  identity,
  mappedLookup,
  normalizeRoles,
  type PermissionsAuthProvider,
  type ProviderRoleOptions,
  type SubjectIdentity,
  type SubjectLookupFn,
} from "./contract.ts";

/** Options for {@link sessionProvider}. */
export interface SessionProviderOptions<S> extends ProviderRoleOptions {
  /** Load the session for a request. `null`/`undefined` = no session. Throwing = 500. */
  getSession(request: Request): S | null | undefined | Promise<S | null | undefined>;
  /**
   * Read the subject from a session. Return `null`/`undefined` when the session has no usable user
   * (e.g. an Auth.js session without `user.id`). `role` may be a string, a comma list or an array;
   * it is split and passed through `mapRole`.
   */
  map(session: S, request: Request): SubjectIdentity | null | undefined;
  /**
   * Look a subject up by id without a session (your user table, your auth library's admin API).
   * Becomes the provider's `lookupSubject`; `role` is split and mapped like `map`'s. ADR 0014.
   */
  lookup?: SubjectLookupFn;
}

/** A {@link PermissionsAuthProvider} from a session getter and a mapping. */
export function sessionProvider<S>(options: SessionProviderOptions<S>): PermissionsAuthProvider {
  const provider: PermissionsAuthProvider = {
    async getSubject(request) {
      const session = await options.getSession(request);
      if (session === null || session === undefined) return null;
      const mapped = options.map(session, request);
      if (!mapped) return null;
      return identity({ ...mapped, role: normalizeRoles(mapped.role, options.mapRole) });
    },
  };
  if (options.canManage) provider.canManage = options.canManage;
  if (options.lookup) provider.lookupSubject = mappedLookup(options.lookup, options.mapRole);
  return provider;
}
