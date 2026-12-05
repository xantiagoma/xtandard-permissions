// README "Quick start" / GETTING_STARTED: engine, grant, check.
import { createPermissions } from "@xtandard/permissions";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { permissions, type Post } from "./permissions.ts";

export const perms = createPermissions({ catalog: permissions, storage: createMemoryStorage() });

const post: Post = { id: "p1", authorId: "user_2", status: "draft" };

// A member may publish their own posts only…
await perms.can({ id: "user_1", role: "member" }, "post.publish", post); // false

// …until an admin grants them `post:moderate`.
await perms.grant({
  subject: "user_1",
  permission: "post:moderate",
  actor: "admin_1",
  reason: "Weekend moderation",
  expiresAt: "2030-01-01T00:00:00Z", // optional: temporary access
});
await perms.can({ id: "user_1", role: "member" }, "post.publish", post); // true

// Every decision says why.
const decision = await perms.check({ id: "user_1", role: "member" }, "post.publish", post);
decision.allowed; // true
decision.reason; // "role-rule"
decision.explanation.permissions; // ["post:moderate"]

// No session = the guest role.
await perms.can(null, "post.read"); // true
