/**
 * The panel's JSON API (ADR 0008): the route table on the kit's declarative router
 * (`@xtandard/kit/server/router`), wired to authentication, authorization, the readonly switch
 * (423) and valibot body validation. Returns `null` for non-API paths so the panel falls through
 * to static assets / the SPA.
 *
 * Every route is one entry of {@link API_ROUTES}: method, path, action, resource and handler. The
 * OpenAPI document is generated from the same table, so the two cannot drift.
 *
 * Two kinds of routes:
 *
 * - **admin** routes carry an action (`catalog:read`, `subjects:read`, `grants:read`,
 *   `history:read`, `check:run`, `relationships:read`, and the mutating `grants:write`,
 *   `roles:write`, `relationships:write`) and go through the authorization provider;
 * - **runtime** routes (`GET /api/me`, `POST /api/me/check`, `POST /api/me/relation`) answer for
 *   the caller and need only an authenticated principal (401 otherwise): the provider is not
 *   consulted.
 *
 * The actor of every write is the authenticated principal.
 *
 * @module
 */

import { parseInput, type Actor } from "@xtandard/kit/util";
import { intParam, json, mapError as kitMapError, type ErrorMap } from "@xtandard/kit/server";
import {
  createRouter,
  type Call as KitCall,
  type Route,
  type RouteMethod as KitRouteMethod,
  type RouteQueryParam as KitRouteQueryParam,
  type RouteSpec as KitRouteSpec,
  type Router,
} from "@xtandard/kit/server/router";
import type { AuthProvider, Principal } from "../auth/contract.ts";
import {
  ALL_ACTIONS,
  isMutatingAction,
  type AuthorizationProvider,
  type PermissionsAction,
  type PermissionsResource,
} from "../authorization/contract.ts";
import { principalIdentity } from "../authorization/permissions.ts";
import type { AnyPermissionsCatalog, SubjectIdentity } from "../catalog.ts";
import type { AnyPermissions, SubjectSummary, SubjectView } from "../engine.ts";
import { UnknownRoleError } from "../errors.ts";
import { relationSchemaView, type RelationTypeView } from "../relationships.ts";
import type { CheckResult, RoleSource, RoleSourceMode } from "../schema.ts";
import {
  checkBodySchema,
  grantBodySchema,
  meCheckBodySchema,
  meRelationBodySchema,
  relationCheckBodySchema,
  relationshipBodySchema,
  revokeBodySchema,
  subjectUpdateBodySchema,
} from "./validation.ts";

/** Everything the API router needs. */
export interface ApiContext {
  engine: AnyPermissions;
  auth: AuthProvider;
  authorization: AuthorizationProvider;
  title: string;
  readonly: boolean;
  basePath: string;
  logoUrl?: string;
  /** The document served at `/api/openapi.json`. */
  openapi?: () => Record<string, unknown>;
  /**
   * The rules' `ctx` for the caller's runtime checks (`/api/me/check`), for catalogs whose rules
   * read app facts. The caller can't supply `ctx` on that route.
   */
  checkContext?: (request: Request, subject: SubjectIdentity) => unknown;
  /**
   * The ReBAC subject of the caller for `POST /api/me/relation`. Default `user:{principal id}`.
   */
  relationSubject?: (principal: Principal) => string;
}

/** `GET /config` (and `/api/config`): the SPA bootstrap. */
export interface PanelConfig {
  title: string;
  logoUrl?: string;
  basePath: string;
  readonly: boolean;
  /** Who owns roles (ADR 0014): `"external"` hides role changes (the auth provider owns them). */
  roleSource: RoleSourceMode;
  authenticated: boolean;
  /**
   * The caller, with its effective catalog role and the source that decided it; `null` when not
   * authenticated.
   */
  principal: {
    id: string;
    role: string;
    roleSource?: RoleSource;
    name?: string;
    email?: string;
  } | null;
  /**
   * The ADR 0008 actions the caller may perform. Mutating actions are left out of a readonly
   * panel, so the SPA can hide write UI from this list alone.
   */
  allowed: PermissionsAction[];
}

/** A role or permission with its label. */
export interface LabeledKey {
  key: string;
  label: string;
  description?: string;
}

