/**
 * Authorize another xtandard panel (webhooks, flags, audit, entitlements…) with this catalog:
 * `permissionsAuthorization(perms, { "endpoint:write": "webhooks.manage" })` maps each of its
 * actions to a permission path (ADR 0011).
 *
 * Import from `@xtandard/permissions/authorization/permissions`.
 *
 * @module authorization/permissions
 */

export * from "./authorization/permissions.ts";
