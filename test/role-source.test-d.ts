import { describe, expectTypeOf, it } from "vitest";
import { betterAuthProvider } from "../src/auth-provider/better-auth.ts";
import { externalRoles, type PermissionsAuthProvider } from "../src/auth-provider/contract.ts";
import { sessionProvider } from "../src/auth-provider/session.ts";
import { createPermissions, type SubjectSummary, type SubjectView } from "../src/engine.ts";
import type {
  CheckResult,
  PermissionsSnapshot,
  RoleSource,
  RoleSourceMode,
} from "../src/schema.ts";
import { createMemoryStorage } from "../src/storage/memory.ts";
import { catalog } from "./fixtures.ts";

type Role = "guest" | "member" | "editor" | "admin";

describe("roleSource typing (ADR 0014)", () => {
  const storage = createMemoryStorage();

  it("the option takes stored | external and a lookup", () => {
    const perms = createPermissions({ catalog, storage, roleSource: "external" });
    expectTypeOf(perms.roleSource).toEqualTypeOf<RoleSourceMode>();
    // @ts-expect-error — not a role-source mode
    createPermissions({ catalog, storage, roleSource: "provider" });
    createPermissions({ catalog, storage, lookupSubject: (id) => ({ id, role: "admin" }) });
    createPermissions({ catalog, storage, lookupSubject: async () => null });
    // @ts-expect-error — the lookup returns an identity
    createPermissions({ catalog, storage, lookupSubject: () => "admin" });
  });

  it("wires a provider in one line", () => {
    const provider = betterAuthProvider({ api: { getSession: async () => null } });
    expectTypeOf(provider.lookupSubject).toBeFunction();
    createPermissions({
      catalog,
      storage,
      roleSource: "external",
      lookupSubject: provider.lookupSubject,
    });
    createPermissions({ catalog, storage, ...externalRoles(provider) });
    const generic: PermissionsAuthProvider = sessionProvider({
      getSession: () => null,
      map: () => null,
    });
    createPermissions({ catalog, storage, ...externalRoles(generic) });
    createPermissions({ catalog, storage, lookupSubject: generic.lookupSubject });
  });

  it("reports the source with the role", () => {
    expectTypeOf<CheckResult<Role>["roleSource"]>().toEqualTypeOf<RoleSource | undefined>();
    expectTypeOf<PermissionsSnapshot<Role>["subject"]["roleSource"]>().toEqualTypeOf<
      RoleSource | undefined
    >();
    expectTypeOf<SubjectView<Role>["effectiveRole"]>().toEqualTypeOf<Role>();
    expectTypeOf<SubjectView<Role>["roleSource"]>().toEqualTypeOf<RoleSource>();
    expectTypeOf<SubjectSummary["roleSource"]>().toEqualTypeOf<RoleSource>();
    expectTypeOf<RoleSource>().toEqualTypeOf<"stored" | "provider" | "default">();
  });
});
