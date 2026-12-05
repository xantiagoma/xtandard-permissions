/**
 * The better-auth **server plugin** (ADR 0007): mounts the permissions API on a better-auth instance,
 * with the better-auth session as the subject.
 *
 * | Endpoint                      | Server API                   | Who                                  |
 * | ----------------------------- | ---------------------------- | ------------------------------------ |
 * | `GET /permissions/me`         | `auth.api.getPermissions`    | any session                          |
 * | `POST /permissions/check`     | `auth.api.checkPermission`   | any session (another subject: manage) |
 * | `GET /permissions/list`       | `auth.api.listPermissionGrants` | own grants, or manage             |
 * | `POST /permissions/grant`     | `auth.api.grantPermission`   | manage                               |
 * | `POST /permissions/revoke`    | `auth.api.revokePermission`  | manage                               |
 * | `GET /permissions/history`    | `auth.api.listPermissionHistory` | own history, or manage           |
 * | `POST /permissions/relation`  | `auth.api.checkRelation`     | any session (ReBAC, the caller)      |
 *
 * No session → 401 (`UNAUTHORIZED`, from better-auth's `sessionMiddleware`). Manage = `canManage`,
 * default: the effective role is one of the catalog's `managerRoles`. The plugin declares no schema:
 * grants live in the engine's storage, so it works with every better-auth database adapter.
 *
 * @module
 */

import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import * as v from "valibot";
import {
  asBetterAuthSession,
  betterAuthIdentity,
  type BetterAuthSessionLike,
} from "../auth-provider/better-auth.ts";
import type { PermissionsSubject, RoleMapper, SubjectIdentity } from "../auth-provider/contract.ts";
import type { AnyPermissions } from "../engine.ts";
import { PERMISSIONS_ERROR_CODES } from "./error-codes.ts";

export { PERMISSIONS_ERROR_CODES };

/** Options for {@link permissions}. */
export interface PermissionsPluginOptions<P extends AnyPermissions = AnyPermissions> {
  /** The engine (`createPermissions(...)`). */
  engine: P;
  /**
   * May this subject grant, revoke and read other subjects' grants? `subject.role` is the effective
   * role. Default: the role is one of the catalog's `managerRoles`.
   */
  canManage?(subject: PermissionsSubject, request: Request): boolean | Promise<boolean>;
  /**
   * Map the better-auth session to a subject. Default: `user.id`, the admin plugin's `user.role`
   * (through `mapRole`), `name`, `email`, and `activeOrganizationId` as an attribute. Return `null`
   * to treat the session as anonymous (401 on every endpoint).
   */
  mapSubject?(
    session: BetterAuthSessionLike,
    request: Request,
  ): SubjectIdentity | null | Promise<SubjectIdentity | null>;
  /** Rename better-auth roles to catalog roles (`{ user: "member" }`). Ignored with `mapSubject`. */
  mapRole?: RoleMapper;
  /** The caller's ReBAC subject for `/permissions/relation`. Default `user:{id}`. */
  relationSubject?(subject: PermissionsSubject): string;
}

// ── input schemas (valibot implements Standard Schema, which better-auth endpoints accept) ──

const nonEmpty = v.pipe(v.string(), v.trim(), v.nonEmpty());
const dateTime = v.pipe(v.string(), v.isoTimestamp());
const flag = v.optional(
  v.pipe(
    v.union([v.boolean(), v.picklist(["true", "false", "1", "0"])]),
    v.transform((x) => x === true || x === "true" || x === "1"),
  ),
);
const limit = v.optional(
  v.pipe(
    v.union([v.number(), v.pipe(v.string(), v.digits())]),
    v.transform(Number),
    v.integer(),
    v.minValue(1),
    v.maxValue(500),
  ),
);

const checkBody = v.object({
  path: nonEmpty,
  data: v.optional(v.unknown()),
  /** Check another subject (manage only). Default: the caller. */
  subject: v.optional(nonEmpty),
});
const grantBody = v.object({
  subject: nonEmpty,
  permission: nonEmpty,
  reason: v.optional(v.string()),
  expiresAt: v.optional(v.nullable(dateTime)),
});
const revokeBody = v.object({
  subject: nonEmpty,
  permission: nonEmpty,
  reason: v.optional(v.string()),
});
const listQuery = v.optional(
  v.object({
    subject: v.optional(nonEmpty),
    permission: v.optional(nonEmpty),
    includeExpired: flag,
  }),
);
const relationBody = v.object({ relation: nonEmpty, object: nonEmpty });
const historyQuery = v.optional(
  v.object({ subject: v.optional(nonEmpty), limit, cursor: v.optional(v.string()) }),
);

// ── helpers ──

/** A `Request` for the contract's callbacks, also when called through `auth.api.*` (no request). */
function requestOf(ctx: { request?: Request | undefined; headers?: Headers | undefined }): Request {
  return ctx.request ?? new Request("http://better-auth.local/", { headers: ctx.headers ?? {} });
}

