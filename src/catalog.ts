/**
 * The catalog: roles, assignable permissions and per-role rules, declared once
 * in code and shared by the server, the browser and the admin panel (ADR 0002).
 *
 * `definePermissions()` wraps `defineAuthorization` from
 * `@xtandard/lib/policy/permix` (which owns role parsing, the assignable list,
 * the sync-only rule helpers, `createAbility` and `explain`) and adds what the
 * product needs on top: `managerRoles`, labels for the panel, the
 * `directGrants` switch and `effectiveRole()`. The rule user is fixed to
 * {@link PermissionsSubject}, whose `role` the engine sets to the subject's
 * effective role.
 *
 * Depends only on `@xtandard/lib/policy/permix` (and its `permix` peer), so
 * browsers and edge runtimes can import it.
 *
 * @example
 * ```ts
 * import { definePermissions } from "@xtandard/permissions/catalog";
 *
 * type Definition = { post: ["read", { name: "publish"; type: Post }, "delete"] };
 *
 * export const permissions = definePermissions<Definition>()({
 *   roles: ["guest", "member", "editor", "admin"], // least → most privileged
 *   guestRole: "guest",
 *   defaultRole: "member",
 *   managerRoles: ["admin"],
 *   assignable: ["post:moderate", "billing:refund"],
 *   labels: { roles: { admin: "Administrator" }, permissions: { "post:moderate": "Moderate posts" } },
 *   rules: {
 *     guest: () => ({ post: { read: true, publish: false, delete: false } }),
 *     member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => ({
 *       post: {
 *         read: true,
 *         publish: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () =>
 *           hasPermission(permissions, "post:moderate"),
 *         ),
 *         delete: false,
 *       },
 *     }),
 *     editor: () => ({ post: { read: true, publish: true, delete: false } }),
 *     admin: () => ({ post: { read: true, publish: true, delete: true } }),
 *   },
 * });
 * ```
 *
 * @module catalog
 */

import {
  defineAuthorization,
  defineRelations,
  type Authorization,
  type AuthorizationConfig,
  type Definition,
  type RelationSchema,
} from "./policy.ts";

/** A catalog without relations (ReBAC off): no object type, so no relation query type-checks. */
export type NoRelations = Record<never, never>;

export {
  computed,
  defineRelations,
  direct,
  exclusion,
  from,
  intersection,
  RelationDepthError,
  RelationSchemaError,
  union,
} from "./policy.ts";
export type {
  ObjectRef,
  RelationExpr,
  RelationSchema,
  RelationTuple,
  SubjectRef,
} from "./policy.ts";

/** The user the rules see: the engine passes the subject with its effective `role`. */
export interface PermissionsSubject {
  /** The subject id (a user id in 0.1). */
  id: string;
  /** The effective role (stored assignment, else the auth provider's, else `defaultRole`). */
  role: string;
  name?: string;
  email?: string;
  /** Extra facts from the auth provider (claims, profile fields). */
  attributes?: Record<string, unknown>;
}

/**
 * Who a check is for, as an auth provider reports it. `role` may be one role, several (the most
 * privileged known one wins, see {@link PermissionsCatalog.effectiveRole}) or missing
 * (`defaultRole`); a stored role assignment overrides it.
 */
export interface SubjectIdentity {
  id: string;
  role?: string | readonly string[] | null;
  name?: string;
  email?: string;
  attributes?: Record<string, unknown>;
}

/** A human label: a string, or a label with a description. */
export type LabelInput = string | { label: string; description?: string };

/** A normalized label. */
export interface Label {
  label: string;
  description?: string;
}

/** What `definePermissions` adds on top of the lib's `AuthorizationConfig`. */
export interface CatalogMeta<
  R extends string,
  P extends string,
  S extends RelationSchema = NoRelations,
> {
  /**
   * The relation schema (ReBAC, ADR 0013), built with `defineRelations` and the `direct` /
   * `computed` / `from` / `union` / `intersection` / `exclusion` builders. Validated again here.
   * Without it, relationship writes and checks throw `RelationSchemaError`.
   */
  relations?: S;
  /**
   * Roles that may grant / revoke / assign roles by default (an auth provider can override it).
   * Default: the most privileged role (the last of `roles`).
   */
  managerRoles?: readonly R[];
  /** Labels and descriptions for the admin panel. Missing entries default to the key. */
  labels?: {
    roles?: Partial<Record<R, LabelInput>>;
    permissions?: Partial<Record<P, LabelInput>>;
  };
  /**
   * When `true`, a non-expired grant whose name equals the checked path allows it outright
   * (`reason: "grant"`), for catalogs whose assignable names are paths. Default `false`: grants
   * only matter through the rules (ADR 0005).
   */
  directGrants?: boolean;
}

/**
 * The configuration of {@link definePermissions}: the lib's `AuthorizationConfig` (roles ordered
 * **least → most privileged**, `guestRole`, `defaultRole`, `assignable`, `rules`) without
 * `getRole` (the engine sets the role), plus {@link CatalogMeta}.
 */
