/**
 * Role-based {@link AuthorizationProvider} for the panel: each panel role maps to the
 * {@link PermissionsAction}s it grants; an action is allowed when any of the principal's roles
 * grants it. These are **panel operator** roles (what `basicAuth` users carry), not the catalog's
 * roles: to let the catalog decide who manages grants, use `toKitAuth(provider, perms)`.
 *
 * Without a `policy`, {@link DEFAULT_ROLE_POLICY} applies:
 *
 * | Role      | Grants                                                                             |
 * | --------- | ---------------------------------------------------------------------------------- |
 * | `viewer`  | read the catalog, subjects, grants, relationships and history; run the playground |
 * | `manager` | viewer + `grants:write` (grant / revoke) + `relationships:write`                   |
 * | `admin`   | `"*"`: everything, role assignments included                                       |
 *
 * `readonly` denies every mutating action regardless of role.
 *
 * @module
 */

import {
  rolesAuthorization as kitRoles,
  type RolePolicy as KitRolePolicy,
} from "@xtandard/kit/authorization/roles";
import {
  ALL_ACTIONS,
  isMutatingAction,
  type AuthorizationProvider,
  type PermissionsAction,
  type PermissionsResource,
} from "./contract.ts";

export { ALL_ACTIONS };

/** Every read action (the non-mutating subset of {@link ALL_ACTIONS}). */
export const READ_ACTIONS: readonly PermissionsAction[] = ALL_ACTIONS.filter(
  (action) => !isMutatingAction(action),
);

/** A role policy: each role maps to an explicit action list or the `"*"` wildcard. */
export type RolePolicy = KitRolePolicy<PermissionsAction>;

/** Read the catalog, subjects, grants, relationships and history; run the check playground. */
export const VIEWER_ACTIONS: readonly PermissionsAction[] = READ_ACTIONS;

/** Viewer + grant and revoke, write and delete relationships. */
export const MANAGER_ACTIONS: readonly PermissionsAction[] = [
  ...READ_ACTIONS,
  "grants:write",
  "relationships:write",
];

/** The default role policy (see the module table). */
export const DEFAULT_ROLE_POLICY: RolePolicy = {
  viewer: VIEWER_ACTIONS,
  manager: MANAGER_ACTIONS,
  admin: "*",
};

/** Options for {@link rolesAuthorization}. */
export interface RolesAuthorizationOptions {
  /** Role → granted actions (`"*"` = all). Default {@link DEFAULT_ROLE_POLICY}. */
  policy?: RolePolicy;
  /** Deny every mutating action regardless of roles. Default `false`. */
  readonly?: boolean;
}

/**
 * Create a role-based {@link AuthorizationProvider}. Order: readonly + mutating → deny; no
 * principal → deny; any role grants the action → allow; else deny.
 *
 * @example
 * ```ts
 * import { rolesAuthorization } from "@xtandard/permissions/authorization/roles";
 *
 * rolesAuthorization(); // viewer / manager / admin
 * rolesAuthorization({ policy: { support: ["subjects:read", "grants:read", "grants:write"] } });
 * ```
 */
export function rolesAuthorization(options: RolesAuthorizationOptions = {}): AuthorizationProvider {
  return kitRoles<PermissionsAction, PermissionsResource>({
    policy: options.policy ?? DEFAULT_ROLE_POLICY,
    actions: { isMutatingAction },
    readonly: options.readonly,
  });
}
