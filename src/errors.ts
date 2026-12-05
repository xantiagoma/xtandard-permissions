/**
 * Typed errors. Every class sets a distinct `name`: the kit maps errors to HTTP
 * responses **by name** (`isNamed`), so a copy from another bundle still maps.
 *
 * | name                     | when                                                            |
 * | ------------------------ | --------------------------------------------------------------- |
 * | `NoSubjectError`         | a write (or a check) without a subject id — never `""`          |
 * | `UnknownPermissionError` | a permission not in the catalog's `assignable` list             |
 * | `UnknownRoleError`       | a role not in the catalog's `roles`                             |
 * | `ForbiddenError`         | the caller may not manage permissions                           |
 * | `NotFoundError`          | a referenced record does not exist                              |
 * | `ReadonlyError`          | a mutation on a `readonly` engine                               |
 * | `ExternalRolesError`     | `setRole()` with `roleSource: "external"` (the provider owns roles) |
 * | `ValidationError`        | malformed input (the kit's, with `errors` / `issues`)           |
 * | `AsyncRuleError`         | a rule returned a Promise (the lib's; the check denied)         |
 *
 * @module
 */

export { ValidationError, type ValidationIssue } from "@xtandard/kit/util";
export { AsyncRuleError } from "./policy.ts";

/** A write (or a check) needs a subject id and got none (no session, or an empty id). */
export class NoSubjectError extends Error {
  constructor(message = "A subject id is required (no session, or an empty id).") {
    super(message);
    this.name = "NoSubjectError";
  }
}

/** The permission is not in the catalog's `assignable` list. */
export class UnknownPermissionError extends Error {
  /** The rejected permission. */
  readonly permission: string;
  constructor(permission: unknown) {
    super(
      `Unknown permission ${JSON.stringify(String(permission))}: not in the catalog's assignable list.`,
    );
    this.name = "UnknownPermissionError";
    this.permission = String(permission);
  }
}

/** The role is not one of the catalog's `roles` (or may not be assigned). */
export class UnknownRoleError extends Error {
  /** The rejected role. */
  readonly role: string;
  constructor(role: unknown, message?: string) {
    super(message ?? `Unknown role ${JSON.stringify(String(role))}: not in the catalog's roles.`);
    this.name = "UnknownRoleError";
    this.role = String(role);
  }
}

/** The caller may not perform the operation (e.g. grant without a manager role). */
export class ForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** A referenced record does not exist. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

/** Thrown by mutating operations when the engine is readonly. */
export class ReadonlyError extends Error {
  constructor(operation: string) {
    super(`Cannot ${operation}: @xtandard/permissions is in readonly mode.`);
    this.name = "ReadonlyError";
  }
}

/**
 * `setRole()` on an engine whose `roleSource` is `"external"`: roles are managed by the auth
 * provider, so a stored role would be ignored (ADR 0014). HTTP 409 `ROLES_EXTERNAL`.
 */
export class ExternalRolesError extends Error {
  constructor(
    message = 'Roles are managed by the auth provider (roleSource: "external"); change the role there.',
  ) {
    super(message);
    this.name = "ExternalRolesError";
  }
}
