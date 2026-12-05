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
import {
  guardEngine,
  guardFetch,
  guardFetchRelation,
  relationGuardEngine,
  type PathOf,
  type RelationDecision,
  type RelationObjectInput,
  type RequirePermissionOptions,
  type RequireRelationOptions,
} from "./guard.ts";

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

/** A Bun route handler that also receives the allowing relationship decision. */
export type RelationGuardedBunHandler = (
  request: Request,
  decision: RelationDecision,
) => Response | Promise<Response>;

/**
 * Guard a Bun route with a relationship (ReBAC): the caller (`user:{id}` unless `subjectRef`) must
 * have `relation` on the object (fixed, or from the request). `401` / `403` JSON when denied.
 *
 * ```ts
 * const canEdit = requireRelation(perms, "editor", (req) => `doc:${new URL(req.url).searchParams.get("id")}`, { provider });
 * Bun.serve({ routes: { "/api/doc": { PUT: canEdit((req, decision) => Response.json(decision)) } } });
 * ```
 */
export function requireRelation<E extends AnyPermissions>(
  engine: E,
  relation: string,
  object: RelationObjectInput<Request>,
  options: RequireRelationOptions<Request>,
): (handler: RelationGuardedBunHandler) => (request: Request) => Promise<Response> {
  return (handler) =>
    guardFetchRelation(relationGuardEngine(engine), relation, object, options, handler);
}

export type {
  CreateFetchHandlerResult,
  PermissionsPanelOptions,
  RelationDecision,
  RelationObjectInput,
  RequirePermissionOptions,
  RequireRelationOptions,
};
