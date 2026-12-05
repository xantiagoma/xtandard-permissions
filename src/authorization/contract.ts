/**
 * Authorization contract for the panel's HTTP API (ADR 0008). Answers: "Can this principal perform
 * this action on this resource?"
 *
 * Every admin route consults the {@link AuthorizationProvider} with one {@link PermissionsAction}
 * and the {@link PermissionsResource} it targets. The runtime routes (`GET /api/me`,
 * `POST /api/me/check`) need only an authenticated principal and never reach the provider.
 * Ships `none` / `roles` / `delegated` implementations (the kit's, with this product's actions).
 *
 * @module
 */

import {
  defineActions,
  type AuthorizationProvider as KitAuthorizationProvider,
  type AuthorizeInput as KitAuthorizeInput,
} from "@xtandard/kit/authorization";

const ACTIONS = defineActions({
  all: [
    "catalog:read",
    "subjects:read",
    "grants:read",
    "history:read",
    "check:run",
    "relationships:read",
    "grants:write",
    "roles:write",
    "relationships:write",
  ],
  mutating: ["grants:write", "roles:write", "relationships:write"],
});

/** The full set of authorizable actions. */
export type PermissionsAction = (typeof ACTIONS.ALL_ACTIONS)[number];

/**
 * The resource an action targets. `subject` is absent on collection routes (list subjects, every
 * grant, global history).
 */
export type PermissionsResource =
  | { type: "catalog" }
  | { type: "subject"; subject?: string }
  | { type: "grant"; subject?: string; permission?: string }
  | { type: "history"; subject?: string }
  | { type: "check"; subject?: string | null; role?: string; path?: string }
  | { type: "relationship"; object?: string; relation?: string; subject?: string };

/** Input passed to {@link AuthorizationProvider.authorize}. */
export type AuthorizeInput = KitAuthorizeInput<PermissionsAction, PermissionsResource>;

/** Decides whether an action is permitted. */
export type AuthorizationProvider = KitAuthorizationProvider<
  PermissionsAction,
  PermissionsResource
>;

/** Every action, in a stable order (role presets, docs, the UI). */
export const ALL_ACTIONS: readonly PermissionsAction[] = ACTIONS.ALL_ACTIONS;

/** Actions that write state: blocked (423) when the panel is readonly. */
export const MUTATING_ACTIONS: ReadonlySet<PermissionsAction> = ACTIONS.MUTATING_ACTIONS;

/** True if the action writes state. */
export const isMutatingAction = (action: PermissionsAction): boolean =>
  ACTIONS.isMutatingAction(action);
