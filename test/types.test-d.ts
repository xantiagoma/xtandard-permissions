import { describe, expectTypeOf, it } from "vitest";
import type { PermissionOf, RoleOf } from "../src/catalog.ts";
import { createPermissions } from "../src/engine.ts";
import type { CheckResult, Grant, PermissionsSnapshot } from "../src/schema.ts";
import { createMemoryStorage } from "../src/storage/memory.ts";
import { catalog, type Post } from "./fixtures.ts";

type Role = "guest" | "member" | "editor" | "admin";
type Permission = "post:moderate" | "billing:refund";

describe("catalog typing", () => {
  it("infers roles and permissions from the const lists", () => {
    expectTypeOf<RoleOf<typeof catalog>>().toEqualTypeOf<Role>();
    expectTypeOf<PermissionOf<typeof catalog>>().toEqualTypeOf<Permission>();
    expectTypeOf(catalog.effectiveRole("x")).toEqualTypeOf<Role>();
    expectTypeOf(catalog.labels.permissions["post:moderate"].label).toEqualTypeOf<string>();
  });
});

describe("engine typing", () => {
  const perms = createPermissions({ catalog, storage: createMemoryStorage() });

  it("a typo'd permission is a type error", () => {
    // @ts-expect-error — not in assignable
    void perms.grant({ subject: "u1", permission: "post:moderat" });
    // @ts-expect-error — not in assignable
    void perms.revoke({ subject: "u1", permission: "billing:refnd" });
    // @ts-expect-error — not in assignable
    void perms.list({ permission: "nope" });
    void perms.grant({ subject: "u1", permission: "post:moderate" });
  });

  it("a typo'd role is a type error", () => {
    // @ts-expect-error — not a role
    void perms.setRole({ subject: "u1", role: "owner" });
    void perms.setRole({ subject: "u1", role: "editor" });
    void perms.setRole({ subject: "u1", role: null });
  });

  it("check paths and data are typed", () => {
    // @ts-expect-error — no such path
    void perms.check("u1", "post.pubilsh");
    // @ts-expect-error — post.publish takes a Post
    void perms.check("u1", "post.publish", { id: 1 });
    void perms.check("u1", "post.publish", { id: "p", authorId: "u1" } satisfies Post);
    void perms.can(null, "billing.refund");
  });

  it("results carry the catalog's types", async () => {
    expectTypeOf(await perms.check("u1", "post.read")).toEqualTypeOf<
      CheckResult<Role, Permission>
    >();
    expectTypeOf(
      (await perms.grant({ subject: "u", permission: "post:moderate" })).grant,
    ).toEqualTypeOf<Grant<Permission>>();
    expectTypeOf(await perms.snapshot("u1")).toEqualTypeOf<PermissionsSnapshot<Role, Permission>>();
    const ability = await perms.ability({ id: "u1", role: ["member", "admin"] });
    expectTypeOf(ability.role).toEqualTypeOf<Role>();
    // @ts-expect-error — no such path
    ability.can("post.archive");
    ability.can("post.publish", { id: "p", authorId: "u1" });
  });
});