export type PermissionsConfig<
  D extends Definition,
  R extends string,
  P extends string,
  X,
  S extends RelationSchema = NoRelations,
> = Omit<AuthorizationConfig<D, R, P, PermissionsSubject, X>, "getRole"> &
  CatalogMeta<NoInfer<R>, NoInfer<P>, S>;

/** A catalog: the wrapped lib `Authorization` plus the product metadata. */
export interface PermissionsCatalog<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
  S extends RelationSchema = RelationSchema,
> {
  /** The lib authorization (`createAbility`, `createRules`, `parseRole`, …). */
  readonly authorization: Authorization<D, R, P, PermissionsSubject, X>;
  /** Every role, least → most privileged. */
  readonly roles: readonly R[];
  /** The role of a request without a subject. */
  readonly guestRole: R;
  /** The role of a signed-in subject whose role is missing or unknown. */
  readonly defaultRole: R;
  /** The assignable permissions. */
  readonly assignable: readonly P[];
  /** Roles that may manage permissions by default. */
  readonly managerRoles: readonly R[];
  /** Labels for every role and permission (defaulting to the key). */
  readonly labels: {
    readonly roles: Readonly<Record<R, Label>>;
    readonly permissions: Readonly<Record<P, Label>>;
  };
  /** See {@link CatalogMeta.directGrants}. */
  readonly directGrants: boolean;
  /** The relation schema (ReBAC), `null` when the catalog declares none. */
  readonly relations: S | null;
  /** True when `value` is one of `roles`. */
  isRole(value: unknown): value is R;
  /** True when `value` is one of `assignable`. */
  isAssignable(value: unknown): value is P;
  /** True when `role` is one of `managerRoles`. */
  isManagerRole(role: unknown): boolean;
  /** A signed-in subject's role: `value` when it is a known non-guest role, else `defaultRole`. */
  parseRole(value: unknown): R;
  /**
   * The effective role of a signed-in subject from what an auth provider reports: one role, several
   * (an array, or a comma-separated string as better-auth's admin plugin stores them) → the most
   * privileged known one; none known (or missing) → `defaultRole`. Never the guest role.
   */
  effectiveRole(raw: string | readonly string[] | null | undefined): R;
}

/**
 * The permission type of a catalog: the `assignable` union, or `string` for a roles-only catalog
 * (`assignable: []` infers `never`, which no generic `AnyPermissionsCatalog` slot accepts because
 * rules are contravariant in it). Every permission is still rejected at runtime there.
 */
export type PermissionUnion<P extends string> = [P] extends [never] ? string : P;

/** Any catalog (for generic constraints). */
// oxlint-disable-next-line typescript/no-explicit-any -- variance: rules are contravariant in the role type.
export type AnyPermissionsCatalog = PermissionsCatalog<any, any, any, any, any>;

/** The permix definition of a catalog. */
// oxlint-disable-next-line typescript/no-explicit-any -- variance, see AnyPermissionsCatalog.
export type DefinitionOf<C> = C extends PermissionsCatalog<infer D, any, any, any, any> ? D : never;
/** The role union of a catalog. */
export type RoleOf<C> = C extends { readonly roles: readonly (infer R)[] } ? R : never;
/** The assignable-permission union of a catalog. */
export type PermissionOf<C> = C extends { readonly assignable: readonly (infer P)[] } ? P : never;
/** The rule context (`ctx`) type of a catalog. */
// oxlint-disable-next-line typescript/no-explicit-any -- variance, see AnyPermissionsCatalog.
export type CtxOf<C> = C extends PermissionsCatalog<any, any, any, infer X, any> ? X : never;
/** The relation schema of a catalog. */
// oxlint-disable-next-line typescript/no-explicit-any -- variance, see AnyPermissionsCatalog.
export type RelationsOf<C> = C extends PermissionsCatalog<any, any, any, any, infer S> ? S : never;

const normalizeLabel = (key: string, input: LabelInput | undefined): Label =>
  input === undefined
    ? { label: key }
    : typeof input === "string"
      ? { label: input }
      : { label: input.label, ...(input.description ? { description: input.description } : {}) };

function labelMap<K extends string>(
  keys: readonly K[],
  inputs: Partial<Record<K, LabelInput>> | undefined,
): Record<K, Label> {
  const out = Object.create(null) as Record<K, Label>;
  for (const key of keys) {
    out[key] = normalizeLabel(key, inputs && Object.hasOwn(inputs, key) ? inputs[key] : undefined);
  }
  return out;
}

function buildCatalog<
  D extends Definition,
  R extends string,
  P extends string,
  X,
  S extends RelationSchema,
