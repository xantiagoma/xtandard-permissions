/**
 * The one place `@xtandard/lib/policy/permix` (and its `permix` peer) is
 * imported. Every other module imports the policy primitives from here, so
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
