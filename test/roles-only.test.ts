import { describe, expect, test } from "vitest";
import { definePermissions } from "../src/catalog.ts";
import { UnknownPermissionError } from "../src/errors.ts";
import { createTestPermissions } from "../src/testing.ts";

describe("roles-only catalog (assignable: [])", () => {
  const catalog = definePermissions<{ doc: ["read", "edit"] }>()({
    roles: ["guest", "member", "admin"],
    guestRole: "guest",
    defaultRole: "member",
    assignable: [],
    rules: {
      guest: () => ({ doc: { read: false, edit: false } }),
      member: () => ({ doc: { read: true, edit: false } }),
      admin: () => ({ doc: { read: true, edit: true } }),
    },
  });

  test("checks work from roles alone", async () => {
    const { perms } = createTestPermissions({ catalog });
    expect(await perms.can("u1", "doc.read")).toBe(true);
    expect(await perms.can("u1", "doc.edit")).toBe(false);
    await perms.setRole({ subject: "u1", role: "admin" });
    expect(await perms.can("u1", "doc.edit")).toBe(true);
  });

  test("every grant is rejected at runtime", async () => {
    const { perms } = createTestPermissions({ catalog });
    await expect(perms.grant({ subject: "u1", permission: "doc:edit" })).rejects.toThrow(
      UnknownPermissionError,
    );
  });
});