/** `GET /api/catalog`. */
export interface CatalogView {
  /** Least → most privileged. */
  roles: LabeledKey[];
  assignable: LabeledKey[];
  guestRole: string;
  defaultRole: string;
  managerRoles: string[];
  directGrants: boolean;
  /** Who owns roles: `"stored"` (role changes allowed) or `"external"` (the auth provider's). */
  roleSource: RoleSourceMode;
  /** Every leaf permix path of every role's rules tree, sorted (for the playground). */
  paths: string[];
  /** The relation schema (ReBAC), `null` when the catalog declares none. */
  relations: RelationTypeView[] | null;
}

/** `GET /api/subjects`. */
export interface SubjectList {
  subjects: SubjectSummary[];
}

/** `GET /api/subjects/:id`: the stored view plus the effective role and active permissions. */
export interface SubjectDetail extends SubjectView {
  /**
   * The role checks use: the stored role (`roleSource: "stored"` mode only), else the auth
   * provider's (`lookupSubject`), else the catalog's `defaultRole`; `roleSource` says which.
   */
  effectiveRole: string;
  /** The non-expired, assignable granted permissions. */
  permissions: string[];
}

/** Route tags (OpenAPI grouping). */
export type RouteTag =
  | "panel"
  | "catalog"
  | "subjects"
  | "grants"
  | "history"
  | "check"
  | "relationships"
  | "runtime";

/** HTTP methods the router serves. */
export type RouteMethod = KitRouteMethod;

/** A query parameter a route documents. */
export type RouteQueryParam = KitRouteQueryParam;

/** The documented shape of one route (consumed by the OpenAPI builder). */
export type RouteSpec = KitRouteSpec<PermissionsAction, RouteTag> & {
  /** Runtime route: needs an authenticated principal, no action. */
  runtime?: boolean;
};

type Call = KitCall<ApiContext>;
type ApiRoute = Route<PermissionsAction, PermissionsResource, ApiContext, never, RouteTag> & {
  runtime?: boolean;
};

// ─── Helpers ────────────────────────────────────────────────────────────────────────────────

/** The actor of a write: the authenticated principal. */
function actorOf(c: Call): Actor | null {
  const p = c.principal;
  if (!p) return null;
  return {
    id: p.id,
    type: "user",
    ...(p.name !== undefined ? { name: p.name } : {}),
    ...(p.email !== undefined ? { email: p.email } : {}),
  };
}

