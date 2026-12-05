# ADR 0005 — Check semantics

**Status:** Accepted

## Context

permix evaluates `Boolean(rule(data))`. A rule that returns a Promise is truthy, so an async rule
inside permix **grants access even when it resolves to `false`** (origin bug 1).

## Decision

- `check(subject, path, data?, ctx?)` is async only for loading (role, grants); the evaluation is
  synchronous, through `@xtandard/lib/policy/permix`, with the sync-only rule types.
- Defence in depth: on the synchronous paths (`ability().check()` / `can()`, React), a rule that
  returns a thenable **denies** and throws `AsyncRuleError` (a programming error, never a silent
  allow). The engine's async `check()` / `can()` await the rule's answer, and only `true` allows,
  so a Promise resolving to `false` never grants access on either path. Async facts are loaded before the
  check and passed in `ctx` / `data`.
- Escape hatch (lib 0.8 `asyncRule()`): a rule explicitly wrapped in `asyncRule(fn)` is evaluated
  only by the engine's `check()` / `can()` (which are async anyway and use the lib's
  `explainAsync`) and by `ability.checkAsync()`. The synchronous `ability().check()` / `can()` and
  the browser (React) refuse it with `AsyncRuleError` without calling it. Prefer loading data first.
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
