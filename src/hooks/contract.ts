/**
 * Control-plane hooks fired around grant, revoke, role and relationship writes (mirrors the
 * family's hooks contract, `@xtandard/kit/hooks`).
 *
 * - `before` runs sequentially before the write commits. **Throw to deny**
 *   (e.g. {@link HookDeniedError}); the error propagates to the caller.
 * - `after` runs once committed, for side effects (audit, webhooks, cache
 *   busting). Errors are isolated and reported via `onHookError`.
 *
 * A re-grant of an existing grant, a revoke of nothing, a role set to the
 * role already stored, a re-write of a stored relationship and a delete of a
 * missing one are no-ops: they fire neither `before` nor `after`.
 * Checks never go through hooks.
 *
 * @module
 */

import {
  createHookErrorReporter,
  type HookErrorReporter as KitHookErrorReporter,
  type Hooks,
  type HooksInput,
} from "@xtandard/kit/hooks";
import type { Actor, Grant, Relationship, SubjectRecord } from "../schema.ts";

/** Events delivered to `before` hooks (the write has not happened yet). */
export type BeforeEvent =
  | { type: "grant.create"; subject: string; grant: Grant; actor: Actor | null }
  | { type: "grant.revoke"; subject: string; grant: Grant; actor: Actor | null; reason?: string }
  | {
      type: "role.set";
      subject: string;
      /** The new role; `null` clears the stored assignment. */
      role: string | null;
      previous: string | null;
      actor: Actor | null;
      reason?: string;
    }
  | {
      type: "relationship.write";
      /** The tuple's subject reference (`user:ana`, `group:eng#member`). */
      subject: string;
      relationship: Relationship;
      actor: Actor | null;
    }
  | {
      type: "relationship.delete";
      subject: string;
      relationship: Relationship;
      actor: Actor | null;
      reason?: string;
    };

/** Events delivered to `after` hooks (committed). */
export type AfterEvent =
  | { type: "grant.created"; subject: string; grant: Grant; actor: Actor | null; at: string }
  | {
      type: "grant.revoked";
      subject: string;
      grant: Grant;
      actor: Actor | null;
      reason?: string;
      at: string;
    }
  | {
      type: "role.changed";
      subject: string;
      role: string | null;
      previous: string | null;
      record: SubjectRecord;
      actor: Actor | null;
      reason?: string;
      at: string;
    }
  | {
      type: "relationship.written";
      subject: string;
      relationship: Relationship;
      actor: Actor | null;
      at: string;
    }
  | {
      type: "relationship.deleted";
      subject: string;
      relationship: Relationship;
      actor: Actor | null;
      reason?: string;
      at: string;
    };

/** The discriminant strings of {@link BeforeEvent} / {@link AfterEvent}. */
export type BeforeEventType = BeforeEvent["type"];
export type AfterEventType = AfterEvent["type"];

export { HookDeniedError, normalizeHooks, runAfter, runBefore } from "@xtandard/kit/hooks";

/** A hook: implement either side or both. */
export type PermissionsHooks = Hooks<BeforeEvent, AfterEvent>;

/** Accepts a single hook, an array, or nothing. */
export type PermissionsHooksInput = HooksInput<BeforeEvent, AfterEvent>;

/** Reports an error thrown by an `after` hook. */
export type HookErrorReporter = KitHookErrorReporter<AfterEvent>;

/** Default `after`-hook error reporter: warn with the `[@xtandard/permissions]` prefix, never throw. */
export const defaultHookErrorReporter: HookErrorReporter =
  createHookErrorReporter("@xtandard/permissions");