/** Engine errors → better-auth `APIError`s (status per ADR 0008, typed codes). */
function toApiError(error: unknown): unknown {
  const name = (error as { name?: unknown } | null)?.name;
  const message = (error as { message?: unknown } | null)?.message;
  const detail = typeof message === "string" && message ? { message } : {};
  const code = (
    status: Parameters<typeof APIError.from>[0],
    raw: { code: string; message: string },
  ) => APIError.from(status, { ...raw, ...detail });
  switch (name) {
    case "UnknownPermissionError":
      return code("BAD_REQUEST", PERMISSIONS_ERROR_CODES.PERMISSIONS_UNKNOWN_PERMISSION);
    case "UnknownRoleError":
      return code("BAD_REQUEST", PERMISSIONS_ERROR_CODES.PERMISSIONS_UNKNOWN_ROLE);
    case "ValidationError":
      return code("BAD_REQUEST", PERMISSIONS_ERROR_CODES.PERMISSIONS_INVALID_INPUT);
    case "NotFoundError":
      return code("NOT_FOUND", PERMISSIONS_ERROR_CODES.PERMISSIONS_NOT_FOUND);
    case "ForbiddenError":
      return code("FORBIDDEN", PERMISSIONS_ERROR_CODES.PERMISSIONS_FORBIDDEN);
    case "ReadonlyError":
      return code("LOCKED", PERMISSIONS_ERROR_CODES.PERMISSIONS_READONLY);
    case "NoSubjectError":
      return code("UNAUTHORIZED", PERMISSIONS_ERROR_CODES.PERMISSIONS_NO_SUBJECT);
    case "RelationSchemaError":
      return code("BAD_REQUEST", PERMISSIONS_ERROR_CODES.PERMISSIONS_INVALID_RELATION);
    default:
      return error; // AsyncRuleError and anything unexpected: a 500
  }
}

async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toApiError(error);
  }
}

/**
 * The better-auth server plugin.
 *
 * @example
 * ```ts
 * import { betterAuth } from "better-auth";
 * import { admin } from "better-auth/plugins";
 * import { permissions } from "@xtandard/permissions/better-auth";
 *
 * export const auth = betterAuth({
 *   emailAndPassword: { enabled: true },
 *   plugins: [admin(), permissions({ engine: perms, mapRole: { user: "member" } })],
 * });
 * ```
 */
