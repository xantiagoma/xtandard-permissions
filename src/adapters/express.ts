/**
 * Express adapter. {@link permissionsPanel} bridges Node's `req` / `res` to the web-standard
 * handler (the kit's Node bridge); {@link requirePermission} is a middleware answering `401` /
 * `403` JSON for denials and setting `req.permission` (and `res.locals.permission`). No `express`
 * import at runtime, only its types.
 *
 * Mount the panel before body-parser middleware (or let the bridge re-serialise parsed bodies):
 *
 * ```ts
 * import { permissionsPanel, requirePermission } from "@xtandard/permissions/express";
 *
 * app.use("/permissions", permissionsPanel({ permissions: perms, provider, basePath: "/permissions" }));
 * app.post(
 *   "/refunds",
 *   requirePermission(perms, "billing.refund", { provider }),
 *   (req, res) => res.json({ ok: true }),
 * );
 * ```
 *
 * @module
 */

import { toExpressMiddleware } from "@xtandard/kit/adapters/express";
import { headersFrom, writeWebResponse } from "@xtandard/kit/adapters/node";
import type { NextFunction, Request as ExRequest, Response as ExResponse } from "express";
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
  evaluateRelationGuard,
  relationGuardEngine,
  relationOutcomeResponse,
  type RelationDecision,
  type RelationObjectInput,
  type RequireRelationOptions,
  type PathOf,
  type RequirePermissionOptions,
} from "./guard.ts";

/** An Express handler with the panel's `engine` + `openapi` attached. */
export type ExpressPermissionsHandler<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
> = ((req: ExRequest, res: ExResponse, next: NextFunction) => void) & {
  engine: CreateFetchHandlerResult<D, R, P, X>["engine"];
  openapi: CreateFetchHandlerResult<D, R, P, X>["openapi"];
  close: CreateFetchHandlerResult<D, R, P, X>["close"];
};

/** An Express request carrying the guard's decision. */
export type PermissionRequest = ExRequest & { permission?: CheckResult };

/** Create an Express handler serving the panel. Use with `app.use(path, handler)`. */
export function permissionsPanel<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
>(options: PermissionsPanelOptions<D, R, P, X>): ExpressPermissionsHandler<D, R, P, X> {
  const handler = createFetchHandler(options);
  return Object.assign(toExpressMiddleware(handler.fetch), {
    engine: handler.engine,
    openapi: handler.openapi,
    close: handler.close,
  });
}

/** A body-less web `Request` with the Express request's method, URL and headers (for providers). */
export function requestOf(req: ExRequest): Request {
  const host = req.get("host") ?? "localhost";
  return new Request(`${req.protocol}://${host}${req.originalUrl}`, {
    method: req.method,
    headers: headersFrom(req),
  });
}

/**
 * Express middleware guarding a route with a permission path: `401` / `403` JSON for denials;
 * otherwise sets `req.permission` (and `res.locals.permission`) and calls `next()`.
 */
export function requirePermission<E extends AnyPermissions>(
  engine: E,
  path: PathOf<E>,
  options: RequirePermissionOptions<ExRequest>,
): (req: ExRequest, res: ExResponse, next: NextFunction) => void {
  return (req, res, next) => {
    (async () => {
      const outcome = await evaluateGuard(guardEngine(engine), path, options, req, requestOf);
      if (outcome.allowed) {
        (req as PermissionRequest).permission = outcome.result;
        res.locals.permission = outcome.result;
        next();
        return;
      }
      const { status, body, result } = outcome;
      if (options.onDenied) {
        await writeWebResponse(res, await options.onDenied({ status, body, result }, req));
        return;
      }
      res.status(status).json(body);
    })().catch(next);
  };
}

/**
 * Express middleware guarding a route with a relationship (ReBAC): the caller (`user:{id}` unless
 * `subjectRef`) must have `relation` on the object (`(req) => \`doc:${req.params.id}\``). `401` /
 * `403` JSON for denials; otherwise sets `req.relation` (and `res.locals.relation`).
 */
export function requireRelation<E extends AnyPermissions>(
  engine: E,
  relation: string,
  object: RelationObjectInput<ExRequest>,
  options: RequireRelationOptions<ExRequest>,
): (req: ExRequest, res: ExResponse, next: NextFunction) => void {
  return (req, res, next) => {
    (async () => {
      const outcome = await evaluateRelationGuard(
        relationGuardEngine(engine),
        relation,
        object,
        options,
        req,
        requestOf,
      );
      if (outcome.allowed) {
        (req as ExRequest & { relation?: RelationDecision }).relation = outcome.result;
        res.locals.relation = outcome.result;
        next();
        return;
      }
      if (options.onDenied) {
        await writeWebResponse(res, await relationOutcomeResponse(outcome, options, req));
        return;
      }
      res.status(outcome.status).json(outcome.body);
    })().catch(next);
  };
}

export type {
  PermissionsPanelOptions,
  RelationDecision,
  RelationObjectInput,
  RequirePermissionOptions,
  RequireRelationOptions,
};
