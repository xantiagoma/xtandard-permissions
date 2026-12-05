/**
 * Delegated {@link AuthorizationProvider}: wraps a decision function (sync or async) so any policy
 * works (per-subject ownership, an external policy engine) without implementing the interface.
 *
 * @module
 */

import { delegatedAuthorization as kitDelegated } from "@xtandard/kit/authorization/delegated";
import type { AuthorizationProvider, AuthorizeInput } from "./contract.ts";

/** Options for {@link delegatedAuthorization}. */
export interface DelegatedAuthorizationOptions {
  /** Return `true` to allow the {@link AuthorizeInput}. May be async. */
  authorize: (input: AuthorizeInput) => Promise<boolean> | boolean;
}

/**
 * Create an {@link AuthorizationProvider} from a plain decision function.
 *
 * @example
 * ```ts
 * import { delegatedAuthorization } from "@xtandard/permissions/authorization/delegated";
 *
 * // Support staff may read everything but only grant on their own team's subjects.
 * const authz = delegatedAuthorization({
 *   authorize: ({ principal, action, resource }) =>
 *     action !== "grants:write" ||
 *     ("subject" in resource && resource.subject?.startsWith(`${principal?.id}-team-`) === true),
 * });
 * ```
 */
export function delegatedAuthorization(
  options: DelegatedAuthorizationOptions,
): AuthorizationProvider {
  return kitDelegated(options);
}
