/**
 * Next.js (App Router) adapter. No `next` import: route handlers are web `Request` → `Response`.
 *
 * - {@link toNextHandler} turns a panel into the method exports of a catch-all route
 *   (`app/permissions/[[...path]]/route.ts`).
 * - {@link withPermission} wraps a route handler with a guard (`401` / `403` JSON for denials);
 *   the decision is passed as `context.permission`.
 * - {@link permissionsFromHeaders} is for **server components and server actions**: the caller's
 *   snapshot (to hydrate `<PermissionsProvider>`) and checks, from `await headers()`.
 *
 * ```ts
 * // lib/permissions.ts
 * export const panel = permissionsPanel({ permissions: perms, provider, basePath: "/permissions" });
 *
 * // app/permissions/[[...path]]/route.ts
 * export const { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } = toNextHandler(panel);
 *
 * // app/api/refund/route.ts
 * export const POST = withPermission(async (request, { permission }) => Response.json({ ok: true }), {
 *   engine: perms, path: "billing.refund", provider,
 * });
 *
 * // app/layout.tsx (server component)
 * const { snapshot } = permissionsFromHeaders(perms, provider, await headers());
 * <PermissionsProvider snapshot={await snapshot()}>…</PermissionsProvider>
 * ```
 *
 * @module
 */

import type { PermissionsAuthProvider } from "../auth-provider/contract.ts";
import type { AnyPermissions, SubjectInput } from "../engine.ts";
import type { Definition } from "../policy.ts";
import type { CheckResult, PermissionsSnapshot } from "../schema.ts";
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

/** `toNextHandler(panel)` turns a panel into App Router method exports (`GET`, `POST`, …). */
export {
  toNextHandler,
  type NextRouteHandler,
  type NextRouteHandlers,
} from "@xtandard/kit/adapters/next";

/** Create the panel (a `createFetchHandler` result): pass it to {@link toNextHandler}. */
export function permissionsPanel<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
>(options: PermissionsPanelOptions<D, R, P, X>): CreateFetchHandlerResult<D, R, P, X> {
  return createFetchHandler(options);
}

/** Options for {@link withPermission}. */
export interface WithPermissionOptions<
  E extends AnyPermissions,
> extends RequirePermissionOptions<Request> {
  engine: E;
  path: PathOf<E>;
}

/**
 * Wrap an App Router route handler with a guard. The handler's second argument is Next's route
 * context (`{ params }`) plus `permission` (the allowing decision).
 */
export function withPermission<
  E extends AnyPermissions,
  Ctx extends object = { params: Promise<Record<string, string | string[]>> },
>(
  handler: (
    request: Request,
    context: Ctx & { permission: CheckResult },
  ) => Response | Promise<Response>,
  options: WithPermissionOptions<E>,
): (request: Request, context: Ctx) => Promise<Response> {
  return async (request, context) => {
    const outcome = await evaluateGuard(
      guardEngine(options.engine),
      options.path,
      options,
      request,
      (r) => r,
    );
    if (!outcome.allowed) return outcomeResponse(outcome, options, request);
    return handler(request, { ...context, permission: outcome.result });
  };
}

/** Options of {@link withRelation}. */
export interface WithRelationOptions<
  E extends AnyPermissions,
> extends RequireRelationOptions<Request> {
  engine: E;
  relation: string;
  /** The object: fixed, or from the request. */
  object: RelationObjectInput<Request>;
}

/**
 * Wrap an App Router route handler with a relationship guard (ReBAC). The handler's second
 * argument is Next's route context plus `relation` (the allowing decision).
 */
export function withRelation<
  E extends AnyPermissions,
  Ctx extends object = { params: Promise<Record<string, string | string[]>> },
>(
  handler: (
    request: Request,
    context: Ctx & { relation: RelationDecision },
  ) => Response | Promise<Response>,
  options: WithRelationOptions<E>,
): (request: Request, context: Ctx) => Promise<Response> {
  return async (request, context) => {
    const outcome = await evaluateRelationGuard(
      relationGuardEngine(options.engine),
      options.relation,
      options.object,
      options,
      request,
      (r) => r,
    );
    if (!outcome.allowed) return relationOutcomeResponse(outcome, options, request);
    return handler(request, { ...context, relation: outcome.result });
  };
}

/** What {@link permissionsFromHeaders} returns. */
export interface ServerPermissions<E extends AnyPermissions> {
  /** The caller as the provider reports it (`null`: no session). Memoized. */
  subject(): Promise<SubjectInput>;
  /** The caller's snapshot, for `<PermissionsProvider snapshot>` hydration (ADR 0009). */
  snapshot(): Promise<PermissionsSnapshot>;
  /** Decide a path for the caller. */
  check(path: PathOf<E>, data?: unknown): Promise<CheckResult>;
  /** `(await check(path, data)).allowed`. */
  can(path: PathOf<E>, data?: unknown): Promise<boolean>;
}

/**
 * The caller's permissions in a server component or server action, from the request headers
 * (`await headers()` from `next/headers`).
 */
export function permissionsFromHeaders<E extends AnyPermissions>(
  engine: E,
  provider: PermissionsAuthProvider,
  headers: Headers,
): ServerPermissions<E> {
  let subject: Promise<SubjectInput> | undefined;
  const resolve = () =>
    (subject ??= Promise.resolve(
      provider.getSubject(new Request("http://localhost/", { headers })),
    ));
  const check = async (path: string, data?: unknown): Promise<CheckResult> => {
    const ability = await guardEngine(engine).ability(await resolve());
    return ability.checkAsync(path, data);
  };
  return {
    subject: resolve,
    snapshot: async () => engine.snapshot(await resolve()),
    check,
    can: async (path, data) => (await check(path, data)).allowed,
  };
}

export type { PermissionsPanelOptions, RequirePermissionOptions };
