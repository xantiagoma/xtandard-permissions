/**
 * Test helpers: an engine on in-memory storage with a controllable clock, so
 * tests can cross grant expiries deterministically, plus every `after` hook
 * event in order.
 *
 * @example
 * ```ts
 * import { createTestPermissions } from "@xtandard/permissions/testing";
 *
 * const { perms, clock, events } = createTestPermissions({ catalog, now: "2026-12-01T00:00:00Z" });
 * await perms.grant({ subject: "u1", permission: "post:moderate", expiresAt: "2026-12-01T01:00:00Z" });
 * clock.advance(2 * 60 * 60 * 1000); // the grant has expired
 * ```
 *
 * @module testing
 */

import { createPermissions, type Permissions, type PermissionsOptions } from "./engine.ts";
import type { AfterEvent } from "./hooks/contract.ts";
import type { Definition } from "./policy.ts";
import { createMemoryStorage } from "./storage/memory.ts";

/** A controllable clock. */
export interface TestClock {
  /** Current time (unix ms) — pass as `now`. */
  now(): number;
  /** Set the time (ISO string or unix ms). */
  set(at: string | number): void;
  /** Move forward by `ms`. */
  advance(ms: number): void;
  /** Current time as ISO. */
  iso(): string;
}

/** Create a {@link TestClock} starting at `start` (default: real now). */
export function createTestClock(start: string | number = Date.now()): TestClock {
  let t = typeof start === "string" ? Date.parse(start) : start;
  return {
    now: () => t,
    set: (at) => {
      t = typeof at === "string" ? Date.parse(at) : at;
    },
    advance: (ms) => {
      t += ms;
    },
    iso: () => new Date(t).toISOString(),
  };
}

/** Options for {@link createTestPermissions}: the engine's, with `storage` optional. */
export type TestPermissionsOptions<
  D extends Definition,
  R extends string,
  P extends string,
  X,
> = Omit<PermissionsOptions<D, R, P, X>, "now" | "storage"> &
  Partial<Pick<PermissionsOptions<D, R, P, X>, "storage">> & {
    /** Start time. Default: real now. */
    now?: string | number;
  };

/** What {@link createTestPermissions} returns. */
export interface TestPermissions<D extends Definition, R extends string, P extends string, X> {
  perms: Permissions<D, R, P, X>;
  clock: TestClock;
  /** Every `after` hook event, in order. */
  events: AfterEvent[];
}

/**
 * An engine on in-memory storage (unless `storage` is given) with a test clock and the cache
 * off, collecting `after` hook events. User hooks still run.
 */
export function createTestPermissions<D extends Definition, R extends string, P extends string, X>(
  options: TestPermissionsOptions<D, R, P, X>,
): TestPermissions<D, R, P, X> {
  const clock = createTestClock(options.now);
  const events: AfterEvent[] = [];
  const userHooks = options.hooks
    ? Array.isArray(options.hooks)
      ? options.hooks
      : [options.hooks]
    : [];
  const perms = createPermissions<D, R, P, X>({
    cache: false,
    ...options,
    storage: options.storage ?? createMemoryStorage(),
    now: clock.now,
    hooks: [...userHooks, { after: (e: AfterEvent) => void events.push(e) }],
  });
  return { perms, clock, events };
}
