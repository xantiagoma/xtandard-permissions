/**
 * Elysia-version-agnostic pieces shared by the 1.x (`./elysia.ts`) and 2.x (`./elysia2.ts`)
 * adapters. Must not import `elysia`: each adapter's types are built against a different major.
 *
 * @module
 */

import { createPass as kitCreatePass, type PassContext } from "@xtandard/kit/adapters/elysia";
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

/** A web-standard fetch handler with `engine` + `openapi()` attached. */
export interface ElysiaPermissionsHandler<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
> {
  /** Handle a request (what `Elysia.mount(path, handler)` calls). */
  (request: Request): Promise<Response>;
  /** The engine (given or constructed). */
  engine: CreateFetchHandlerResult<D, R, P, X>["engine"];
  /** The HTTP API as an OpenAPI 3.1 document. */
  openapi(): Record<string, unknown>;
  /** Stop the panel's background work. */
  close(): void;
}

/** Create a panel handler suitable for `Elysia.mount(path, handler)`. */
export function permissionsPanel<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
>(options: PermissionsPanelOptions<D, R, P, X>): ElysiaPermissionsHandler<D, R, P, X> {
  const handler = createFetchHandler(options);
  const fn = ((request: Request) => handler.fetch(request)) as ElysiaPermissionsHandler<D, R, P, X>;
  fn.engine = handler.engine;
  fn.openapi = handler.openapi;
  fn.close = handler.close;
  return fn;
}

/** Options for `permissionsElysia`. */
export interface PermissionsElysiaOptions<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
> extends PermissionsPanelOptions<D, R, P, X> {
  /** Mount prefix; also the panel basePath. Default `"/permissions"`. */
  prefix?: string;
}

/**
 * The handlers every declared route delegates to. Elysia parses the body of declared routes
 * (draining the stream); `pass` rebuilds the Request from the parsed body before delegating.
 */
export function createPass(options: PermissionsElysiaOptions): {
  prefix: string;
  handler: CreateFetchHandlerResult;
  pass: (ctx: PassContext) => Promise<Response>;
} {
  const prefix = options.prefix ?? "/permissions";
  const handler = createFetchHandler({ ...options, basePath: options.basePath ?? prefix });
  const { pass } = kitCreatePass({ prefix, fetch: handler.fetch, name: "xtandard-permissions" });
  return { prefix, handler, pass };
}

/** The minimal Elysia context the guard reads / writes (both majors). */
export interface ElysiaGuardContext {
  request: Request;
  /** Set by the guard to the allowing decision. */
  permission?: CheckResult;
  /** Set by `requireRelation` to the allowing relationship decision. */
  relation?: RelationDecision;
  [key: string]: unknown;
}

/**
 * An Elysia `beforeHandle` guard (1.x and 2.x): `401` / `403` JSON for denials; for an allowed
 * request it sets `ctx.permission` and lets the handler run.
 *
 * ```ts
 * app.post("/refund", ({ permission }) => ({ ok: true }), {
 *   beforeHandle: requirePermission(perms, "billing.refund", { provider }),
 * });
 * ```
 */
export function requirePermission<
  E extends AnyPermissions,
  Ctx extends ElysiaGuardContext = ElysiaGuardContext,
>(
  engine: E,
  path: PathOf<E>,
  options: RequirePermissionOptions<Ctx>,
): (ctx: Ctx) => Promise<Response | undefined> {
  return async (ctx) => {
    const outcome = await evaluateGuard(guardEngine(engine), path, options, ctx, (c) => c.request);
    if (!outcome.allowed) return outcomeResponse(outcome, options, ctx);
    ctx.permission = outcome.result;
    return undefined;
  };
}

/**
 * An Elysia `beforeHandle` guard (1.x and 2.x) for a relationship (ReBAC): the caller
 * (`user:{id}` unless `subjectRef`) must have `relation` on the object; sets `ctx.relation`.
 *
 * ```ts
 * app.put("/docs/:id", handler, {
 *   beforeHandle: requireRelation(perms, "editor", (c) => `doc:${c.params.id}`, { provider }),
 * });
 * ```
 */
export function requireRelation<
  E extends AnyPermissions,
  Ctx extends ElysiaGuardContext = ElysiaGuardContext,
>(
  engine: E,
  relation: string,
  object: RelationObjectInput<Ctx>,
  options: RequireRelationOptions<Ctx>,
): (ctx: Ctx) => Promise<Response | undefined> {
  return async (ctx) => {
    const outcome = await evaluateRelationGuard(
      relationGuardEngine(engine),
      relation,
      object,
      options,
      ctx,
      (c) => c.request,
    );
    if (!outcome.allowed) return relationOutcomeResponse(outcome, options, ctx);
    ctx.relation = outcome.result;
    return undefined;
  };
}

export type {
  PermissionsPanelOptions,
  RelationDecision,
  RelationObjectInput,
  RequirePermissionOptions,
  RequireRelationOptions,
};
