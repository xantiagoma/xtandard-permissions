/**
 * The better-auth server plugin: `permissions({ engine, canManage?, mapSubject?, mapRole? })` mounts
 * `/permissions/{me,check,list,grant,revoke,history}` on a `betterAuth()` instance.
 *
 * Import from `@xtandard/permissions/better-auth`. Needs the optional peer `better-auth`.
 *
 * @module better-auth
 */

export {
  permissions,
  PERMISSIONS_ERROR_CODES,
  type PermissionsPlugin,
  type PermissionsPluginOptions,
} from "./better-auth/server.ts";
export {
  betterAuthProvider,
  type BetterAuthLike,
  type BetterAuthProviderOptions,
  type BetterAuthSessionLike,
} from "./auth-provider/better-auth.ts";
