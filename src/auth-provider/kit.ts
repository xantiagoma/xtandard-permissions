/**
 * Adapt a {@link PermissionsAuthProvider} to the kit's `AuthProvider` + `AuthorizationProvider`, so
 * the panel, the router and the framework adapters use it unchanged (ADR 0006).
 *
 * @module
 */

import type { AuthProvider, Principal } from "@xtandard/kit/auth";
import type { AuthorizationProvider, AuthorizeInput } from "@xtandard/kit/authorization";
import { NoSubjectError } from "../errors.ts";
import type { PermissionsAuthProvider, PermissionsSubject, SubjectIdentity } from "./contract.ts";

/** What {@link toKitAuth} needs from the engine (structural, so a test double works too). */
export interface KitAuthEngine {
  readonly catalog: { isManagerRole(role: unknown): boolean };
  /** Resolves the effective role: the stored role if any, else the provider's, parsed. */
  snapshot(subject: SubjectIdentity): Promise<{ subject: { id: string | null; role: string } }>;
}

/** Options for {@link toKitAuth}. */
export interface ToKitAuthOptions {
  /**
   * May this subject use the panel's read actions (catalog, subjects, grants, history, the check
   * playground)? Default: the same answer as `canManage` — the panel shows every subject's grants.
   */
  canRead?(subject: PermissionsSubject, request: Request): boolean | Promise<boolean>;
  /** Which actions write state. Default: `grants:write` and `roles:write` (ADR 0008). */
  isMutating?(action: string): boolean;
}

/** The kit providers built by {@link toKitAuth}. */
export interface KitAuth {
  auth: AuthProvider;
  authorization: AuthorizationProvider;
  /** Resolve the caller as a {@link PermissionsSubject} (effective role), or `null`. */
  subject(request: Request): Promise<PermissionsSubject | null>;
  /** The resolved manage decision for a subject (provider `canManage`, else `managerRoles`). */
  canManage(subject: PermissionsSubject, request: Request): Promise<boolean>;
}

const DEFAULT_MUTATING: ReadonlySet<string> = new Set(["grants:write", "roles:write"]);

/** The `PermissionsSubject` a kit principal built by {@link toKitAuth} carries, if any. */
export function subjectOf(principal: Principal | null | undefined): PermissionsSubject | null {
  const meta = principal?.metadata as { subject?: PermissionsSubject } | undefined;
  return meta?.subject ?? null;
}

/**
 * The identity the auth provider reported for a kit principal built by {@link toKitAuth} (its raw
 * role, before the engine resolved it), if any.
 */
export function identityOf(principal: Principal | null | undefined): SubjectIdentity | null {
  const meta = principal?.metadata as { identity?: SubjectIdentity } | undefined;
  return meta?.identity ?? null;
}

/**
 * Build the kit `auth` + `authorization` pair from a provider and the engine.
 *
 * - `auth.authenticate` → principal `{ id, name, email, roles: [effectiveRole], metadata: { subject } }`.
 * - `authorization.authorize` → no principal: deny; mutating actions: `canManage`; read actions:
 *   `canRead` (default `canManage`).
 *
 * @example
 * ```ts
 * const { auth, authorization } = toKitAuth(betterAuthProvider(auth), perms);
 * createFetchHandler({ permissions: perms, auth, authorization });
 * ```
 */
export function toKitAuth(
  provider: PermissionsAuthProvider,
  perms: KitAuthEngine,
  options: ToKitAuthOptions = {},
): KitAuth {
  const isMutating = options.isMutating ?? ((action: string) => DEFAULT_MUTATING.has(action));

  const caller = async (
    request: Request,
  ): Promise<{ subject: PermissionsSubject; identity: SubjectIdentity } | null> => {
    const found = await provider.getSubject(request);
    if (found === null || found === undefined) return null;
    if (typeof found.id !== "string" || found.id === "") {
      throw new NoSubjectError("the auth provider returned an identity with an empty id");
    }
    const { subject: resolved } = await perms.snapshot(found);
    const out: PermissionsSubject = { id: found.id, role: resolved.role };
    if (found.name !== undefined) out.name = found.name;
    if (found.email !== undefined) out.email = found.email;
    if (found.attributes !== undefined) out.attributes = found.attributes;
    return { subject: out, identity: found };
  };

  const subject = async (request: Request): Promise<PermissionsSubject | null> =>
    (await caller(request))?.subject ?? null;

  const canManage = async (s: PermissionsSubject, request: Request): Promise<boolean> =>
    provider.canManage
      ? (await provider.canManage(s, request)) === true
      : perms.catalog.isManagerRole(s.role);

  const canRead = async (s: PermissionsSubject, request: Request): Promise<boolean> =>
    options.canRead ? (await options.canRead(s, request)) === true : canManage(s, request);

  const auth: AuthProvider = {
    async authenticate(request) {
      const found = await caller(request);
      if (!found) return null;
      const s = found.subject;
      const principal: Principal = {
        id: s.id,
        roles: [s.role],
        metadata: { subject: s, identity: found.identity },
      };
      if (s.name !== undefined) principal.name = s.name;
      if (s.email !== undefined) principal.email = s.email;
      return principal;
    },
  };

  const authorization: AuthorizationProvider = {
    async authorize({ principal, action, request }: AuthorizeInput) {
      if (!principal) return false;
      const s = subjectOf(principal) ?? (await subject(request));
      if (!s) return false;
      return isMutating(action) ? canManage(s, request) : canRead(s, request);
    },
  };

  return { auth, authorization, subject, canManage };
}
