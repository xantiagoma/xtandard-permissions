/**
 * Bun adapter. The handler is already web-standard: the panel is a passthrough for
 * `Bun.serve({ fetch })`; the guard wraps a route handler.
 *
 * ```ts
 * import { permissionsPanel, requirePermission } from "@xtandard/permissions/bun";
 *
 * const panel = permissionsPanel({ permissions: perms, provider, basePath: "/permissions" });
 * const canRefund = requirePermission(perms, "billing.refund", { provider });
 *
 * Bun.serve({
 *   routes: {
 *     "/permissions/*": panel.fetch,
 *     "/api/refund": canRefund(async (req, decision) => Response.json({ ok: true })),
 *   },
 * });
 * ```
 *
 * @module
 */

import type { AnyPermissions } from "../engine.ts";
import type { Definition } from "../policy.ts";
import type { CheckResult } from "../schema.ts";
import {
  createFetchHandler,
  type CreateFetchHandlerResult,
  type PermissionsPanelOptions,
} from "../server/create-fetch-handler.ts";
import { guardEngine, guardFetch, type PathOf, type RequirePermissionOptions } from "./guard.ts";

/** Create a Bun-ready panel handler (`fetch` + `engine` + `openapi`). */
export function permissionsPanel<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
>(options: PermissionsPanelOptions<D, R, P, X>): CreateFetchHandlerResult<D, R, P, X> {
  return createFetchHandler(options);
}

/** A Bun route handler that also receives the allowing decision. */
export type GuardedBunHandler = (
  request: Request,
  decision: CheckResult,
) => Response | Promise<Response>;

/**
 * Guard a Bun route: resolve the subject from the `Request`, decide `path`, answer `401` / `403`
 * JSON when denied, otherwise call the handler with the decision.
 */
export function requirePermission<E extends AnyPermissions>(
  engine: E,
  path: PathOf<E>,
  options: RequirePermissionOptions<Request>,
): (handler: GuardedBunHandler) => (request: Request) => Promise<Response> {
  return (handler) => guardFetch(guardEngine(engine), path, options, handler);
}

export type { CreateFetchHandlerResult, PermissionsPanelOptions, RequirePermissionOptions };
