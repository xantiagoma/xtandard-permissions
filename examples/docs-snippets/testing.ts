// TESTING: the in-memory engine with a test clock.
import { createTestPermissions } from "@xtandard/permissions/testing";
import { expect, test } from "vitest";
import { permissions } from "./permissions.ts";

test("a temporary refund grant expires", async () => {
  const { perms, clock, events } = createTestPermissions({
    catalog: permissions,
    now: "2026-12-01T00:00:00Z",
  });
  await perms.grant({
    subject: "user_1",
    permission: "billing:refund",
    expiresAt: "2026-12-01T01:00:00Z",
  });
  expect(await perms.can("user_1", "billing.refund")).toBe(true);

  clock.advance(2 * 60 * 60 * 1000); // two hours later
  expect(await perms.can("user_1", "billing.refund")).toBe(false);
  expect(events.map((e) => e.type)).toEqual(["grant.created"]);
});

// TESTING "Testing rules without storage".
declare const post: import("./permissions.ts").Post;
const ability = permissions.authorization.createAbility(
  { id: "user_1", role: "member" },
  { permissions: ["post:moderate"] },
);
ability.can("post.publish", post);
