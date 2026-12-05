import { describe, expect, test } from "vitest";
import { definePermissions, fromAuthorization } from "../src/catalog.ts";
import { defineAuthorization } from "../src/policy.ts";
import { catalog } from "./fixtures.ts";

describe("definePermissions", () => {
  test("exposes the catalog", () => {
    expect(catalog.roles).toEqual(["guest", "member", "editor", "admin"]);
    expect(catalog.assignable).toEqual(["post:moderate", "billing:refund"]);
    expect(catalog.guestRole).toBe("guest");
    expect(catalog.defaultRole).toBe("member");
    expect(catalog.managerRoles).toEqual(["admin"]);
    expect(catalog.directGrants).toBe(false);
    expect(catalog.isRole("editor")).toBe(true);
    expect(catalog.isRole("owner")).toBe(false);
    expect(catalog.isAssignable("post:moderate")).toBe(true);
    expect(catalog.isAssignable("post:moderat")).toBe(false);
  });

  test("labels default to the key and accept descriptions", () => {
    expect(catalog.labels.roles.admin).toEqual({ label: "Administrator" });
    expect(catalog.labels.roles.editor).toEqual({ label: "Editor", description: "Edits posts" });
    expect(catalog.labels.roles.member).toEqual({ label: "member" });
    expect(catalog.labels.permissions["post:moderate"]).toEqual({ label: "Moderate posts" });
    expect(catalog.labels.permissions["billing:refund"]).toEqual({ label: "billing:refund" });
  });

  test("managerRoles default to the most privileged role", () => {
    const c = definePermissions<{ a: ["b"] }>()({
      roles: ["guest", "user", "owner"],
      guestRole: "guest",
      defaultRole: "user",
      assignable: [],
      rules: {
        guest: () => ({ a: { b: false } }),
        user: () => ({ a: { b: false } }),
        owner: () => ({ a: { b: true } }),
      },
    });
    expect(c.managerRoles).toEqual(["owner"]);
    expect(c.isManagerRole("owner")).toBe(true);
    expect(c.isManagerRole("user")).toBe(false);
    expect(c.isManagerRole(undefined)).toBe(false);
  });

  test("rejects invalid configuration", () => {
    const rules = { guest: () => ({ a: { b: false } }), user: () => ({ a: { b: true } }) };
    const base = {
      roles: ["guest", "user"] as const,
      guestRole: "guest",
      defaultRole: "user",
      assignable: [],
      rules,
    } as const;
    expect(() =>
      // @ts-expect-error — not a role
      definePermissions<{ a: ["b"] }>()({ ...base, managerRoles: ["root"] }),
    ).toThrow(/managerRoles "root"/);
    expect(() => definePermissions<{ a: ["b"] }>()({ ...base, managerRoles: ["guest"] })).toThrow(
      /guest role/,
    );
    expect(() =>
      // @ts-expect-error — not a role
      definePermissions<{ a: ["b"] }>()({ ...base, defaultRole: "nobody" }),
    ).toThrow(/defaultRole/);
  });
});

describe("effectiveRole", () => {
  test("one known role", () => {
    expect(catalog.effectiveRole("editor")).toBe("editor");
  });
  test("several → the most privileged known one", () => {
    expect(catalog.effectiveRole(["member", "admin", "editor"])).toBe("admin");
    expect(catalog.effectiveRole(["owner", "editor"])).toBe("editor");
    expect(catalog.effectiveRole("member, admin")).toBe("admin");
  });
  test("unknown, missing or guest → defaultRole", () => {
    expect(catalog.effectiveRole("owner")).toBe("member");
    expect(catalog.effectiveRole(undefined)).toBe("member");
    expect(catalog.effectiveRole(null)).toBe("member");
    expect(catalog.effectiveRole([])).toBe("member");
    expect(catalog.effectiveRole("guest")).toBe("member");
  });
  test("prototype keys are never roles", () => {
    for (const raw of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(catalog.effectiveRole(raw)).toBe("member");
      expect(catalog.isRole(raw)).toBe(false);
      expect(catalog.parseRole(raw)).toBe("member");
    }
  });
});

describe("fromAuthorization", () => {
  test("re-binds an existing authorization's rules to the subject's role", () => {
    interface AppUser {
      id: string;
      roles: string[];
    }
    const authorization = defineAuthorization<{ doc: ["edit"] }, AppUser>()({
      roles: ["anon", "user", "staff"],
      guestRole: "anon",
      defaultRole: "user",
      assignable: ["doc:edit"],
      getRole: (user: AppUser) => user.roles[0],
      rules: {
        anon: () => ({ doc: { edit: false } }),
        user: ({ permissions }, { hasPermission }) => ({
          doc: { edit: hasPermission(permissions, "doc:edit") },
        }),
        staff: () => ({ doc: { edit: true } }),
      },
    });
    const c = fromAuthorization(authorization, {
      managerRoles: ["staff"],
      labels: { roles: { staff: "Staff" } },
    });
    expect(c.roles).toEqual(["anon", "user", "staff"]);
    expect(c.managerRoles).toEqual(["staff"]);
    expect(c.labels.roles.staff.label).toBe("Staff");
    const ability = c.authorization.createAbility({ id: "u", role: "staff" });
    expect(ability.role).toBe("staff");
    expect(ability.can("doc.edit")).toBe(true);
    expect(
      c.authorization
        .createAbility({ id: "u", role: "user" }, { permissions: ["doc:edit"] })
        .can("doc.edit"),
    ).toBe(true);
    expect(fromAuthorization(authorization).managerRoles).toEqual(["staff"]);
  });
});