const labeled = (key: string, label: { label: string; description?: string }): LabeledKey => ({
  key,
  label: label.label,
  ...(label.description !== undefined ? { description: label.description } : {}),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const pathsCache = new WeakMap<object, string[]>();

/**
 * Every leaf path of every role's rules tree. The trees are built (never evaluated) with a
 * placeholder subject and no grants; a role whose rules can't be built that way is skipped.
 */
export function catalogPaths(catalog: AnyPermissionsCatalog): string[] {
  const cached = pathsCache.get(catalog);
  if (cached) return cached;
  const paths = new Set<string>();
  const walk = (node: unknown, prefix: string) => {
    if (!isRecord(node)) {
      if (prefix && (typeof node === "boolean" || typeof node === "function")) paths.add(prefix);
      return;
    }
    for (const key of Object.keys(node)) walk(node[key], prefix ? `${prefix}.${key}` : key);
  };
  const createRules = catalog.authorization.createRules as (
    user: unknown,
    facts: { permissions: string[] },
  ) => unknown;
  for (const role of catalog.roles as readonly string[]) {
    const user = role === catalog.guestRole ? undefined : { id: "", role };
    try {
      walk(createRules(user, { permissions: [] }), "");
    } catch {
      // The role's rules need a real subject or ctx: its paths are not listed.
    }
  }
  const out = [...paths].sort();
  pathsCache.set(catalog, out);
  return out;
}

/** The catalog view served at `/api/catalog` (`roleSource`: the engine's, default `"stored"`). */
export function catalogView(
  catalog: AnyPermissionsCatalog,
  roleSource: RoleSourceMode = "stored",
): CatalogView {
  const roles = catalog.roles as readonly string[];
  const assignable = catalog.assignable as readonly string[];
  const labels = catalog.labels as {
    roles: Record<string, { label: string; description?: string }>;
    permissions: Record<string, { label: string; description?: string }>;
  };
  return {
    roles: roles.map((role) => labeled(role, labels.roles[role] ?? { label: role })),
    assignable: assignable.map((p) => labeled(p, labels.permissions[p] ?? { label: p })),
    guestRole: catalog.guestRole,
    defaultRole: catalog.defaultRole,
    managerRoles: [...(catalog.managerRoles as readonly string[])],
    directGrants: catalog.directGrants,
    roleSource,
    paths: catalogPaths(catalog),
    relations: catalog.relations ? relationSchemaView(catalog.relations) : null,
  };
}

/** A check result as JSON: `explanation.error` (a thrown value) becomes its message. */
export function serializeCheck(result: CheckResult): CheckResult {
  const error = result.explanation.error;
  if (error === undefined) return result;
  const message =
    error instanceof Error ? error.message || error.name : typeof error === "string" ? error : "";
  return {
    ...result,
    explanation: { ...result.explanation, error: message || String(error) },
  };
}

/** The subject detail served at `/api/subjects/:id`. */
async function subjectDetail(engine: AnyPermissions, id: string): Promise<SubjectDetail> {
  const [view, snapshot] = await Promise.all([engine.getSubject(id), engine.snapshot(id)]);
  return { ...(view as SubjectView), permissions: snapshot.permissions };
}

/** The resource every action is evaluated on for the bootstrap's `allowed` list. */
const COLLECTION: Record<PermissionsAction, PermissionsResource> = {
  "catalog:read": { type: "catalog" },
  "subjects:read": { type: "subject" },
  "grants:read": { type: "grant" },
  "history:read": { type: "history" },
  "check:run": { type: "check" },
  "relationships:read": { type: "relationship" },
  "grants:write": { type: "grant" },
  "roles:write": { type: "subject" },
  "relationships:write": { type: "relationship" },
};

async function panelConfig(c: Call): Promise<PanelConfig> {
  const { ctx, principal, request } = c;
  let who: PanelConfig["principal"] = null;
  const allowed: PermissionsAction[] = [];
  if (principal) {
    const identity = principalIdentity(principal);
    const snapshot = await ctx.engine.snapshot(identity);
    who = {
      id: principal.id,
      role: snapshot.subject.role,
      ...(snapshot.subject.roleSource !== undefined
        ? { roleSource: snapshot.subject.roleSource }
        : {}),
      ...(identity.name !== undefined ? { name: identity.name } : {}),
      ...(identity.email !== undefined ? { email: identity.email } : {}),
    };
    const decisions = await Promise.all(
      ALL_ACTIONS.map((action) =>
        ctx.readonly && isMutatingAction(action)
          ? false
          : ctx.authorization.authorize({
              principal,
              action,
              resource: COLLECTION[action],
              request,
            }),
      ),
    );
    ALL_ACTIONS.forEach((action, i) => decisions[i] && allowed.push(action));
  }
  return {
    title: ctx.title,
    ...(ctx.logoUrl !== undefined ? { logoUrl: ctx.logoUrl } : {}),
    basePath: ctx.basePath,
    readonly: ctx.readonly,
    roleSource: ctx.engine.roleSource,
    authenticated: principal !== null,
    principal: who,
    allowed,
  };
}

const NO_PRINCIPAL = () =>
  json({ error: "Unauthorized: no authenticated subject", code: "NO_SUBJECT" }, 401);

/** The caller as a subject (runtime routes). */
function callerOf(principal: Principal): SubjectIdentity {
  return principalIdentity(principal);
}

const subjectRes = (c: Call): PermissionsResource => ({ type: "subject", subject: c.params.id! });

const truthy = (value: string | null): boolean => value === "true" || value === "1";

/** The caller's ReBAC subject (`POST /api/me/relation`). */
const relationSubjectOf = (c: Call, principal: Principal): string =>
  c.ctx.relationSubject?.(principal) ?? `user:${principal.id}`;

/** `?name=` or `undefined` when absent / empty. */
const queryOf = (c: Call, name: string): string | undefined => c.query.get(name) || undefined;

/** The relationship a request names: the JSON body, or `?object=&relation=&subject=` (DELETE). */
async function relationshipOf(c: Call) {
  if (queryOf(c, "object") === undefined) return c.body(relationshipBodySchema);
  const fromQuery: Record<string, string> = {};
  for (const name of ["object", "relation", "subject", "reason"]) {
    const value = queryOf(c, name);
    if (value !== undefined) fromQuery[name] = value;
  }
  return parseInput(relationshipBodySchema, fromQuery);
}

/** A role-only playground check runs as this placeholder (no record, no grants). */
const ROLE_PREVIEW_ID = "\u0000role-preview";

// ─── Routes ─────────────────────────────────────────────────────────────────────────────────

const ROUTES: ApiRoute[] = [
  // --- Public ---------------------------------------------------------------------------------
  {
    method: "GET",
    path: "/healthcheck",
    operationId: "healthcheck",
    summary: "Liveness probe",
    tag: "panel",
    response: { status: 200, schema: "Health", description: "Alive" },
    handle: () => json({ ok: true }),
  },
  {
    method: "GET",
    path: "/api/openapi.json",
    operationId: "getOpenApi",
    summary: "This OpenAPI 3.1 document",
    tag: "panel",
    response: { status: 200, schema: { type: "object" }, description: "OpenAPI 3.1" },
    handle: (c) => json(c.ctx.openapi?.() ?? {}),
  },

  // --- Admin: catalog -------------------------------------------------------------------------
  {
    method: "GET",
    path: "/api/catalog",
    operationId: "getCatalog",
    summary: "The catalog: roles, assignable permissions, labels and every rule path",
    tag: "catalog",
    action: "catalog:read",
    resource: () => ({ type: "catalog" }),
    response: { status: 200, schema: "CatalogView", description: "Catalog" },
    handle: (c) => json(catalogView(c.ctx.engine.catalog, c.ctx.engine.roleSource)),
  },

  // --- Admin: subjects ------------------------------------------------------------------------
  {
    method: "GET",
    path: "/api/subjects",
    operationId: "listSubjects",
    summary: "Every subject with a record or a grant, sorted by id",
    tag: "subjects",
    action: "subjects:read",
    query: [{ name: "search", type: "string", description: "Substring of id, name or email." }],
    resource: () => ({ type: "subject" }),
    response: { status: 200, schema: "SubjectList", description: "Subjects" },
    async handle(c) {
      const search = c.query.get("search")?.trim().toLowerCase() || undefined;
      let subjects = await c.ctx.engine.listSubjects();
      if (search !== undefined) {
        subjects = subjects.filter((s) =>
          [s.id, s.name, s.email].some((f) => f?.toLowerCase().includes(search)),
        );
      }
      return json({ subjects } satisfies SubjectList);
    },
  },
  {
    method: "GET",
    path: "/api/subjects/:id",
    operationId: "getSubject",
    summary: "A subject's record, grants, effective role and active permissions",
    tag: "subjects",
    action: "subjects:read",
    query: [
      {
        name: "includeExpired",
        type: "string",
        description: "`true` to include expired grants.",
      },
    ],
    resource: subjectRes,
    response: { status: 200, schema: "SubjectDetail", description: "Subject" },
    async handle(c) {
      const id = c.params.id!;
      const detail = await subjectDetail(c.ctx.engine, id);
      if (truthy(c.query.get("includeExpired"))) {
        detail.grants = (await c.ctx.engine.getSubject(id, { includeExpired: true })).grants;
      }
      return json(detail);
    },
  },
  {
    method: "PUT",
    path: "/api/subjects/:id",
    operationId: "updateSubject",
    summary: "Assign or clear a stored role; set or clear the display name / email",
    description:
      '`role: null` clears the stored assignment (the auth provider\'s role, or `defaultRole`, applies again). A field left out is kept. The role change is recorded in the history with the principal as actor. With `roleSource: "external"` a `role` is refused (409 `ROLES_EXTERNAL`); name / email updates still work.',
    tag: "subjects",
    action: "roles:write",
    resource: subjectRes,
    body: "SubjectUpdate",
    response: { status: 200, schema: "SubjectDetail", description: "The updated subject" },
    async handle(c) {
      const id = c.params.id!;
      const body = await c.body(subjectUpdateBodySchema);
      const { engine } = c.ctx;
      if (body.role !== undefined) {
        if (body.role !== null && !engine.catalog.isRole(body.role)) {
          throw new UnknownRoleError(body.role);
        }
        await engine.setRole({
          subject: id,
          role: body.role,
          actor: actorOf(c),
          ...(body.reason !== undefined ? { reason: body.reason } : {}),
        });
      }
      if (body.name !== undefined || body.email !== undefined) {
        await engine.upsertSubject({
          id,
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.email !== undefined ? { email: body.email } : {}),
        });
      }
      return json(await subjectDetail(engine, id));
    },
  },

  // --- Admin: grants --------------------------------------------------------------------------
  {
    method: "GET",
    path: "/api/grants",
    operationId: "listGrants",
    summary: "Grants by subject, by permission, both, or all (sorted by subject, permission)",
    tag: "grants",
    action: "grants:read",
    query: [
      { name: "subject", type: "string", description: "One subject's grants." },
      { name: "permission", type: "string", description: "One permission's grants." },
      { name: "includeExpired", type: "string", description: "`true` to include expired." },
    ],
    resource: (c) => ({
      type: "grant",
      ...(c.query.get("subject") ? { subject: c.query.get("subject")! } : {}),
      ...(c.query.get("permission") ? { permission: c.query.get("permission")! } : {}),
    }),
    response: { status: 200, schema: "GrantList", description: "Grants" },
    async handle(c) {
      const subject = c.query.get("subject") || undefined;
      const permission = c.query.get("permission") || undefined;
      const grants = await c.ctx.engine.list({
        ...(subject !== undefined ? { subject } : {}),
        ...(permission !== undefined ? { permission } : {}),
        ...(truthy(c.query.get("includeExpired")) ? { includeExpired: true } : {}),
      });
      return json({ grants });
    },
  },
  {
    method: "POST",
    path: "/api/grants",
    operationId: "grant",
    summary: "Grant a permission (idempotent: 201 when created, 200 when it already existed)",
    tag: "grants",
    action: "grants:write",
    async resource(c) {
      const { subject, permission } = await c.body(grantBodySchema);
      return { type: "grant", subject, permission };
    },
    body: "GrantInput",
    response: { status: 201, schema: "GrantResult", description: "Granted" },
    async handle(c) {
      const body = await c.body(grantBodySchema);
      const result = await c.ctx.engine.grant({ ...body, actor: actorOf(c) });
      return json(result, result.created ? 201 : 200);
    },
  },
  {
    method: "DELETE",
    path: "/api/grants/:subject/:permission",
    operationId: "revoke",
    summary: "Revoke a permission (idempotent: `removed: false` when absent)",
    description: "The reason is read from the JSON body `{ reason }` or the `?reason=` query.",
    tag: "grants",
    action: "grants:write",
    query: [{ name: "reason", type: "string", description: "Why (when there is no body)." }],
    resource: (c) => ({
      type: "grant",
      subject: c.params.subject!,
      permission: c.params.permission!,
    }),
    body: "RevokeInput",
    bodyRequired: false,
    response: { status: 200, schema: "RevokeResult", description: "Revoked (or nothing to do)" },
    async handle(c) {
      const body = await c.body(revokeBodySchema);
      const reason = body.reason ?? (c.query.get("reason") || undefined);
      return json(
        await c.ctx.engine.revoke({
          subject: c.params.subject!,
          permission: c.params.permission!,
          actor: actorOf(c),
          ...(reason !== undefined ? { reason } : {}),
        }),
      );
    },
  },

  // --- Admin: history -------------------------------------------------------------------------
  {
    method: "GET",
    path: "/api/history",
    operationId: "history",
    summary: "Grant / revoke / role history, newest first (cursor pagination)",
    tag: "history",
    action: "history:read",
    query: [
      { name: "subject", type: "string", description: "One subject's history." },
      { name: "limit", type: "integer", description: "Page size, 1–1000 (default 50)." },
      { name: "cursor", type: "string", description: "The previous page's `nextCursor`." },
    ],
    resource: (c) => ({
      type: "history",
      ...(c.query.get("subject") ? { subject: c.query.get("subject")! } : {}),
    }),
    response: { status: 200, schema: "HistoryPage", description: "A page of history" },
    async handle(c) {
      const subject = c.query.get("subject") || undefined;
      const cursor = c.query.get("cursor") || undefined;
      const limit = intParam(c.query.get("limit"), { name: "limit" });
      return json(
        await c.ctx.engine.history({
          ...(subject !== undefined ? { subject } : {}),
          ...(limit !== undefined ? { limit } : {}),
          ...(cursor !== undefined ? { cursor } : {}),
        }),
      );
    },
  },

  // --- Admin: check playground ----------------------------------------------------------------
  {
    method: "POST",
    path: "/api/check",
    operationId: "check",
    summary: "Check playground: decide a path for a subject, a role, or a guest, with reasons",
    description:
      "`subject` checks a subject (its grants, and its stored role or the provider's from `lookupSubject`). `role` alone checks the role with no subject and no grants (`subject: null` in the result). Both: `role` is the provider's role (a stored role still wins unless `roleSource` is `external`). Neither: a guest. A denial is `200` with `allowed: false`.",
    tag: "check",
    action: "check:run",
    async resource(c) {
      const body = await c.body(checkBodySchema);
      return {
        type: "check",
        subject: body.subject ?? null,
        ...(body.role !== undefined ? { role: body.role } : {}),
        path: body.path,
      };
    },
    body: "CheckInput",
    response: { status: 200, schema: "CheckResult", description: "The decision" },
    async handle(c) {
      const body = await c.body(checkBodySchema);
      const { engine } = c.ctx;
      const catalog = engine.catalog;
      if (body.role !== undefined && !catalog.isRole(body.role)) {
        throw new UnknownRoleError(body.role);
      }
      let subject: SubjectIdentity | null = null;
      let preview = false;
      if (body.subject) {
        subject = { id: body.subject, ...(body.role !== undefined ? { role: body.role } : {}) };
      } else if (body.role !== undefined && body.role !== catalog.guestRole) {
        subject = { id: ROLE_PREVIEW_ID, role: body.role };
        preview = true;
      }
      const facts = body.ctx !== undefined ? [{ ctx: body.ctx }] : [];
      const ability = await engine.ability(subject, ...(facts as []));
      const result = (await ability.checkAsync(body.path, body.data)) as CheckResult;
      return json(serializeCheck(preview ? { ...result, subject: null } : result));
    },
  },

  // --- Admin: relationships (ReBAC, ADR 0013) -------------------------------------------------
  {
    method: "GET",
    path: "/api/relationships",
    operationId: "readRelationships",
    summary: "Stored relationships by object (or type), relation and/or subject (paginated)",
    tag: "relationships",
    action: "relationships:read",
    query: [
      { name: "object", type: "string", description: "`type:id`, or a bare `type`." },
      { name: "relation", type: "string", description: "One relation." },
      { name: "subject", type: "string", description: "Exactly this subject reference." },
      { name: "limit", type: "integer", description: "Page size, 1–1000 (default 100)." },
      { name: "cursor", type: "string", description: "The previous page's `nextCursor`." },
    ],
    resource: (c) => ({
      type: "relationship",
      ...(queryOf(c, "object") ? { object: queryOf(c, "object")! } : {}),
      ...(queryOf(c, "relation") ? { relation: queryOf(c, "relation")! } : {}),
      ...(queryOf(c, "subject") ? { subject: queryOf(c, "subject")! } : {}),
    }),
    response: { status: 200, schema: "RelationshipPage", description: "A page of relationships" },
    async handle(c) {
      const limit = intParam(c.query.get("limit"), { name: "limit" });
      const query: Record<string, unknown> = {};
      for (const name of ["object", "relation", "subject", "cursor"]) {
        const value = queryOf(c, name);
        if (value !== undefined) query[name] = value;
      }
      if (limit !== undefined) query.limit = limit;
      return json(await c.ctx.engine.readRelationships(query));
    },
  },
  {
    method: "POST",
    path: "/api/relationships",
    operationId: "writeRelationship",
    summary: "Write a relationship (idempotent: 201 when created, 200 when it already existed)",
    description:
      "Validated against the catalog's relation schema (400 `INVALID_RELATION` when the schema doesn't allow the subject on that relation).",
    tag: "relationships",
    action: "relationships:write",
    async resource(c) {
      const { object, relation, subject } = await c.body(relationshipBodySchema);
      return { type: "relationship", object, relation, subject };
    },
    body: "RelationshipInput",
    response: { status: 201, schema: "WriteRelationshipResult", description: "Written" },
    async handle(c) {
      const body = await c.body(relationshipBodySchema);
      const result = await c.ctx.engine.writeRelationship({ ...body, actor: actorOf(c) });
      return json(result, result.created ? 201 : 200);
    },
  },
  {
    method: "DELETE",
    path: "/api/relationships",
    operationId: "deleteRelationship",
    summary: "Delete a relationship (idempotent: `removed: false` when absent)",
    description:
      "The tuple comes from the JSON body `{ object, relation, subject, reason? }` or the `?object=&relation=&subject=&reason=` query.",
    tag: "relationships",
    action: "relationships:write",
    query: [
      { name: "object", type: "string", description: "When there is no body." },
      { name: "relation", type: "string", description: "When there is no body." },
      { name: "subject", type: "string", description: "When there is no body." },
      { name: "reason", type: "string", description: "When there is no body." },
    ],
    async resource(c) {
      const { object, relation, subject } = await relationshipOf(c);
      return { type: "relationship", object, relation, subject };
    },
    body: "RelationshipInput",
    bodyRequired: false,
    response: {
      status: 200,
      schema: "DeleteRelationshipResult",
      description: "Deleted (or nothing to do)",
    },
    async handle(c) {
      const tuple = await relationshipOf(c);
      return json(await c.ctx.engine.deleteRelationship({ ...tuple, actor: actorOf(c) }));
    },
  },
  {
    method: "POST",
    path: "/api/relationships/check",
    operationId: "checkRelation",
    summary:
      "Does a subject have a relation on an object? With the path of relations that decided it",
    description: "A denial is `200` with `allowed: false` and an empty `path`.",
    tag: "relationships",
    action: "relationships:read",
    async resource(c) {
      const { object, relation, subject } = await c.body(relationCheckBodySchema);
      return { type: "relationship", object, relation, subject };
    },
    body: "RelationCheckInput",
    response: { status: 200, schema: "RelationCheckResult", description: "The decision" },
    async handle(c) {
      return json(
        await c.ctx.engine.checkRelation((await c.body(relationCheckBodySchema)) as never),
      );
    },
  },
  {
    method: "GET",
    path: "/api/relationships/objects",
    operationId: "listObjects",
    summary: "The objects of a type on which a subject has a relation",
    description:
      "A walk backwards over the reverse index, bounded by `maxDepth`; fine for app-scale data (see docs/REBAC.md).",
    tag: "relationships",
    action: "relationships:read",
    query: [
      {
        name: "subject",
        type: "string",
        description: "`user:ana`, `group:eng#member`.",
        required: true,
      },
      { name: "relation", type: "string", description: "A relation of `type`.", required: true },
      { name: "type", type: "string", description: "The object type.", required: true },
    ],
    resource: (c) => ({
      type: "relationship",
      ...(queryOf(c, "subject") ? { subject: queryOf(c, "subject")! } : {}),
      ...(queryOf(c, "relation") ? { relation: queryOf(c, "relation")! } : {}),
    }),
    response: { status: 200, schema: "ObjectList", description: "Objects, sorted" },
    async handle(c) {
      const objects = await c.ctx.engine.listObjects({
        subject: c.query.get("subject") ?? "",
        relation: c.query.get("relation") ?? "",
        type: c.query.get("type") ?? "",
      } as never);
      return json({ objects });
    },
  },
  {
    method: "GET",
    path: "/api/relationships/subjects",
    operationId: "listRelationSubjects",
    summary: "The subjects that have a relation on an object (usersets expanded)",
    tag: "relationships",
    action: "relationships:read",
    query: [
      { name: "object", type: "string", description: "`type:id`.", required: true },
      {
        name: "relation",
        type: "string",
        description: "A relation of the object's type.",
        required: true,
      },
      { name: "type", type: "string", description: "Only subjects of this type." },
    ],
    resource: (c) => ({
      type: "relationship",
      ...(queryOf(c, "object") ? { object: queryOf(c, "object")! } : {}),
      ...(queryOf(c, "relation") ? { relation: queryOf(c, "relation")! } : {}),
    }),
    response: { status: 200, schema: "SubjectRefList", description: "Subjects, sorted" },
    async handle(c) {
      const type = queryOf(c, "type");
      const subjects = await c.ctx.engine.listRelationSubjects({
        object: c.query.get("object") ?? "",
        relation: c.query.get("relation") ?? "",
        ...(type !== undefined ? { type } : {}),
      } as never);
      return json({ subjects });
    },
  },

  // --- Runtime: the caller --------------------------------------------------------------------
  {
    method: "GET",
    path: "/api/me",
    operationId: "me",
    summary: "The caller's snapshot: id, effective role and active permissions (ADR 0009)",
    tag: "runtime",
    authenticate: true,
    runtime: true,
    response: { status: 200, schema: "PermissionsSnapshot", description: "Snapshot" },
    async handle(c) {
      if (!c.principal) return NO_PRINCIPAL();
      return json(await c.ctx.engine.snapshot(callerOf(c.principal)));
    },
  },
  {
    method: "POST",
    path: "/api/me/check",
    operationId: "meCheck",
    summary: "Decide a path for the caller, with reasons",
    description:
      "Advisory (for UI gating): `data` comes from the caller. Enforce on the server with the engine. The rules' `ctx` comes from the server's `checkContext` option, never from the body.",
    tag: "runtime",
    authenticate: true,
    runtime: true,
    body: "MeCheckInput",
    response: { status: 200, schema: "CheckResult", description: "The decision" },
    async handle(c) {
      if (!c.principal) return NO_PRINCIPAL();
      const body = await c.body(meCheckBodySchema);
      const subject = callerOf(c.principal);
      const facts = c.ctx.checkContext
        ? [{ ctx: await c.ctx.checkContext(c.request, subject) }]
        : [];
      const ability = await c.ctx.engine.ability(subject, ...(facts as []));
      return json(serializeCheck((await ability.checkAsync(body.path, body.data)) as CheckResult));
    },
  },
  {
    method: "POST",
    path: "/api/me/relation",
    operationId: "meRelation",
    summary: "Does the caller have a relation on an object? (ReBAC, with the path)",
    description:
      "The caller is the subject `user:{id}` unless the server's `relationSubject` option maps it. Advisory for UI gating; enforce on the server.",
    tag: "runtime",
    authenticate: true,
    runtime: true,
    body: "MeRelationInput",
    response: { status: 200, schema: "RelationCheckResult", description: "The decision" },
    async handle(c) {
      if (!c.principal) return NO_PRINCIPAL();
      const body = await c.body(meRelationBodySchema);
      return json(
        await c.ctx.engine.checkRelation({
          subject: relationSubjectOf(c, c.principal),
          relation: body.relation,
          object: body.object,
        } as never),
      );
    },
  },
];

/** The documented route table (every API route, in match order). */
export const API_ROUTES: readonly RouteSpec[] = ROUTES;

/** The paths served as the bootstrap config (not in {@link API_ROUTES}). */
export const CONFIG_PATHS: readonly string[] = ["/config", "/api/config"];

const CONFIG_ROUTES: ApiRoute[] = CONFIG_PATHS.map((path) => ({
  method: "GET",
  path,
  operationId: path === "/config" ? "getConfig" : "getApiConfig",
  summary: "SPA bootstrap config: title, readonly, the caller and the actions it may perform",
  tag: "panel",
  authenticate: true,
  hidden: true,
  response: { status: 200, schema: "PanelConfig", description: "Panel config" },
  handle: async (c) => json(await panelConfig(c)),
}));

/** Domain errors by name (ADR 0008); see `@xtandard/kit/server` `mapError`. */
export const ERRORS: ErrorMap = {
  NoSubjectError: { status: 401, code: "NO_SUBJECT" },
  ForbiddenError: { status: 403, code: "FORBIDDEN" },
  UnknownPermissionError: { status: 400, code: "UNKNOWN_PERMISSION" },
  UnknownRoleError: { status: 400, code: "UNKNOWN_ROLE" },
  NotFoundError: { status: 404, code: "NOT_FOUND" },
  ReadonlyError: { status: 423, code: "READONLY" },
  ExternalRolesError: { status: 409, code: "ROLES_EXTERNAL" },
  AsyncRuleError: { status: 500, code: "ASYNC_RULE" },
  RelationSchemaError: { status: 400, code: "INVALID_RELATION" },
  RelationDepthError: { status: 422, code: "RELATION_DEPTH" },
};

/** Build the API router for one panel. */
export function createApiRouter(
  ctx: ApiContext,
): Router<PermissionsAction, PermissionsResource, ApiContext, never, RouteTag> {
  return createRouter<PermissionsAction, PermissionsResource, ApiContext, never, RouteTag>({
    routes: [...CONFIG_ROUTES, ...ROUTES],
    context: ctx,
    readonly: ctx.readonly,
    isMutatingAction,
    readonlyStatus: 423,
    readonlyMessage: (route) =>
      `Cannot ${route.operationId}: @xtandard/permissions is in readonly mode.`,
    auth: ctx.auth,
    authorization: ctx.authorization,
    errors: ERRORS,
  });
}

/** Map domain errors to HTTP responses (ADR 0008), by name across bundles. */
export function mapError(err: unknown): Response {
  return kitMapError(err, ERRORS);
}
