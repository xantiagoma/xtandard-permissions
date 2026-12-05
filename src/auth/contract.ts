/**
 * Authentication contract of the panel. Answers: "Who is this request from?"
 *
 * The kit's `AuthProvider`: `none` / `basic` / `delegated` ship here; a `PermissionsAuthProvider`
 * (better-auth, session, JWT) plugs in through `toKitAuth(provider, perms)` (ADR 0006).
 *
 * @module
 */

export type { AuthProvider, Principal } from "@xtandard/kit/auth";
