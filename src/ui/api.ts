/**
 * The SPA's client for the panel's JSON API (ADR 0008; the OpenAPI document is
 * served at `api/openapi.json`). Paths are relative (resolved against the
 * injected `<base href>`) unless the React embed points the client elsewhere
 * with {@link setApiBase}.
 *
 * @module
 */

import { createApiClient, type ApiClient } from "@xtandard/kit/ui";
import type {
  CatalogView,
  CheckBody,
  CheckResult,
  Grant,
  GrantBody,
  HistoryPage,
  PanelConfig,
  RelationCheckResult,
  Relationship,
  RelationshipBody,
  RelationshipPage,
  SubjectDetail,
  SubjectRecord,
  SubjectSummary,
  SubjectUpdateBody,
} from "./types.ts";
import { PermissionsApiError } from "./types.ts";

/**
 * The client (`@xtandard/kit/ui` `createApiClient`): relative paths by default,
 * `same-origin` credentials, non-2xx responses thrown as {@link PermissionsApiError}.
 */
const client = createApiClient({ errorClass: PermissionsApiError });

export type { ApiClientOptions, FetchLike } from "@xtandard/kit/ui";

/** Point the API client at a base URL (used by `@xtandard/permissions/react/embed`). */
export const setApiBase: ApiClient["setApiBase"] = client.setApiBase;

/** Attach a bearer token on every request (`null` clears it). */
export const setApiToken: ApiClient["setApiToken"] = client.setApiToken;

/** The attached bearer token, if any. */
export const getApiToken: ApiClient["getApiToken"] = client.getApiToken;

/** The URL for an API path under the current base (the OpenAPI link). */
export const apiUrl: ApiClient["apiUrl"] = client.apiUrl;

const req = client.req;
const query = client.query;
const enc = encodeURIComponent;

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

/* ─── Panel ─────────────────────────────────────────────────────────────────── */

export function getConfig(): Promise<PanelConfig> {
  return req<PanelConfig>("config");
}

export function getCatalog(): Promise<CatalogView> {
  return req<CatalogView>("api/catalog");
}

/* ─── Subjects ──────────────────────────────────────────────────────────────── */

export async function listSubjects(): Promise<SubjectSummary[]> {
  return (await req<{ subjects: SubjectSummary[] }>("api/subjects")).subjects;
}

export function getSubject(id: string): Promise<SubjectDetail> {
  return req<SubjectDetail>(`api/subjects/${enc(id)}`);
}

export function updateSubject(id: string, body: SubjectUpdateBody): Promise<SubjectDetail> {
  return req<SubjectDetail>(`api/subjects/${enc(id)}`, send("PUT", body));
}

/* ─── Grants ────────────────────────────────────────────────────────────────── */

export async function listGrants(
  params: { subject?: string; permission?: string } = {},
): Promise<Grant[]> {
  return (await req<{ grants: Grant[] }>(`api/grants${query(params)}`)).grants;
}

export function grant(body: GrantBody): Promise<{ grant: Grant; created: boolean }> {
  return req<{ grant: Grant; created: boolean }>("api/grants", send("POST", body));
}

export function revoke(
  subject: string,
  permission: string,
  reason?: string,
): Promise<{ removed: boolean; grant: Grant | null }> {
  return req<{ removed: boolean; grant: Grant | null }>(
    `api/grants/${enc(subject)}/${enc(permission)}`,
    send("DELETE", reason ? { reason } : undefined),
  );
}

/* ─── History, check ────────────────────────────────────────────────────────── */

export function listHistory(
  params: { subject?: string; limit?: number; cursor?: string } = {},
): Promise<HistoryPage> {
  return req<HistoryPage>(`api/history${query(params)}`);
}

export function runCheck(body: CheckBody): Promise<CheckResult> {
  return req<CheckResult>("api/check", send("POST", body));
}

/* ─── Relationships (ReBAC) ─────────────────────────────────────────────────── */

export function readRelationships(
  params: {
    object?: string;
    relation?: string;
    subject?: string;
    limit?: number;
    cursor?: string;
  } = {},
): Promise<RelationshipPage> {
  return req<RelationshipPage>(`api/relationships${query(params)}`);
}

export function writeRelationship(
  body: RelationshipBody,
): Promise<{ relationship: Relationship; created: boolean }> {
  return req<{ relationship: Relationship; created: boolean }>(
    "api/relationships",
    send("POST", body),
  );
}

export function deleteRelationship(
  body: RelationshipBody,
): Promise<{ removed: boolean; relationship: Relationship | null }> {
  return req<{ removed: boolean; relationship: Relationship | null }>(
    "api/relationships",
    send("DELETE", body),
  );
}

export function checkRelation(body: {
  subject: string;
  relation: string;
  object: string;
}): Promise<RelationCheckResult> {
  return req<RelationCheckResult>("api/relationships/check", send("POST", body));
}

export async function listObjects(params: {
  subject: string;
  relation: string;
  type: string;
}): Promise<string[]> {
  return (await req<{ objects: string[] }>(`api/relationships/objects${query(params)}`)).objects;
}

export async function listRelationSubjects(params: {
  object: string;
  relation: string;
  type?: string;
}): Promise<string[]> {
  return (await req<{ subjects: string[] }>(`api/relationships/subjects${query(params)}`)).subjects;
}

export type { SubjectRecord };
