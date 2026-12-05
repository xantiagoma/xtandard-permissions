/**
 * OpenAPI 3.1 description of the panel's HTTP API, served at `GET {basePath}/api/openapi.json`
 * and returned by `createFetchHandler(...).openapi()` (merge it into the host's document).
 *
 * Paths come from the router's own table ({@link API_ROUTES}), so every served route is
 * documented; admin routes carry their action as `x-action`, runtime routes `x-runtime: true`.
 * Component schemas are hand-authored (no generation dependency, the family's precedent).
 *
 * @module
 */

import {
  buildOpenApiDocument as kitBuildOpenApiDocument,
  errorResponse,
  ref,
} from "@xtandard/kit/server/router";
import { ALL_ACTIONS, isMutatingAction } from "../authorization/contract.ts";
import { API_ROUTES, CONFIG_PATHS, type RouteSpec } from "./routes.ts";

/** Options for {@link buildOpenApiDocument}. */
export interface OpenApiOptions {
  /** Mount prefix used in the `servers` url (e.g. `"/permissions"`). */
  basePath?: string;
  /** Document title. Default `"@xtandard/permissions"`. */
  title?: string;
  /** Document version. Default `"1"` (the HTTP API version, not the package version). */
  version?: string;
}

type Schema = Record<string, unknown>;

const str: Schema = { type: "string" };
const int: Schema = { type: "integer" };
const bool: Schema = { type: "boolean" };
const time: Schema = { type: "string", format: "date-time" };
const nullableStr: Schema = { type: ["string", "null"] };
const nullableTime: Schema = { type: ["string", "null"], format: "date-time" };
const strings: Schema = { type: "array", items: str };
const arrayOf = (name: string): Schema => ({ type: "array", items: ref(name) });
const obj = (properties: Schema, required: string[] = [], extra: Schema = {}): Schema => ({
  type: "object",
  ...(required.length ? { required } : {}),
  properties,
  ...extra,
});

const REASONS = ["grant", "role-rule", "denied-by-rule", "rule-threw", "unknown-path"];
const roleSourceMode: Schema = {
  type: "string",
  enum: ["stored", "external"],
  description:
    "Who owns roles: `stored` (a stored role wins) or `external` (the auth provider; role changes are refused).",
};
const roleSource: Schema = {
  type: "string",
  enum: ["stored", "provider", "default"],
  description:
    "What decided the effective role: a stored assignment, the auth provider's role, or the catalog's `defaultRole`.",
};

