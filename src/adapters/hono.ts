/**
 * Hono adapter. {@link permissionsPanel} returns a `Hono` sub-app whose catch-all delegates to the
 * panel handler (`app.route(path, panel)`); {@link requirePermission} is a middleware answering
 * `401` / `403` JSON for denials and setting `c.var.permission` to the allowing decision.
 *
 * ```ts
 * import { permissionsPanel, requirePermission } from "@xtandard/permissions/hono";
 *
 * app.route("/permissions", permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }));
 * app.post(
 *   "/posts/:id/publish",
 *   requirePermission(perms, "post.publish", { provider, data: (c) => c.get("post") }),
 *   (c) => c.json({ ok: true, reason: c.var.permission.reason }),
 * );
 * ```
 *
 * @module
 */

import { mountPanel } from "@xtandard/kit/adapters/hono";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import type { AnyPermissions } from "../engine.ts";
import type { Definition } from "../policy.ts";
import type { CheckResult } from "../schema.ts";
import {
  createFetchHandler,
  type CreateFetchHandlerResult,
  type PermissionsPanelOptions,
} from "../server/create-fetch-handler.ts";
import {
  evaluateGuard,
  guardEngine,
  outcomeResponse,
  evaluateRelationGuard,
  relationGuardEngine,
  relationOutcomeResponse,
  type RelationDecision,
  type RelationObjectInput,
  type RequireRelationOptions,
  type PathOf,
  type RequirePermissionOptions,
} from "./guard.ts";

/** The Hono sub-app {@link permissionsPanel} returns, with the engine attached. */
export type HonoPermissionsPanel<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
> = Hono & {
  engine: CreateFetchHandlerResult<D, R, P, X>["engine"];
  openapi: CreateFetchHandlerResult<D, R, P, X>["openapi"];
  close: CreateFetchHandlerResult<D, R, P, X>["close"];
};

/** Create a Hono sub-app serving the panel. */
export function permissionsPanel<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
>(options: PermissionsPanelOptions<D, R, P, X>): HonoPermissionsPanel<D, R, P, X> {
  const handler = createFetchHandler(options);
  const app = mountPanel(new Hono(), handler.fetch);
  return Object.assign(app, {
    engine: handler.engine,
    openapi: handler.openapi,
    close: handler.close,
  });
}

/** Context variables set by {@link requirePermission}. */
export interface PermissionVariables {
  /** The allowing decision for the guarded path. */
  permission: CheckResult;
}

/** Hono middleware guarding a route with a permission path. Resolvers receive the `Context`. */
export function requirePermission<E extends AnyPermissions>(
  engine: E,
  path: PathOf<E>,
  options: RequirePermissionOptions<Context>,
): MiddlewareHandler<{ Variables: PermissionVariables }> {
  return async (c, next) => {
    const ctx = c as unknown as Context;
    const outcome = await evaluateGuard(guardEngine(engine), path, options, ctx, (x) => x.req.raw);
    if (!outcome.allowed) return outcomeResponse(outcome, options, ctx);
    c.set("permission", outcome.result);
    await next();
  };
}

/** Context variables set by {@link requireRelation}. */
export interface RelationVariables {
  /** The allowing relationship decision. */
  relation: RelationDecision;
}

/**
 * Hono middleware guarding a route with a relationship (ReBAC): the caller (`user:{id}` unless
 * `subjectRef`) must have `relation` on the object (`(c) => \`doc:${c.req.param("id")}\``).
 */
export function requireRelation<E extends AnyPermissions>(
  engine: E,
  relation: string,
  object: RelationObjectInput<Context>,
  options: RequireRelationOptions<Context>,
): MiddlewareHandler<{ Variables: RelationVariables }> {
  return async (c, next) => {
    const ctx = c as unknown as Context;
    const outcome = await evaluateRelationGuard(
      relationGuardEngine(engine),
      relation,
      object,
      options,
      ctx,
      (x) => x.req.raw,
    );
    if (!outcome.allowed) return relationOutcomeResponse(outcome, options, ctx);
    c.set("relation", outcome.result);
    await next();
  };
}

export type {
  PermissionsPanelOptions,
  RelationDecision,
  RelationObjectInput,
  RequirePermissionOptions,
  RequireRelationOptions,
};
