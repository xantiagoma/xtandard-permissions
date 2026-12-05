/**
 * Elysia **1.x** adapter. Three pieces:
 *
 * 1. {@link permissionsPanel}: a web-standard handler for `Elysia.mount(path, handler)` (simplest,
 *    opaque to Eden).
 *
 *    ```ts
 *    new Elysia().mount("/permissions", permissionsPanel({ permissions: perms, basePath: "/permissions" }));
 *    ```
 *
 * 2. {@link permissionsElysia}: a typed plugin that declares every route, so **Eden treaty**
 *    infers them (`client.permissions.api.grants.post({ subject, permission })`). Each handler
 *    delegates to the same pipeline (auth, authorization, validation); the engine is decorated as
 *    `permissions`.
 *
 *    ```ts
 *    const app = new Elysia().use(permissionsElysia({ prefix: "/permissions", permissions: perms, provider }));
 *    const client = treaty<typeof app>("localhost:3000");
 *    await client.permissions.api.me.get();
 *    ```
 *
 * 3. {@link requirePermission}: a `beforeHandle` guard answering `401` / `403` JSON for denials and
 *    setting `ctx.permission`.
 *
 * Elysia 1.x only; for Elysia 2.x import from `@xtandard/permissions/elysia2`.
 *
 * @module
 */

import { Elysia, t } from "elysia";
import type { Definition } from "../policy.ts";
import {
  createPass,
  permissionsPanel,
  requirePermission,
  requireRelation,
  type ElysiaGuardContext,
  type ElysiaPermissionsHandler,
  type PermissionsElysiaOptions,
  type PermissionsPanelOptions,
  type RelationDecision,
  type RelationObjectInput,
  type RequirePermissionOptions,
  type RequireRelationOptions,
} from "./elysia-shared.ts";

export { permissionsPanel, requirePermission, requireRelation };
export type {
  ElysiaGuardContext,
  ElysiaPermissionsHandler,
  PermissionsElysiaOptions,
  PermissionsPanelOptions,
  RelationDecision,
  RelationObjectInput,
  RequirePermissionOptions,
  RequireRelationOptions,
};

const P = {
  id: t.Object({ id: t.String() }),
  grant: t.Object({ subject: t.String(), permission: t.String() }),
};

const B = {
  subject: t.Object({
    role: t.Optional(t.Nullable(t.String())),
    name: t.Optional(t.Nullable(t.String())),
    email: t.Optional(t.Nullable(t.String())),
    reason: t.Optional(t.String()),
  }),
  grant: t.Object({
    subject: t.String(),
    permission: t.String(),
    reason: t.Optional(t.String()),
    expiresAt: t.Optional(t.Union([t.String(), t.Number(), t.Null()])),
  }),
  revoke: t.Optional(t.Object({ reason: t.Optional(t.String()) })),
  check: t.Object({
    subject: t.Optional(t.Nullable(t.String())),
    role: t.Optional(t.String()),
    path: t.String(),
    data: t.Optional(t.Unknown()),
    ctx: t.Optional(t.Unknown()),
  }),
  meCheck: t.Object({ path: t.String(), data: t.Optional(t.Unknown()) }),
};

const Q = {
  subjects: t.Object({ search: t.Optional(t.String()) }),
  subject: t.Object({ includeExpired: t.Optional(t.String()) }),
  grants: t.Object({
    subject: t.Optional(t.String()),
    permission: t.Optional(t.String()),
    includeExpired: t.Optional(t.String()),
  }),
  revoke: t.Object({ reason: t.Optional(t.String()) }),
  history: t.Object({
    subject: t.Optional(t.String()),
    limit: t.Optional(t.String()),
    cursor: t.Optional(t.String()),
  }),
};

/**
 * The typed plugin {@link permissionsElysia} returns: its route table is what Eden treaty infers
 * from `typeof app`.
 */
export type PermissionsElysiaPlugin = ReturnType<typeof permissionsElysiaRoutes>;

/**
 * Typed Elysia plugin exposing the whole HTTP API for **Eden**. Every handler delegates to the
 * shared fetch pipeline; a catch-all serves the bundled UI.
 */
export function permissionsElysia<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
>(options: PermissionsElysiaOptions<D, R, P, X>): PermissionsElysiaPlugin {
  return permissionsElysiaRoutes(options as unknown as PermissionsElysiaOptions);
}

/** The route declarations behind {@link permissionsElysia}. @internal */
function permissionsElysiaRoutes(options: PermissionsElysiaOptions) {
  const { prefix, handler, pass } = createPass(options);
  const subject = "/api/subjects/:id";
  const grant = "/api/grants/:subject/:permission";

  return new Elysia({ prefix, name: "xtandard-permissions" })
    .decorate("permissions", handler.engine)
    .get("/config", pass)
    .get("/api/config", pass)
    .get("/healthcheck", pass)
    .get("/api/openapi.json", pass)
    .get("/api/catalog", pass)
    .get("/api/subjects", pass, { query: Q.subjects })
    .get(subject, pass, { params: P.id, query: Q.subject })
    .put(subject, pass, { params: P.id, body: B.subject })
    .get("/api/grants", pass, { query: Q.grants })
    .post("/api/grants", pass, { body: B.grant })
    .delete(grant, pass, { params: P.grant, query: Q.revoke, body: B.revoke })
    .get("/api/history", pass, { query: Q.history })
    .post("/api/check", pass, { body: B.check })
    .get("/api/me", pass)
    .post("/api/me/check", pass, { body: B.meCheck })
    .all("/*", pass); // bundled UI assets + SPA fallback
}
