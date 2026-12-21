/**
 * Framework-independent CORS for the mounted panel: with a `cors` option, the handler answers
 * `OPTIONS` preflights itself and decorates every response, so a cross-origin SPA (or
 * `/api/me` from another origin) works whatever the host framework does. The kit's. The CSRF
 * check (on by default) trusts the same origins.
 *
 * @module
 */

export type { CorsOptions as PermissionsCorsOptions } from "@xtandard/kit/server";
export type { CsrfOptions as PermissionsCsrfOptions } from "@xtandard/kit/server";
