/**
 * The auth provider contract (ADR 0006). Answers two questions for the engine, the panel and the
 * router: "who is calling, and what role does their auth library give them?" and "may they manage
 * grants?".
 *
 * `@xtandard/permissions` ships `auth/better-auth`, `auth/session` and `auth/jwt` implementations;
 * any object satisfying {@link PermissionsAuthProvider} works. {@link toKitAuth} adapts one to the
 * kit's `AuthProvider` + `AuthorizationProvider`.
 *
 * @module
 */

import type { PermissionsSubject, SubjectIdentity } from "../catalog.ts";

export type { PermissionsSubject, SubjectIdentity };

/** Resolves the caller of a request. Implement it once per auth library. */
export interface PermissionsAuthProvider {
  /**
   * Who is calling? `null` = no session (the guest role for checks, 401 for manage routes). A throw
   * is a server error (500), never "no session". The id must not be empty.
   */
  getSubject(request: Request): Promise<SubjectIdentity | null> | SubjectIdentity | null;
  /**
   * May this subject grant, revoke and set roles? `subject.role` is the effective role. Default:
   * the role is one of the catalog's `managerRoles`.
   */
  canManage?(subject: PermissionsSubject, request: Request): boolean | Promise<boolean>;
  /**
   * Look a subject up by id, without a request (ADR 0014): the provider's identity, with the role
   * as `getSubject` would report it, or `null` for an unknown id. Pass it to the engine's
   * `lookupSubject` so checks by id and the panel see the provider's role of any subject.
   */
  lookupSubject?(id: string): Promise<SubjectIdentity | null> | SubjectIdentity | null;
}

/** A by-id lookup a provider can't do on its own (`sessionProvider` / `jwtProvider` `lookup`). */
export type SubjectLookupFn = (
  id: string,
) => SubjectIdentity | null | undefined | Promise<SubjectIdentity | null | undefined>;

/**
 * The engine options that hand role ownership to an auth provider (ADR 0014):
 * `{ roleSource: "external", lookupSubject }`.
 *
 * @example
 * ```ts
 * const provider = betterAuthProvider(auth);
 * const perms = createPermissions({ catalog, storage, ...externalRoles(provider) });
 * ```
 */
export function externalRoles(provider: Pick<PermissionsAuthProvider, "lookupSubject">): {
  roleSource: "external";
  lookupSubject: ((id: string) => Promise<SubjectIdentity | null>) | undefined;
} {
  const lookup = provider.lookupSubject;
  return {
    roleSource: "external",
    lookupSubject: lookup ? async (id) => (await lookup.call(provider, id)) ?? null : undefined,
  };
}

/**
 * Wrap a user-supplied lookup like `getSubject`'s result: roles split and mapped, empty fields
 * dropped. `null` for an unknown id.
 * @internal
 */
export function mappedLookup(
  lookup: SubjectLookupFn,
  mapRole: RoleMapper | undefined,
): (id: string) => Promise<SubjectIdentity | null> {
  return async (id) => {
    const found = await lookup(id);
    if (!found || typeof found.id !== "string" || found.id === "") return null;
    return identity({ ...found, role: normalizeRoles(found.role, mapRole) });
  };
}

/**
 * Renames raw roles from the auth library before the catalog parses them: a map
 * (`{ user: "member", "org:admin": "admin" }`, unmapped roles pass through) or a function
 * (return `null`/`undefined` to drop a role).
 */
export type RoleMapper =
  | Readonly<Record<string, string>>
  | ((role: string) => string | null | undefined);

/** Options every bundled provider accepts. */
export interface ProviderRoleOptions {
  /** Rename the library's roles to catalog roles. */
  mapRole?: RoleMapper;
  /** Override who may manage grants (see {@link PermissionsAuthProvider.canManage}). */
  canManage?: PermissionsAuthProvider["canManage"];
}

/**
 * Normalize a raw role value: a string is split on commas (better-auth stores `"admin,user"`), an
 * array is flattened the same way, entries are trimmed and empties dropped. Non-strings are
 * ignored.
 */
export function splitRoles(raw: unknown): string[] {
  const out: string[] = [];
  const add = (value: unknown) => {
    if (typeof value !== "string") return;
    for (const part of value.split(",")) {
      const role = part.trim();
      if (role) out.push(role);
    }
  };
  if (Array.isArray(raw)) for (const value of raw) add(value);
  else add(raw);
  return out;
}

/** {@link splitRoles} then {@link RoleMapper}; `null` when nothing is left. */
export function normalizeRoles(raw: unknown, mapRole?: RoleMapper): string[] | null {
  const roles: string[] = [];
  for (const role of splitRoles(raw)) {
    const mapped =
      mapRole === undefined
        ? role
        : typeof mapRole === "function"
          ? mapRole(role)
          : Object.hasOwn(mapRole, role)
            ? mapRole[role]
            : role;
    if (typeof mapped === "string" && mapped !== "" && !roles.includes(mapped)) roles.push(mapped);
  }
  return roles.length ? roles : null;
}

/** A string field of an unknown record, or `undefined`. */
export function stringField(source: unknown, key: string): string | undefined {
  if (!source || typeof source !== "object") return undefined;
  const value = (source as Record<string, unknown>)[key];
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** Build an identity, leaving out empty optional fields (exactOptionalPropertyTypes-friendly). */
export function identity(fields: {
  id: string;
  role?: string | readonly string[] | null | undefined;
  name?: string | null | undefined;
  email?: string | null | undefined;
  attributes?: Record<string, unknown> | undefined;
}): SubjectIdentity {
  const out: SubjectIdentity = { id: fields.id };
  if (fields.role !== undefined) out.role = fields.role;
  if (fields.name) out.name = fields.name;
  if (fields.email) out.email = fields.email;
  if (fields.attributes && Object.keys(fields.attributes).length) {
    out.attributes = fields.attributes;
  }
  return out;
}
