import { test } from "vitest";
import { definePermissions, type AnyPermissionsCatalog } from "../src/catalog.ts";
import { createPermissions, type AnyPermissions } from "../src/engine.ts";
import { createMemoryStorage } from "../src/storage/memory.ts";

test("a roles-only catalog (no assignable permissions) is an AnyPermissionsCatalog", () => {
  const catalog = definePermissions<{ doc: ["read"] }>()({
    roles: ["guest", "member"],
    guestRole: "guest",
    defaultRole: "member",
    assignable: [],
    rules: { guest: () => ({ doc: { read: false } }), member: () => ({ doc: { read: true } }) },
  });
  const any: AnyPermissionsCatalog = catalog;
  const perms: AnyPermissions = createPermissions({ catalog, storage: createMemoryStorage() });
  void any;
  void perms;
});
