/**
 * The one place `@xtandard/lib/policy/permix` (and its `permix` peer) and
 * `@xtandard/lib/policy/rebac` are imported. Every other module imports the policy primitives from here, so
 * moving from the local link to the published `@xtandard/lib` range is a
 * one-line change in `package.json`.
 *
 * @module
 */

export {
  AsyncRuleError,
  asyncRule,
  checkRulesAtPathAsync,
  isAsyncRule,
  checkRulesAtPath,
  defineAuthorization,
  hasAssignedPermission,
  hasPermission,
  toPermissionSet,
} from "@xtandard/lib/policy/permix";
export type {
  Ability,
  AsyncRule,
  DefaultUser,
  AbilityFacts,
  Authorization,
  AuthorizationConfig,
  CheckExplanation,
  CheckerFn,
  Definition,
  PermissionPath,
  RuleContext,
  RuleHelpers,
  Rules,
  RulesPaths,
  UnknownCheckResult,
} from "@xtandard/lib/policy/permix";
export type { DataAtPath } from "permix";

// ReBAC (`@xtandard/lib/policy/rebac`, ADR 0013): the lib evaluates, this package stores and serves.
export {
  computed,
  createMemoryTuples,
  createRelationChecker,
  defineRelations,
  direct,
  exclusion,
  from,
  hasRelation,
  incomingEdges,
  intersection,
  isAllowedTuple,
  RelationDepthError,
  relationEdges,
  RelationSchemaError,
  union,
} from "@xtandard/lib/policy/rebac";
export type {
  ComputedRelation,
  DirectRelation,
  ExclusionRelation,
  FromRelation,
  IntersectionRelation,
  MemoryTuples,
  ObjectRef,
  RelationChecker,
  RelationCheckerOptions,
  RelationEdge,
  RelationExplanation,
  RelationExpr,
  RelationQuery,
  RelationSchema,
  RelationTuple,
  SubjectRef,
  TupleReadContext,
  TupleReader,
  UnionRelation,
} from "@xtandard/lib/policy/rebac";
