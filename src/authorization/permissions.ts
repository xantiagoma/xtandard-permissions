/**
 * Authorize **another** xtandard panel (webhooks, flags, audit, entitlements…) with this catalog
 * (ADR 0011): {@link permissionsAuthorization} maps each of that panel's actions to a permission
 * path of your catalog and asks the engine, through the kit's `delegatedAuthorization`.
 *
 * The principal becomes the subject: the identity `toKitAuth` attached (`metadata.subject`) when
 * present, else `{ id, role: principal.roles, name, email }`. An unmapped action is denied.
 *
 * @module
 */

import type { Principal } from "@xtandard/kit/auth";
import type { AuthorizationProvider, AuthorizeInput } from "@xtandard/kit/authorization";
import { delegatedAuthorization } from "@xtandard/kit/authorization/delegated";
import { identityOf, subjectOf } from "../auth-provider/kit.ts";
import type { SubjectIdentity } from "../catalog.ts";
import type { AnyPermissions } from "../engine.ts";

/** What one panel action maps to: a path, a path plus the data its rule reads, or deny. */
export type PermissionTarget = string | { path: string; data?: unknown } | null | undefined | false;

/**
 * Panel action → permission path. A record (`{ "endpoint:write": "webhooks.manage" }`) or a
 * function of the full input (to pass the resource as the rule's data).
 */
export type PermissionsAuthorizationMap<Action extends string, Resource> =
  | Partial<Record<Action, PermissionTarget>>
  | ((input: AuthorizeInput<Action, Resource>) => PermissionTarget | Promise<PermissionTarget>);

/** Options for {@link permissionsAuthorization}. */
export interface PermissionsAuthorizationOptions<Action extends string, Resource> {
  /** Override how a principal becomes a subject (default: see the module doc). */
  subject?(
    principal: Principal,
    input: AuthorizeInput<Action, Resource>,
  ): SubjectIdentity | null | Promise<SubjectIdentity | null>;
  /** The rules' `ctx`, for catalogs that need app facts. */
  ctx?(input: AuthorizeInput<Action, Resource>): unknown;
}

/**
 * The subject identity of a kit principal: the one `toKitAuth` attached, else the principal's own
 * id, roles, name and email.
 */
export function principalIdentity(principal: Principal): SubjectIdentity {
  const attached = subjectOf(principal);
  const reported = identityOf(principal);
  const out: SubjectIdentity = { id: principal.id, role: principal.roles ?? null };
  if (attached && attached.id === principal.id) {
    // The provider's own role (not the resolved one), so the engine reports its true roleSource.
    if (!reported || reported.id !== principal.id) out.role = attached.role;
    else if (reported.role === undefined)
      delete out.role; // the engine looks it up (cached)
    else out.role = reported.role;
    if (attached.attributes !== undefined) out.attributes = attached.attributes;
  }
  const name = attached?.name ?? principal.name;
  const email = attached?.email ?? principal.email;
  if (name !== undefined) out.name = name;
  if (email !== undefined) out.email = email;
  return out;
}

/**
 * Build a kit `AuthorizationProvider` that decides another panel's actions with this catalog.
 *
 * @example
 * ```ts
 * import { permissionsAuthorization } from "@xtandard/permissions/authorization/permissions";
 * import { createFetchHandler as webhooksPanel } from "@xtandard/webhooks";
 *
 * webhooksPanel({
 *   auth, // the same kit auth, e.g. toKitAuth(betterAuthProvider(auth), perms).auth
 *   authorization: permissionsAuthorization(perms, {
 *     "endpoint:read": "webhooks.read",
 *     "endpoint:write": "webhooks.manage",
 *   }),
 * });
 * ```
 */
export function permissionsAuthorization<Action extends string = string, Resource = unknown>(
  perms: AnyPermissions,
  map: PermissionsAuthorizationMap<Action, Resource>,
  options: PermissionsAuthorizationOptions<Action, Resource> = {},
): AuthorizationProvider<Action, Resource> {
  return delegatedAuthorization<Action, Resource>({
    async authorize(input) {
      if (!input.principal) return false;
      const target =
        typeof map === "function"
          ? await map(input)
          : Object.hasOwn(map, input.action)
            ? map[input.action]
            : undefined;
      if (!target) return false;
      const { path, data } =
        typeof target === "string" ? { path: target, data: undefined } : target;
      const subject = options.subject
        ? await options.subject(input.principal, input)
        : principalIdentity(input.principal);
      if (!subject) return false;
      const facts = options.ctx ? [{ ctx: options.ctx(input) }] : [];
      const ability = await perms.ability(subject, ...(facts as []));
      return (await ability.checkAsync(path, data)).allowed;
    },
  });
}
