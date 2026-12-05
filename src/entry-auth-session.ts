/**
 * A generic session getter as the permissions auth provider: `sessionProvider({ getSession(request),
 * map(session) })`. Recipes for Auth.js, Clerk and Lucia-style session tables are in the module
 * docs and `docs/AUTH.md`.
 *
 * Import from `@xtandard/permissions/auth/session`.
 *
 * @module auth/session
 */

export { sessionProvider, type SessionProviderOptions } from "./auth-provider/session.ts";
export * from "./auth-provider/contract.ts";
export * from "./auth-provider/kit.ts";
