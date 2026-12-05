/**
 * Framework-agnostic core of the `requirePermission` guards (ADR 0008): resolve the subject from
 * the framework's request context (your own resolver, or a `PermissionsAuthProvider`), decide the
 * path with the engine, and either hand the decision on or answer the denial as JSON:
 *
 * - allowed → the {@link CheckResult} is attached to the context;
 * - denied with no session → `401` `code: "NO_SUBJECT"` (a guest whose role allows passes);
 * - denied → `403` `code: "FORBIDDEN"` with the decision.
 *
 * Every adapter wraps this; it imports no framework.
 *
 * @module
 */

import type { PermissionsAuthProvider } from "../auth-provider/contract.ts";
import type { AnyPermissions, Permissions, SubjectInput } from "../engine.ts";
import type { RulesPaths } from "../policy.ts";
import type { CheckResult } from "../schema.ts";
import { serializeCheck } from "../server/routes.ts";

/** What a guard needs from the engine (any `createPermissions` engine). */
export interface GuardEngine {
  ability(
    subject: SubjectInput,
    ...facts: [] | [{ ctx?: unknown }]
  ): Promise<{ checkAsync(path: string, data?: unknown): Promise<CheckResult> }>;
}

/** The typed permix paths of an engine's catalog (any string for an untyped engine). */
// oxlint-disable-next-line typescript/no-explicit-any -- variance, see AnyPermissions.
export type PathOf<E> = E extends Permissions<infer D, any, any, any> ? RulesPaths<D> : string;

/** An engine as the guard core sees it. */
export const guardEngine = (engine: AnyPermissions): GuardEngine => engine as GuardEngine;

/** Options shared by every framework's `requirePermission` guard. */
export interface RequirePermissionOptions<Ctx> {
  /**
   * The subject of this request: an id, an identity (`{ id, role }`), or `null` / `undefined` for
   * no session (the guest role). Required unless `provider` is given.
   */
  subject?: (ctx: Ctx) => SubjectInput | Promise<SubjectInput>;
  /** Resolve the subject with an auth provider instead (better-auth, session, JWT…). */
  provider?: PermissionsAuthProvider;
  /** The data the rule at the path reads (e.g. the loaded resource). */
  data?: (ctx: Ctx) => unknown;
  /** The rules' `ctx`, for catalogs whose rules read app facts. */
  ctx?: (ctx: Ctx) => unknown;
  /** Build the denial response yourself (e.g. a redirect or an HTML page). */
  onDenied?: (denial: GuardDenial, ctx: Ctx) => Response | Promise<Response>;
}

/** A denied guard: the status, the JSON body and the decision. */
export interface GuardDenial {
  status: 401 | 403;
  body: Record<string, unknown>;
  result: CheckResult;
}

/** Outcome of {@link evaluateGuard}. */
export type GuardOutcome =
  | { allowed: true; result: CheckResult }
  | ({ allowed: false } & GuardDenial);

/** The JSON status and body of a denied decision. */
export function denialOf(result: CheckResult): GuardDenial {
  const status = result.subject === null ? 401 : 403;
  return {
    status,
    result,
    body: {
      error:
        status === 401
          ? `Unauthorized: sign in to ${result.path}`
          : `Forbidden: ${result.path} (${result.reason})`,
      code: status === 401 ? "NO_SUBJECT" : "FORBIDDEN",
      ...serializeCheck(result),
    },
  };
}

/** A web `Response` for a denial. */
export const denialResponse = (denial: GuardDenial): Response =>
  Response.json(denial.body, { status: denial.status });

/**
 * Run the guard for one request context. Never throws for a denial; errors from the resolvers,
 * the provider or the engine (an empty subject id: `NoSubjectError`) propagate.
 *
 * @param requestOf How to get a web `Request` from the context (for `provider`).
 */
export async function evaluateGuard<Ctx>(
  engine: GuardEngine,
  path: string,
  options: RequirePermissionOptions<Ctx>,
  ctx: Ctx,
  requestOf?: (ctx: Ctx) => Request,
): Promise<GuardOutcome> {
  let subject: SubjectInput;
  if (options.subject) subject = await options.subject(ctx);
  else if (options.provider && requestOf)
    subject = await options.provider.getSubject(requestOf(ctx));
  else throw new TypeError("requirePermission: pass `subject` (or `provider`)");
  const data = options.data?.(ctx);
  const facts: [] | [{ ctx: unknown }] = options.ctx ? [{ ctx: await options.ctx(ctx) }] : [];
  const ability = await engine.ability(subject, ...facts);
  const result = await ability.checkAsync(path, data);
  if (result.allowed) return { allowed: true, result };
  return { allowed: false, ...denialOf(result) };
}

/** The response for a denied outcome (honoring `onDenied`). */
export async function outcomeResponse<Ctx>(
  outcome: Extract<GuardOutcome, { allowed: false }>,
  options: RequirePermissionOptions<Ctx>,
  ctx: Ctx,
): Promise<Response> {
  const { status, body, result } = outcome;
  if (options.onDenied) return options.onDenied({ status, body, result }, ctx);
  return Response.json(body, { status });
}

/**
 * Wrap a web-standard handler `(request, decision, ...extra) => Response` with a guard: the shape
 * `Bun.serve` routes and Next.js route handlers share.
 */
export function guardFetch<Extra extends unknown[] = []>(
  engine: GuardEngine,
  path: string,
  options: RequirePermissionOptions<Request>,
  handler: (
    request: Request,
    decision: CheckResult,
    ...extra: Extra
  ) => Response | Promise<Response>,
): (request: Request, ...extra: Extra) => Promise<Response> {
  return async (request, ...extra) => {
    const outcome = await evaluateGuard(engine, path, options, request, (r) => r);
    if (!outcome.allowed) return outcomeResponse(outcome, options, request);
    return handler(request, outcome.result, ...extra);
  };
}