const schemas: Record<string, Schema> = {
  Health: obj({ ok: bool }, ["ok"]),
  PanelConfig: obj(
    {
      title: str,
      logoUrl: str,
      basePath: str,
      readonly: bool,
      roleSource: roleSourceMode,
      authenticated: bool,
      principal: {
        oneOf: [
          obj({ id: str, role: str, roleSource, name: str, email: str }, ["id", "role"]),
          { type: "null" },
        ],
      },
      allowed: {
        type: "array",
        items: { type: "string", enum: [...ALL_ACTIONS] },
        description: "The actions the caller may perform (mutating ones left out when readonly).",
      },
    },
    ["title", "basePath", "readonly", "roleSource", "authenticated", "principal", "allowed"],
  ),
  LabeledKey: obj({ key: str, label: str, description: str }, ["key", "label"]),
  CatalogView: obj(
    {
      roles: { ...arrayOf("LabeledKey"), description: "Least → most privileged." },
      assignable: arrayOf("LabeledKey"),
      guestRole: str,
      defaultRole: str,
      managerRoles: strings,
      directGrants: bool,
      roleSource: roleSourceMode,
      paths: { ...strings, description: "Every leaf rule path of every role, sorted." },
      relations: {
        oneOf: [arrayOf("RelationTypeView"), { type: "null" }],
        description: "The relation schema (ReBAC); `null` when the catalog declares none.",
      },
    },
    [
      "roles",
      "assignable",
      "guestRole",
      "defaultRole",
      "managerRoles",
      "directGrants",
      "roleSource",
      "paths",
      "relations",
    ],
  ),
  RelationTypeView: obj(
    {
      type: str,
      relations: {
        type: "array",
        items: obj(
          {
            name: str,
            subjects: {
              ...strings,
              description:
                'What may be stored: "user", "group#member", "user:*" (empty: computed only).',
            },
            rule: { ...str, description: "The rule on one line." },
          },
          ["name", "subjects", "rule"],
        ),
      },
    },
    ["type", "relations"],
  ),
  Relationship: obj(
    {
      object: { ...str, description: '"doc:1"' },
      relation: str,
      subject: { ...str, description: '"user:ana", "group:eng#member" or "user:*"' },
      createdBy: nullableStr,
      createdAt: time,
      reason: str,
    },
    ["object", "relation", "subject", "createdBy", "createdAt"],
  ),
  RelationshipPage: obj({ relationships: arrayOf("Relationship"), nextCursor: nullableStr }, [
    "relationships",
    "nextCursor",
  ]),
  RelationshipInput: obj(
    { object: str, relation: str, subject: str, reason: { ...str, maxLength: 1000 } },
    ["object", "relation", "subject"],
  ),
  WriteRelationshipResult: obj({ relationship: ref("Relationship"), created: bool }, [
    "relationship",
    "created",
  ]),
  DeleteRelationshipResult: obj(
    { removed: bool, relationship: { oneOf: [ref("Relationship"), { type: "null" }] } },
    ["removed", "relationship"],
  ),
  RelationCheckInput: obj({ subject: str, relation: str, object: str }, [
    "subject",
    "relation",
    "object",
  ]),
  MeRelationInput: obj({ relation: str, object: str }, ["relation", "object"]),
  RelationCheckResult: obj(
    {
      allowed: bool,
      path: {
        ...strings,
        description:
          'When allowed, the hops from the object to the subject, e.g. ["doc:1#viewer", "folder:7#viewer (from doc:1#parent)", "group:eng#member", "user:ana"].',
      },
    },
    ["allowed", "path"],
  ),
  ObjectList: obj({ objects: strings }, ["objects"]),
  SubjectRefList: obj({ subjects: strings }, ["subjects"]),
  SubjectSummary: obj(
    {
      id: str,
      role: { ...nullableStr, description: "The stored role assignment, if any." },
      effectiveRole: str,
      roleSource,
      name: str,
      email: str,
      grantCount: int,
    },
    ["id", "role", "effectiveRole", "roleSource", "grantCount"],
  ),
  SubjectList: obj({ subjects: arrayOf("SubjectSummary") }, ["subjects"]),
  SubjectRecord: obj({ id: str, role: str, name: str, email: str, updatedAt: time }, [
    "id",
    "updatedAt",
  ]),
  SubjectDetail: obj(
    {
      id: str,
      record: { oneOf: [ref("SubjectRecord"), { type: "null" }] },
      role: { ...nullableStr, description: "The stored role assignment, if valid." },
      grants: arrayOf("Grant"),
      effectiveRole: str,
      roleSource,
      permissions: { ...strings, description: "Active assignable permissions." },
    },
    ["id", "record", "role", "grants", "effectiveRole", "roleSource", "permissions"],
  ),
  SubjectUpdate: obj({
    role: { ...nullableStr, description: "`null` clears the stored role." },
    name: { ...nullableStr, description: "`null` clears it." },
    email: { ...nullableStr, description: "`null` clears it." },
    reason: { ...str, maxLength: 1000, description: "Recorded with a role change." },
  }),
  Grant: obj(
    {
      subject: str,
      permission: str,
      grantedBy: nullableStr,
      grantedAt: time,
      reason: str,
      expiresAt: nullableTime,
    },
    ["subject", "permission", "grantedBy", "grantedAt"],
  ),
  GrantList: obj({ grants: arrayOf("Grant") }, ["grants"]),
  GrantInput: obj(
    {
      subject: str,
      permission: { ...str, description: "One of the catalog's assignable permissions." },
      reason: { ...str, maxLength: 1000 },
      expiresAt: {
        type: ["string", "number", "null"],
        description: "ISO-8601 or unix ms, in the future; `null` = never.",
      },
    },
    ["subject", "permission"],
  ),
  GrantResult: obj({ grant: ref("Grant"), created: bool }, ["grant", "created"]),
  RevokeInput: obj({ reason: { ...str, maxLength: 1000 } }),
  RevokeResult: obj({ removed: bool, grant: { oneOf: [ref("Grant"), { type: "null" }] } }, [
    "removed",
    "grant",
  ]),
  HistoryEntry: obj(
    {
      id: str,
      type: { type: "string", enum: ["grant", "revoke", "role", "relate", "unrelate"] },
      subject: str,
      object: { ...str, description: "For relate / unrelate." },
      relation: { ...str, description: "For relate / unrelate." },
      permission: str,
      role: nullableStr,
      previousRole: nullableStr,
      expiresAt: nullableTime,
      actor: nullableStr,
      reason: str,
      at: time,
    },
    ["id", "type", "subject", "actor", "at"],
  ),
  HistoryPage: obj({ entries: arrayOf("HistoryEntry"), nextCursor: nullableStr }, [
    "entries",
    "nextCursor",
  ]),
  CheckInput: obj(
    {
      subject: { ...nullableStr, description: "A stored subject." },
      role: { ...str, description: "A role (alone: no subject, no grants)." },
      path: { ...str, description: 'A permix path, e.g. "post.publish".' },
      data: { description: "The data the rule at `path` reads." },
      ctx: { description: "The rules' app context, for catalogs that declare one." },
    },
    ["path"],
  ),
  MeCheckInput: obj({ path: str, data: { description: "The data the rule reads." } }, ["path"]),
  CheckExplanation: obj(
    {
      type: { type: "string", enum: ["allowed", "denied", "unknown_path"] },
      path: str,
      role: str,
      permissions: strings,
      decidedBy: { type: "string", enum: ["constant", "predicate", "threw", "missing"] },
      error: { ...str, description: "The message of the error a throwing rule raised." },
    },
    ["type", "path", "role", "permissions", "decidedBy"],
  ),
  CheckResult: obj(
    {
      allowed: bool,
      path: str,
      subject: nullableStr,
      role: str,
      roleSource: { ...roleSource, description: "What decided `role` (absent for a guest)." },
      reason: { type: "string", enum: REASONS },
      explanation: ref("CheckExplanation"),
    },
    ["allowed", "path", "subject", "role", "reason", "explanation"],
  ),
  PermissionsSnapshot: obj(
    {
      subject: obj({ id: nullableStr, role: str, roleSource }, ["id", "role"]),
      permissions: strings,
    },
    ["subject", "permissions"],
  ),
};

