# ADR 0005 — Check semantics

**Status:** Accepted

## Context

permix evaluates `Boolean(rule(data))`. A rule that returns a Promise is truthy, so an async rule
inside permix **grants access even when it resolves to `false`** (origin bug 1).

## Decision

- `check(subject, path, data?, ctx?)` is async only for loading (role, grants); the evaluation is
  synchronous, through `@xtandard/lib/policy/permix`, with the sync-only rule types.
- Defence in depth: if a rule returns a thenable at runtime, the check **denies** and throws
  `AsyncRuleError` (a programming error, never a silent allow). Async facts are loaded before the
  check and passed in `ctx` / `data`.
- **Grants feed the rules.** By default a grant only matters through the rules
  (`hasPermission(permissions, "post:moderate")`), so the catalog stays the single place that says
  what a permission means. Opt-in `directGrants: true` makes a non-expired grant whose name equals
  the checked path allow it outright (`reason: "grant"`), for catalogs whose assignable names are
  paths.
- Expired grants (`expiresAt <= now`) are never passed to the rules.
- Every decision carries a reason: `grant`, `role-rule`, `denied-by-rule`, `no-rule`,
  `unknown-path`, `rule-threw`, plus the lib's `explain()` detail (role, permissions seen, and
  whether a constant, a predicate, a throwing predicate or a missing path decided).
- `ability(subject)` returns a synchronous object for many checks against one loaded snapshot.

## Consequences

Checks can't do I/O inside rules. That is the point: they are fast, deterministic and safe to run
in the browser with the same catalog (ADR 0009).
