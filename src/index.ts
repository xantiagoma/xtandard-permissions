/**
 * The root entry point: the engine (`createPermissions`), the catalog DSL, the
 * data model, typed errors, and the storage / hook contracts. Drivers live
 * behind their own subpaths (e.g. `@xtandard/permissions/storage/redis`); the
 * catalog is also importable alone from `@xtandard/permissions/catalog`.
 *
 * @example
 * ```ts
 * import { createPermissions, definePermissions } from "@xtandard/permissions";
 * import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
 *
 * const catalog = definePermissions<{ post: ["read", "publish"] }>()({
 *   roles: ["guest", "member", "admin"],
 *   guestRole: "guest",
 *   defaultRole: "member",
 *   assignable: ["post:publish"],
 *   rules: {
 *     guest: () => ({ post: { read: true, publish: false } }),
 *     member: ({ permissions }, { hasPermission }) => ({
 *       post: { read: true, publish: hasPermission(permissions, "post:publish") },
 *     }),
 *     admin: () => ({ post: { read: true, publish: true } }),
 *   },
 * });
 *
 * const perms = createPermissions({ catalog, storage: createMemoryStorage() });
 * await perms.grant({ subject: "u1", permission: "post:publish", actor: "admin_1" });
 * await perms.can("u1", "post.publish"); // true
 * ```
 *
 * @module permissions
 */

// Catalog (also at /catalog)
export { definePermissions, fromAuthorization } from "./catalog.ts";
export type {
  AnyPermissionsCatalog,
  PermissionUnion,
  CatalogMeta,
  CtxOf,
  DefinitionOf,
  Label,
  LabelInput,
  PermissionOf,
  PermissionsCatalog,
  PermissionsConfig,
  PermissionsSubject,
  RoleOf,
  SubjectIdentity,
} from "./catalog.ts";

// Policy primitives (re-exported from @xtandard/lib/policy/permix)
export {
  checkRulesAtPath,
  hasAssignedPermission,
  hasPermission,
  toPermissionSet,
} from "./policy.ts";
export type {
  Ability,
  CheckExplanation,
  Definition,
  PermissionPath,
  RuleContext,
  RuleHelpers,
  Rules,
  RulesPaths,
} from "./policy.ts";

// Data model + input schemas
export {
  actorSchema,
  grantInputSchema,
  historyQuerySchema,
  listQuerySchema,
  revokeInputSchema,
  setRoleInputSchema,
  upsertSubjectInputSchema,
} from "./schema.ts";
export type {
  Actor,
  CheckReason,
  CheckResult,
  Grant,
  GrantInput,
  HistoryEntry,
  HistoryPage,
  HistoryQuery,
  HistoryType,
  InstantInput,
  ListQuery,
  PermissionsSnapshot,
  RevokeInput,
  SetRoleInput,
  SubjectRecord,
  UpsertSubjectInput,
} from "./schema.ts";

// Engine
export { createPermissions } from "./engine.ts";
export type {
  AnyPermissions,
  FactsArgs,
  PathData,
  Permissions,
  PermissionsAbility,
  PermissionsOptions,
  RevokeResult,
  SetRoleResult,
  SubjectInput,
  SubjectSummary,
  SubjectView,
} from "./engine.ts";

// Auth provider contract (ADR 0006); implementations live in `auth/{better-auth,session,jwt}`
export { normalizeRoles, splitRoles, subjectOf, toKitAuth } from "./auth-provider/index.ts";
export type {
  KitAuth,
  KitAuthEngine,
  PermissionsAuthProvider,
  ProviderRoleOptions,
  RoleMapper,
  ToKitAuthOptions,
} from "./auth-provider/index.ts";

// Errors
export {
  AsyncRuleError,
  ForbiddenError,
  NoSubjectError,
  NotFoundError,
  ReadonlyError,
  UnknownPermissionError,
  UnknownRoleError,
  ValidationError,
} from "./errors.ts";
export type { ValidationIssue } from "./errors.ts";

// Keys
export { ROOT as KEY_ROOT } from "./keys.ts";

// Control-plane hooks
export {
  defaultHookErrorReporter,
  HookDeniedError,
  normalizeHooks,
  runAfter,
  runBefore,
} from "./hooks/contract.ts";
export type {
  AfterEvent,
  AfterEventType,
  BeforeEvent,
  BeforeEventType,
  HookErrorReporter,
  PermissionsHooks,
  PermissionsHooksInput,
} from "./hooks/contract.ts";

// Storage contract + watch composition
export { isCompareAndSwap, isTransactional, isWatchable } from "./storage/contract.ts";
export type {
  CompareAndSwapPermissionsStorage,
  PermissionsStorage,
  StorageChangeEvent,
  TransactionalPermissionsStorage,
  WatchablePermissionsStorage,
} from "./storage/contract.ts";
export { pgListenNotify, withWatch } from "./storage/watch.ts";
export type { PgNotificationClient, WatchSubscribe } from "./storage/watch.ts";

// HTTP API: the panel handler, its route table and OpenAPI document (ADR 0008)
export { createFetchHandler } from "./server/create-fetch-handler.ts";
export type {
  CreateFetchHandlerResult,
  PermissionsPanelOptions,
} from "./server/create-fetch-handler.ts";
export {
  API_ROUTES,
  catalogPaths,
  catalogView,
  CONFIG_PATHS,
  mapError,
  serializeCheck,
} from "./server/routes.ts";
export type {
  CatalogView,
  LabeledKey,
  PanelConfig,
  RouteSpec,
  RouteTag,
  SubjectDetail,
  SubjectList,
} from "./server/routes.ts";
export { buildOpenApiDocument } from "./server/openapi.ts";
export type { OpenApiOptions } from "./server/openapi.ts";
export type { PermissionsCorsOptions } from "./server/cors.ts";

// Panel auth / authorization contracts (providers live at /auth/* and /authorization/*)
export type { AuthProvider, Principal } from "./auth/contract.ts";
export { ALL_ACTIONS, isMutatingAction, MUTATING_ACTIONS } from "./authorization/contract.ts";
export type {
  AuthorizationProvider,
  AuthorizeInput,
  PermissionsAction,
  PermissionsResource,
} from "./authorization/contract.ts";