/** Runtime routes: authenticated (not public), no `x-action`, no 403. */
function operation(spec: RouteSpec, op: Schema): Schema {
  if (!spec.runtime) return op;
  const { security: _public, ...rest } = op;
  const responses = rest.responses as Record<string, Schema>;
  return {
    ...rest,
    "x-runtime": true,
    responses: { ...responses, "401": errorResponse("Not authenticated") },
  };
}

/** The bootstrap config operation (served at both {@link CONFIG_PATHS}). */
const configOperation = (operationId: string): Schema => ({
  operationId,
  tags: ["panel"],
  summary: "SPA bootstrap config: title, readonly, the caller and its allowed actions",
  security: [],
  responses: {
    "200": {
      description: "Panel config",
      content: { "application/json": { schema: ref("PanelConfig") } },
    },
  },
});

/**
 * Build the OpenAPI 3.1 document for the panel API.
 *
 * @example
 * ```ts
 * import { buildOpenApiDocument } from "@xtandard/permissions";
 * const doc = buildOpenApiDocument({ basePath: "/permissions" });
 * ```
 */
export function buildOpenApiDocument(options: OpenApiOptions = {}): Record<string, unknown> {
  const doc = kitBuildOpenApiDocument({
    routes: API_ROUTES,
    title: options.title ?? "@xtandard/permissions",
    version: options.version ?? "1",
    description:
      "Permissions admin API (catalog, subjects, grants, roles, relationships, history, check playground) and runtime API for the caller (`/api/me`). A denial is not an error: checks answer 200 with `allowed: false`.",
    ...(options.basePath !== undefined ? { basePath: options.basePath } : {}),
    tags: [
      { name: "panel", description: "Bootstrap, health, this document" },
      { name: "catalog", description: "Roles, assignable permissions, rule paths" },
      { name: "subjects", description: "Subjects and their stored roles" },
      { name: "grants", description: "Grant and revoke assignable permissions" },
      { name: "history", description: "Grant / revoke / role / relationship history" },
      { name: "check", description: "Check playground" },
      { name: "relationships", description: "Relationship tuples (ReBAC): write, check, list" },
      { name: "runtime", description: "The caller's own snapshot and checks" },
    ],
    schemas,
    bearerDescription: "Host-issued bearer credentials (e.g. a JWT with auth/jwt).",
    isMutatingAction,
    readonlyStatus: 423,
    operation: (spec, op) => {
      const out = operation(spec as RouteSpec, op);
      if (spec.operationId === "grant") {
        const responses = out.responses as Record<string, Schema>;
        responses["200"] = {
          description: "Already granted (unchanged)",
          content: { "application/json": { schema: ref("GrantResult") } },
        };
      }
      if (spec.operationId === "updateSubject") {
        const responses = out.responses as Record<string, Schema>;
        responses["409"] = errorResponse(
          'Roles are managed by the auth provider (`roleSource: "external"`; code `ROLES_EXTERNAL`)',
        );
      }
      if (spec.operationId === "writeRelationship") {
        const responses = out.responses as Record<string, Schema>;
        responses["200"] = {
          description: "Already stored (unchanged)",
          content: { "application/json": { schema: ref("WriteRelationshipResult") } },
        };
      }
      return out;
    },
  });
  const paths: Record<string, unknown> = {};
  for (const path of CONFIG_PATHS) {
    paths[path] = { get: configOperation(path === "/config" ? "getConfig" : "getApiConfig") };
  }
  return { ...doc, paths: { ...paths, ...(doc.paths as Record<string, unknown>) } };
}
