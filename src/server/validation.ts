/**
 * Valibot schemas of the HTTP request bodies (docs: the OpenAPI component schemas of the same
 * names). Unknown keys are dropped: the actor of every write is the authenticated principal, never
 * a body field. The engine validates the domain (assignable permission, known role, future expiry).
 *
 * @module
 */

import * as v from "valibot";
import { grantInputSchema, revokeInputSchema } from "../schema.ts";

const nonEmpty = v.pipe(v.string(), v.minLength(1, "must not be empty"));
const reason = v.pipe(v.string(), v.maxLength(1000, "must be at most 1000 characters"));
const display = v.nullable(v.pipe(v.string(), v.maxLength(500, "must be at most 500 characters")));

/** `POST /api/grants`: `{ subject, permission, reason?, expiresAt? }`. */
export const grantBodySchema = v.omit(grantInputSchema, ["actor"]);

/** `DELETE /api/grants/:subject/:permission`: optional `{ reason }`. */
export const revokeBodySchema = v.pick(revokeInputSchema, ["reason"]);

/**
 * `PUT /api/subjects/:id`: any of `role` (`null` clears the stored assignment), `name`, `email`
 * (`null` clears), plus the `reason` recorded with a role change.
 */
export const subjectUpdateBodySchema = v.object({
  role: v.optional(v.nullable(nonEmpty)),
  name: v.optional(display),
  email: v.optional(display),
  reason: v.optional(reason),
});

/**
 * `POST /api/check` (playground): a stored subject, a bare role (no subject, no grants), both (the
 * role is the provider's, a stored role still wins) or neither (a guest).
 */
export const checkBodySchema = v.object({
  subject: v.optional(v.nullable(nonEmpty)),
  role: v.optional(nonEmpty),
  path: nonEmpty,
  data: v.optional(v.unknown()),
  ctx: v.optional(v.unknown()),
});

/** `POST /api/me/check`: the caller's own check. */
export const meCheckBodySchema = v.object({
  path: nonEmpty,
  data: v.optional(v.unknown()),
});

export type GrantBody = v.InferOutput<typeof grantBodySchema>;
export type SubjectUpdateBody = v.InferOutput<typeof subjectUpdateBodySchema>;
export type CheckBody = v.InferOutput<typeof checkBodySchema>;