export const permissions = <P extends AnyPermissions>(options: PermissionsPluginOptions<P>) => {
  const { engine } = options;

  /** The caller as an identity + resolved subject (effective role), or 401. */
  const caller = async (ctx: {
    context: { session: unknown };
    request?: Request | undefined;
    headers?: Headers | undefined;
  }) => {
    const request = requestOf(ctx);
    const session = asBetterAuthSession(ctx.context.session);
    const identity = session
      ? options.mapSubject
        ? await options.mapSubject(session, request)
        : await betterAuthIdentity(
            { api: { getSession: async () => session } },
            session,
            request.headers,
            options.mapRole ? { mapRole: options.mapRole } : {},
          )
      : null;
    if (!identity?.id)
      throw APIError.from("UNAUTHORIZED", PERMISSIONS_ERROR_CODES.PERMISSIONS_NO_SUBJECT);
    const snapshot = await engine.snapshot(identity);
    const subject: PermissionsSubject = { id: identity.id, role: snapshot.subject.role };
    if (identity.name !== undefined) subject.name = identity.name;
    if (identity.email !== undefined) subject.email = identity.email;
    if (identity.attributes !== undefined) subject.attributes = identity.attributes;
    const canManage = async () =>
      options.canManage
        ? (await options.canManage(subject, request)) === true
        : engine.catalog.isManagerRole(subject.role);
    const requireManage = async () => {
      if (!(await canManage()))
        throw APIError.from("FORBIDDEN", PERMISSIONS_ERROR_CODES.PERMISSIONS_FORBIDDEN);
    };
    return { identity, subject, snapshot, canManage, requireManage };
  };

  return {
    id: "xtandard-permissions",
    endpoints: {
      getPermissions: createAuthEndpoint(
        "/permissions/me",
        {
          method: "GET",
          use: [sessionMiddleware],
          metadata: {
            openapi: {
              operationId: "getPermissions",
              summary: "The caller's role, grants and manage right",
              description:
                "Returns the caller's subject (effective role), whether it may manage grants, and the snapshot to hydrate the React provider with.",
            },
          },
        },
        async (ctx) =>
          guard(async () => {
            const me = await caller(ctx);
            return ctx.json({
              subject: me.subject,
              canManage: await me.canManage(),
              snapshot: me.snapshot as Awaited<ReturnType<P["snapshot"]>>,
            });
          }),
      ),

      checkPermission: createAuthEndpoint(
        "/permissions/check",
        {
          method: "POST",
          use: [sessionMiddleware],
          body: checkBody,
          metadata: {
            openapi: {
              operationId: "checkPermission",
              summary: "Check a permission path for the caller (or, managers, another subject)",
            },
          },
        },
        async (ctx) =>
          guard(async () => {
            const me = await caller(ctx);
            const { path, data, subject } = ctx.body;
            let target: string | SubjectIdentity = me.identity;
            if (subject !== undefined && subject !== me.subject.id) {
              await me.requireManage();
              target = subject;
            }
            const result = await engine.check(target, path as never, data as never);
            return ctx.json(result as Awaited<ReturnType<P["check"]>>);
          }),
      ),

      checkRelation: createAuthEndpoint(
        "/permissions/relation",
        {
          method: "POST",
          use: [sessionMiddleware],
          body: relationBody,
          metadata: {
            openapi: {
              operationId: "checkRelation",
              summary: "Does the caller have a relation on an object? (ReBAC, with the path)",
            },
          },
        },
        async (ctx) =>
          guard(async () => {
            const me = await caller(ctx);
            const subject = options.relationSubject
              ? options.relationSubject(me.subject)
              : `user:${me.subject.id}`;
            const result = await engine.checkRelation({
              subject,
              relation: ctx.body.relation,
              object: ctx.body.object,
            } as never);
            return ctx.json(result);
          }),
      ),

      listPermissionGrants: createAuthEndpoint(
        "/permissions/list",
        {
          method: "GET",
          use: [sessionMiddleware],
          query: listQuery,
          metadata: {
            openapi: {
              operationId: "listPermissionGrants",
              summary: "List grants (own grants for anyone, any grants for managers)",
            },
          },
        },
        async (ctx) =>
          guard(async () => {
            const me = await caller(ctx);
            const query = ctx.query ?? {};
            const subject = query.subject;
            if (subject !== me.subject.id || query.permission !== undefined)
              await me.requireManage();
            const filter: Record<string, unknown> = {};
            if (subject !== undefined) filter.subject = subject;
            if (query.permission !== undefined) filter.permission = query.permission;
            if (query.includeExpired !== undefined) filter.includeExpired = query.includeExpired;
            const grants = await engine.list(filter as never);
            return ctx.json({ grants: grants as Awaited<ReturnType<P["list"]>> });
          }),
      ),

      grantPermission: createAuthEndpoint(
        "/permissions/grant",
        {
          method: "POST",
          use: [sessionMiddleware],
          body: grantBody,
          metadata: {
            openapi: { operationId: "grantPermission", summary: "Grant a permission (manage)" },
          },
        },
        async (ctx) =>
          guard(async () => {
            const me = await caller(ctx);
            await me.requireManage();
            const input: Record<string, unknown> = {
              subject: ctx.body.subject,
              permission: ctx.body.permission,
              actor: me.subject.id,
            };
            if (ctx.body.reason !== undefined) input.reason = ctx.body.reason;
            if (ctx.body.expiresAt !== undefined) input.expiresAt = ctx.body.expiresAt;
            const result = await engine.grant(input as never);
            return ctx.json(result as Awaited<ReturnType<P["grant"]>>);
          }),
      ),

      revokePermission: createAuthEndpoint(
        "/permissions/revoke",
        {
          method: "POST",
          use: [sessionMiddleware],
          body: revokeBody,
          metadata: {
            openapi: { operationId: "revokePermission", summary: "Revoke a permission (manage)" },
          },
        },
        async (ctx) =>
          guard(async () => {
            const me = await caller(ctx);
            await me.requireManage();
            const input: Record<string, unknown> = {
              subject: ctx.body.subject,
              permission: ctx.body.permission,
              actor: me.subject.id,
            };
            if (ctx.body.reason !== undefined) input.reason = ctx.body.reason;
            const result = await engine.revoke(input as never);
            return ctx.json(result as Awaited<ReturnType<P["revoke"]>>);
          }),
      ),

      listPermissionHistory: createAuthEndpoint(
        "/permissions/history",
        {
          method: "GET",
          use: [sessionMiddleware],
          query: historyQuery,
          metadata: {
            openapi: {
              operationId: "listPermissionHistory",
              summary: "Grant / revoke / role history (own for anyone, any for managers)",
            },
          },
        },
        async (ctx) =>
          guard(async () => {
            const me = await caller(ctx);
            const query = ctx.query ?? {};
            if (query.subject !== me.subject.id) await me.requireManage();
            const input: Record<string, unknown> = {};
            if (query.subject !== undefined) input.subject = query.subject;
            if (query.limit !== undefined) input.limit = query.limit;
            if (query.cursor !== undefined) input.cursor = query.cursor;
            const page = await engine.history(input as never);
            return ctx.json(page as Awaited<ReturnType<P["history"]>>);
          }),
      ),
    },
    $ERROR_CODES: PERMISSIONS_ERROR_CODES,
  } satisfies BetterAuthPluginShape;
};

/** The structural subset of better-auth's `BetterAuthPlugin` this plugin fills (no type import). */
interface BetterAuthPluginShape {
  id: string;
  endpoints: Record<string, unknown>;
  $ERROR_CODES: Record<string, { code: string; message: string }>;
}

/** The plugin's type, for `$InferServerPlugin`. */
export type PermissionsPlugin<P extends AnyPermissions = AnyPermissions> = ReturnType<
  typeof permissions<P>
>;
