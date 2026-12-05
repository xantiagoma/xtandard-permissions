/**
 * better-auth as the permissions auth provider: `betterAuthProvider(auth, { mapRole?, canManage?,
 * roleSource? })`. The subject is the better-auth user; the role is the admin plugin's `user.role`
 * (comma-separated) or the active organization member role. `provider.lookupSubject(id)` reads a
 * user by id (no session) for `createPermissions({ roleSource: "external", lookupSubject })`.
 *
 * Import from `@xtandard/permissions/auth/better-auth`. No runtime import of better-auth.
 *
 * @module auth/better-auth
 */

export {
  asBetterAuthSession,
  betterAuthProvider,
  type BetterAuthLike,
  type BetterAuthPermissionsProvider,
  type BetterAuthSource,
  type BetterAuthProviderOptions,
  type BetterAuthSessionLike,
} from "./auth-provider/better-auth.ts";
export * from "./auth-provider/index.ts";
