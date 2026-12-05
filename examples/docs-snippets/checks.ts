// CHECKS: engine checks, the synchronous ability, untyped paths, reasons, AsyncRuleError.
import { AsyncRuleError } from "@xtandard/permissions";
import { perms } from "./quickstart.ts";
import type { Post } from "./permissions.ts";

declare const posts: Post[];
declare const body: { path: string; data?: unknown };

// One check: loads the subject (cached), then evaluates the rule.
const decision = await perms.check({ id: "user_1", role: "member" }, "post.publish", posts[0]!);
if (!decision.allowed) console.log(decision.reason, decision.explanation.decidedBy);

// Many checks against one loaded snapshot: build the ability once, then everything is synchronous.
const ability = await perms.ability({ id: "user_1", role: "member" });
const publishable = posts.filter((post) => ability.can("post.publish", post));
ability.role; // "member"
ability.permissions; // ReadonlySet<"post:moderate" | "billing:refund">

// A path from an HTTP body: untyped, never throws on bad input; an unknown path is denied.
const result = ability.check(body.path, body.data);
result.reason; // "unknown-path" for a path the role has no rule for

// The lib's raw explanation and boolean forms are there too.
ability.explain({ path: "post.read" }).decidedBy; // "constant"
ability.checkUnknown({ path: body.path, data: body.data }).type; // "allowed" | "denied" | "unknown_path"

// A rule that returned a Promise is a bug: the check denies and throws.
try {
  ability.check("post.publish", posts[0]);
} catch (error) {
  if (error instanceof AsyncRuleError) console.error(`fix the rule at ${error.path}`);
  throw error;
}

void publishable;
