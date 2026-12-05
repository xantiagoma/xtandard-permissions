/**
 * Hono adapter: `permissionsPanel()` returns a Hono sub-app serving the panel (compose with
 * `app.route(path, panel)`), and `requirePermission()` is a guard middleware setting
 * `c.var.permission`.
 *
 * Import from `@xtandard/permissions/hono`.
 *
 * @module hono
 */

export * from "./adapters/hono.ts";
