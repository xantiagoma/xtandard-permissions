/**
 * The better-auth **client plugin** (ADR 0007): `authClient.permissions.me()`, `.check()`,
 * `.list()`, `.grant()`, `.revoke()`, `.history()` and `.relation()` (ReBAC), typed from the server plugin through
 * `$InferServerPlugin`. Type-only link to the server: no server code reaches the browser bundle.
 *
 * @module
 */

import type { AnyPermissions } from "../engine.ts";
import { PERMISSIONS_ERROR_CODES } from "./error-codes.ts";
import type { PermissionsPlugin } from "./server.ts";

/**
 * The client plugin. Pass the engine type to get your catalog's types in responses.
 *
 * @example
 * ```ts
 * import { createAuthClient } from "better-auth/react";
 * import { permissionsClient } from "@xtandard/permissions/better-auth/client";
 * import type { perms } from "./server/permissions";
 *
 * export const authClient = createAuthClient({ plugins: [permissionsClient<typeof perms>()] });
 * const { data } = await authClient.permissions.check({ path: "post.publish" });
 * ```
 */
export const permissionsClient = <P extends AnyPermissions = AnyPermissions>() => ({
  id: "xtandard-permissions",
  $InferServerPlugin: {} as PermissionsPlugin<P>,
  pathMethods: {
    "/permissions/me": "GET" as const,
    "/permissions/list": "GET" as const,
    "/permissions/history": "GET" as const,
  },
  $ERROR_CODES: PERMISSIONS_ERROR_CODES,
});