>(
  authorization: Authorization<D, R, P, PermissionsSubject, X>,
  meta: CatalogMeta<R, P, S>,
): PermissionsCatalog<D, R, P, X, S> {
  const { roles, guestRole, defaultRole, assignable } = authorization.config;
  if (roles.length === 0) throw new Error("definePermissions: roles must not be empty");
  const managerRoles = meta.managerRoles ?? [roles[roles.length - 1]!];
  for (const role of managerRoles) {
    if (!authorization.isRole(role)) {
      throw new Error(`definePermissions: managerRoles "${role}" is not in roles`);
    }
    if (role === guestRole) {
      throw new Error(`definePermissions: the guest role "${role}" can't be a manager role`);
    }
  }
  const managers = new Set<string>(managerRoles);
  const rank = new Map<string, number>(roles.map((role, index) => [role, index]));

  const effectiveRole = (raw: string | readonly string[] | null | undefined): R => {
    const candidates =
      typeof raw === "string" ? raw.split(",").map((s) => s.trim()) : Array.isArray(raw) ? raw : [];
    let best: R | undefined;
    for (const candidate of candidates) {
      // parseRole maps unknown / guest values to defaultRole; only keep real matches.
      if (!authorization.isRole(candidate) || candidate === guestRole) continue;
      if (best === undefined || rank.get(candidate)! > rank.get(best)!) best = candidate;
    }
    return best ?? authorization.parseRole(undefined);
  };

  return Object.freeze({
    authorization,
    roles,
    guestRole,
    defaultRole,
    assignable,
    managerRoles: Object.freeze([...managerRoles]),
    labels: Object.freeze({
      roles: Object.freeze(labelMap(roles, meta.labels?.roles)),
      permissions: Object.freeze(labelMap(assignable, meta.labels?.permissions)),
    }),
    directGrants: meta.directGrants ?? false,
    relations: meta.relations ? defineRelations(meta.relations) : null,
    isRole: authorization.isRole,
    isAssignable: authorization.isAssignable,
    isManagerRole: (role: unknown) => typeof role === "string" && managers.has(role),
    parseRole: authorization.parseRole,
    effectiveRole,
  });
}

/**
 * Define the catalog. Curried like the lib's `defineAuthorization`: the permix definition and the
 * rule context type go in the first call, the roles and permissions are inferred by the second:
 * `definePermissions<Definition, Ctx>()({ ... })`.
 *
 * Rules are synchronous (a rule that returns a Promise denies and throws `AsyncRuleError`); load
 * what they need first and pass it as `ctx` or as the checked data. A rule wrapped in the lib's
 * `asyncRule()` is evaluated only by the engine's async `check()` / `can()`, never by the
 * synchronous `ability()` (ADR 0005).
 *
 * @throws {Error} When `guestRole`, `defaultRole` or a `managerRoles` entry is not in `roles`, a
 * role has no rules, or the guest role is a manager role.
 */
export function definePermissions<D extends Definition, X = undefined>() {
  return <
    const R extends string,
    const P extends string,
    const S extends RelationSchema = NoRelations,
  >(
    config: PermissionsConfig<D, R, P, X, S>,
  ): PermissionsCatalog<D, R, PermissionUnion<P>, X, S> => {
    const { managerRoles, labels, directGrants, relations, ...authorizationConfig } = config;
    const authorization = defineAuthorization<D, PermissionsSubject, X>()<R, PermissionUnion<P>>({
      ...authorizationConfig,
      getRole: (subject: PermissionsSubject) => subject.role,
    } as unknown as AuthorizationConfig<D, R, PermissionUnion<P>, PermissionsSubject, X>);
    return buildCatalog<D, R, PermissionUnion<P>, X, S>(authorization, {
      ...(managerRoles ? { managerRoles } : {}),
      ...(labels ? { labels: labels as CatalogMeta<R, PermissionUnion<P>>["labels"] } : {}),
      ...(directGrants !== undefined ? { directGrants } : {}),
      ...(relations ? { relations } : {}),
    });
  };
}

/**
 * Wrap an existing lib `Authorization` (from `defineAuthorization`) as a catalog. Its config is
 * re-defined with `getRole: (subject) => subject.role`, so its rules receive a
 * {@link PermissionsSubject} (`{ id, role, name?, email?, attributes? }`) as `user`; rules that read
 * other user fields must move them into `attributes` or `ctx`.
 */
export function fromAuthorization<
  D extends Definition,
  R extends string,
  P extends string,
  X,
  const S extends RelationSchema = NoRelations,
>(
  // oxlint-disable-next-line typescript/no-explicit-any -- any user type: the rules are re-bound to PermissionsSubject.
  authorization: Authorization<D, R, P, any, X>,
  meta: CatalogMeta<NoInfer<R>, NoInfer<P>, S> = {},
): PermissionsCatalog<D, R, P, X, S> {
  const { getRole: _ignored, ...config } = authorization.config;
  const rebound = defineAuthorization<D, PermissionsSubject, X>()<R, P>({
    ...(config as Omit<AuthorizationConfig<D, R, P, PermissionsSubject, X>, "getRole">),
    getRole: (subject) => subject.role,
  });
  return buildCatalog(rebound, meta);
}
