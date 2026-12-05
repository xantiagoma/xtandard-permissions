/**
 * `@xtandard/permissions/hooks/log` — a reference hook that logs control-plane
 * events (grants, revokes, role changes).
 *
 * The simplest possible consumer of the hooks seam: useful as a starting point
 * for your own `after` side effects, and handy for local debugging or piping
 * admin activity to a log aggregator (`json: true` prints one JSON object per
 * line). Zero dependencies.
 *
 * @example
 * ```ts
 * import { createPermissions } from "@xtandard/permissions";
 * import { createLogHook } from "@xtandard/permissions/hooks/log";
 *
 * createPermissions({ catalog, storage, hooks: createLogHook({ json: true }) });
 * ```
 *
 * @module
 */

import * as kit from "@xtandard/kit/hooks/log";
import type { AfterEvent, BeforeEvent, PermissionsHooks } from "./contract.ts";

/**
 * Options for {@link createLogHook}: `log` (default `console.log`),
 * `includeBefore` (default `false`), `json` (one `{ source, phase, ...event }`
 * object per line) and `format`. The default text line is
 * `[@xtandard/permissions] <phase> <type> <subject>` + the JSON payload.
 */
export type LogHookOptions = Omit<
  kit.LogHookOptions<BeforeEvent, AfterEvent>,
  "source" | "describe"
>;

/**
 * Build a hook that logs each control-plane event. Never throws from `before`,
 * so it never denies a mutation — it is a pure observer.
 */
export function createLogHook(options: LogHookOptions = {}): PermissionsHooks {
  return kit.createLogHook<BeforeEvent, AfterEvent>({
    ...options,
    source: "@xtandard/permissions",
    describe: (event) => event.subject,
  });
}
