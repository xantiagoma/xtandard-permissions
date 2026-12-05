/** Role sources (ADR 0014): `roleSource: "stored" | "external"` and `lookupSubject`. */
import { describe, expect, test, vi } from "vitest";
import { externalRoles, type SubjectIdentity } from "../src/auth-provider/contract.ts";
import { betterAuthProvider } from "../src/auth-provider/better-auth.ts";
import { jwtProvider } from "../src/auth-provider/jwt.ts";
import { sessionProvider } from "../src/auth-provider/session.ts";
import { createPermissions } from "../src/engine.ts";
import { ExternalRolesError, ReadonlyError } from "../src/errors.ts";
import { subjectKey } from "../src/keys.ts";
import { buildOpenApiDocument } from "../src/server/openapi.ts";
import { createFetchHandler } from "../src/server/create-fetch-handler.ts";
import { createMemoryStorage } from "../src/storage/memory.ts";
import { createTestClock, createTestPermissions } from "../src/testing.ts";
import { catalog } from "./fixtures.ts";
import { as, body, headerProvider, NOW, req } from "./server-helpers.ts";

/** A provider directory: id → identity (what `lookupSubject` answers). */
const directory: Record<string, SubjectIdentity> = {
  ana: { id: "ana", role: "admin", name: "Ana", email: "ana@example.com" },
  ben: { id: "ben", role: "editor" },
  cy: { id: "cy", role: "superuser" }, // unknown to the catalog
  dee: { id: "dee", role: null },
};

const lookupOf = () =>
  vi.fn(async (id: string): Promise<SubjectIdentity | null> => directory[id] ?? null);

describe("engine: roleSource stored (default)", () => {
  test("stored role ?? identity role ?? lookup ?? defaultRole, with the deciding source", async () => {
    const lookupSubject = lookupOf();
    const { perms } = createTestPermissions({ catalog, now: NOW, lookupSubject });
    expect(perms.roleSource).toBe("stored");
    // An id only: the lookup decides.
    expect((await perms.snapshot("ana")).subject).toEqual({
      id: "ana",
      role: "admin",
      roleSource: "provider",
    });
    // The identity's role beats the lookup (no lookup call).
    lookupSubject.mockClear();
    expect((await perms.snapshot({ id: "ana", role: "member" })).subject).toEqual({
      id: "ana",
      role: "member",
      roleSource: "provider",
    });
    // `role: null` = the provider says none: default, no lookup either.
    expect((await perms.snapshot({ id: "ana", role: null })).subject.roleSource).toBe("default");
    expect(lookupSubject).not.toHaveBeenCalled();
    // Unknown role, unknown subject, no role: default.
    for (const id of ["cy", "dee", "nobody"]) {
      expect((await perms.snapshot(id)).subject).toEqual({
        id,
        role: "member",
        roleSource: "default",
      });
    }
    // A stored role wins over both (and skips the lookup).
    await perms.setRole({ subject: "ana", role: "editor" });
    lookupSubject.mockClear();
    expect((await perms.snapshot("ana")).subject.roleSource).toBe("stored");
    expect((await perms.snapshot({ id: "ana", role: "admin" })).subject.role).toBe("editor");
    expect(lookupSubject).not.toHaveBeenCalled();
  });

  test("checks report roleSource; a guest has none", async () => {
    const { perms } = createTestPermissions({ catalog, now: NOW, lookupSubject: lookupOf() });
    const byId = await perms.check("ana", "post.delete");
    expect(byId).toMatchObject({ allowed: true, role: "admin", roleSource: "provider" });
    const guest = await perms.check(null, "post.read");
    expect(guest.role).toBe("guest");
    expect("roleSource" in guest).toBe(false);
    expect((await perms.snapshot(null)).subject).toEqual({ id: null, role: "guest" });
  });

  test("lookup name / email fill the rule subject when the identity has none", async () => {
    const { perms } = createTestPermissions({ catalog, now: NOW, lookupSubject: lookupOf() });
    expect((await perms.ability("ana")).user).toMatchObject({
      id: "ana",
      role: "admin",
      name: "Ana",
      email: "ana@example.com",
    });
  });

  test("getSubject / listSubjects report effectiveRole and roleSource", async () => {
    const { perms } = createTestPermissions({ catalog, now: NOW, lookupSubject: lookupOf() });
    await perms.grant({ subject: "ana", permission: "post:moderate" });
    await perms.grant({ subject: "cy", permission: "post:moderate" });
    await perms.setRole({ subject: "ben", role: "member" });
    expect(await perms.getSubject("ana")).toMatchObject({
      role: null,
      effectiveRole: "admin",
      roleSource: "provider",
    });
    expect(await perms.listSubjects()).toEqual([
      {
        id: "ana",
        role: null,
        effectiveRole: "admin",
        roleSource: "provider",
        name: "Ana",
        email: "ana@example.com",
        grantCount: 1,
      },
      { id: "ben", role: "member", effectiveRole: "member", roleSource: "stored", grantCount: 0 },
      { id: "cy", role: null, effectiveRole: "member", roleSource: "default", grantCount: 1 },
    ]);
  });

  test("a failing lookup fails the check, but only degrades the subject list", async () => {
    const warn = vi.fn();
    const { perms } = createTestPermissions({
      catalog,
      now: NOW,
      logger: { warn },
      lookupSubject: async () => {
        throw new Error("directory down");
      },
    });
    await expect(perms.check("ana", "post.read")).rejects.toThrow("directory down");
    await perms.grant({ subject: "ana", permission: "post:moderate" });
    expect(await perms.listSubjects()).toMatchObject([
      { id: "ana", effectiveRole: "member", roleSource: "default" },
    ]);
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("engine: roleSource external", () => {
  test("the provider's role decides; a stored role is ignored", async () => {
    const storage = createMemoryStorage();
    // A role stored earlier (e.g. while the engine ran in stored mode).
    await storage.setItem(subjectKey("ana"), { id: "ana", role: "member", updatedAt: NOW });
    await storage.setItem(subjectKey("zed"), { id: "zed", role: "admin", updatedAt: NOW });
    const { perms } = createTestPermissions({
      catalog,
      now: NOW,
      storage,
      roleSource: "external",
      lookupSubject: lookupOf(),
    });
    expect(perms.roleSource).toBe("external");
    expect((await perms.snapshot("ana")).subject).toEqual({
      id: "ana",
      role: "admin",
      roleSource: "provider",
    });
    expect((await perms.snapshot({ id: "zed", role: "editor" })).subject).toEqual({
      id: "zed",
      role: "editor",
      roleSource: "provider",
    });
    // zed is unknown to the provider: the stored admin role does NOT apply.
    expect(await perms.check("zed", "post.delete")).toMatchObject({
      allowed: false,
      role: "member",
      roleSource: "default",
    });
    expect(await perms.getSubject("zed")).toMatchObject({
      role: "admin",
      effectiveRole: "member",
      roleSource: "default",
    });
    expect((await perms.listSubjects()).map((s) => [s.id, s.effectiveRole, s.roleSource])).toEqual([
      ["ana", "admin", "provider"],
      ["zed", "member", "default"],
    ]);
  });

  test("setRole throws ExternalRolesError (nothing written); upsertSubject still works", async () => {
    const { perms, events } = createTestPermissions({ catalog, now: NOW, roleSource: "external" });
    const error = await perms.setRole({ subject: "ana", role: "admin" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExternalRolesError);
    expect((error as Error).name).toBe("ExternalRolesError");
    expect((error as Error).message).toMatch(/managed by the auth provider/);
    await expect(perms.setRole({ subject: "ana", role: null })).rejects.toThrow(ExternalRolesError);
    expect(await perms.upsertSubject({ id: "ana", name: "Ana" })).toMatchObject({ name: "Ana" });
    expect((await perms.history()).entries).toEqual([]);
    expect(events).toEqual([]);
  });

  test("external mode without lookupSubject: the identity's role, else default", async () => {
    const { perms } = createTestPermissions({ catalog, now: NOW, roleSource: "external" });
    expect((await perms.snapshot({ id: "a", role: "admin,editor" })).subject.role).toBe("admin");
    expect((await perms.snapshot("a")).subject).toEqual({
      id: "a",
      role: "member",
      roleSource: "default",
    });
  });

  test("ExternalRolesError wins over ReadonlyError; readonly stored mode is unchanged", async () => {
    const ext = createTestPermissions({ catalog, roleSource: "external", readonly: true }).perms;
    await expect(ext.setRole({ subject: "a", role: "admin" })).rejects.toThrow(ExternalRolesError);
    const ro = createTestPermissions({ catalog, readonly: true }).perms;
    await expect(ro.setRole({ subject: "a", role: "admin" })).rejects.toThrow(ReadonlyError);
  });

  test("an invalid roleSource is a TypeError", () => {
    expect(() =>
      createPermissions({
        catalog,
        storage: createMemoryStorage(),
        roleSource: "provider" as never,
      }),
    ).toThrow(TypeError);
  });
});

describe("engine: lookup cache", () => {
  test("lookups are cached per subject, dropped on writes, invalidate() and expiry", async () => {
    const clock = createTestClock(NOW);
    const lookupSubject = lookupOf();
    const perms = createPermissions({
      catalog,
      storage: createMemoryStorage(),
      now: clock.now,
      cache: { ttlMs: 1_000 },
      roleSource: "external",
      lookupSubject,
    });
    await perms.check("ana", "post.read");
    await perms.check("ana", "post.delete");
    await perms.getSubject("ana");
    await perms.snapshot("ana");
    expect(lookupSubject).toHaveBeenCalledTimes(1);
    await perms.grant({ subject: "ana", permission: "post:moderate" });
    await perms.snapshot("ana");
    expect(lookupSubject).toHaveBeenCalledTimes(2);
    perms.invalidate("ana");
    await perms.snapshot("ana");
    expect(lookupSubject).toHaveBeenCalledTimes(3);
    clock.advance(1_001);
    await perms.snapshot("ana");
    expect(lookupSubject).toHaveBeenCalledTimes(4);
    await perms.snapshot("ben");
    expect(lookupSubject).toHaveBeenCalledTimes(5);
    await perms.close();
  });

  test("a failed lookup is not cached", async () => {
    let calls = 0;
    const perms = createPermissions({
      catalog,
      storage: createMemoryStorage(),
      roleSource: "external",
      lookupSubject: async (id) => {
        calls++;
        if (calls === 1) throw new Error("blip");
        return { id, role: "admin" };
      },
    });
    await expect(perms.snapshot("ana")).rejects.toThrow("blip");
    expect((await perms.snapshot("ana")).subject.role).toBe("admin");
    await perms.snapshot("ana");
    expect(calls).toBe(2);
    await perms.close();
  });
});

describe("HTTP API", () => {
  const external = (extra: Record<string, unknown> = {}) => {
    const t = createTestPermissions({
      catalog,
      now: NOW,
      roleSource: "external",
      lookupSubject: lookupOf(),
      ...extra,
    });
    const panel = createFetchHandler({ permissions: t.perms, uiDir: "/no/such/ui" });
    return { ...t, panel };
  };

  test("/config and /api/catalog expose roleSource", async () => {
    const { panel } = external();
    const config = await body(await panel.fetch(req("GET", "/config")));
    expect(config.roleSource).toBe("external");
    expect((await body(await panel.fetch(req("GET", "/api/catalog")))).roleSource).toBe("external");
    const stored = createFetchHandler({
      permissions: createTestPermissions({ catalog }).perms,
      uiDir: "/no/such/ui",
    });
    expect((await body(await stored.fetch(req("GET", "/config")))).roleSource).toBe("stored");
  });

  test("subject endpoints report the provider's role and its source", async () => {
    const { panel, perms } = external();
    await perms.grant({ subject: "ana", permission: "post:moderate" });
    const detail = await body(await panel.fetch(req("GET", "/api/subjects/ana")));
    expect(detail).toMatchObject({
      id: "ana",
      role: null,
      effectiveRole: "admin",
      roleSource: "provider",
      permissions: ["post:moderate"],
    });
    const list = await body(await panel.fetch(req("GET", "/api/subjects")));
    expect(list.subjects).toEqual([
      {
        id: "ana",
        role: null,
        effectiveRole: "admin",
        roleSource: "provider",
        name: "Ana",
        email: "ana@example.com",
        grantCount: 1,
      },
    ]);
    const unknown = await body(await panel.fetch(req("GET", "/api/subjects/ghost")));
    expect(unknown).toMatchObject({ effectiveRole: "member", roleSource: "default" });
  });

  test("PUT with a role is 409 ROLES_EXTERNAL (nothing written); name / email still update", async () => {
    const { panel, perms } = external();
    const res = await panel.fetch(req("PUT", "/api/subjects/ana", { role: "admin", name: "X" }));
    expect(res.status).toBe(409);
    const error = await body(res);
    expect(error.code).toBe("ROLES_EXTERNAL");
    expect(error.error).toMatch(/managed by the auth provider/);
    expect((await perms.getSubject("ana")).record).toBeNull();
    const cleared = await panel.fetch(req("PUT", "/api/subjects/ana", { role: null }));
    expect(cleared.status).toBe(409);
    const named = await panel.fetch(
      req("PUT", "/api/subjects/ana", { name: "Ana B", email: "b@example.com" }),
    );
    expect(named.status).toBe(200);
    expect(await body(named)).toMatchObject({
      record: { name: "Ana B", email: "b@example.com" },
      effectiveRole: "admin",
      roleSource: "provider",
    });
  });

  test("/api/me and the config principal report the caller's roleSource", async () => {
    const { perms } = external();
    const panel = createFetchHandler({
      permissions: perms,
      provider: headerProvider(),
      uiDir: "/no/such/ui",
    });
    const me = await body(await panel.fetch(req("GET", "/api/me", undefined, as("u1:editor"))));
    expect(me.subject).toEqual({ id: "u1", role: "editor", roleSource: "provider" });
    const none = await body(await panel.fetch(req("GET", "/api/me", undefined, as("u2"))));
    expect(none.subject).toEqual({ id: "u2", role: "member", roleSource: "default" });
    const config = await body(
      await panel.fetch(req("GET", "/config", undefined, as("boss:admin"))),
    );
    expect(config.principal).toMatchObject({ id: "boss", role: "admin", roleSource: "provider" });
  });

  test("the check playground reports roleSource", async () => {
    const { panel } = external();
    const result = await body(
      await panel.fetch(req("POST", "/api/check", { subject: "ana", path: "post.delete" })),
    );
    expect(result).toMatchObject({ allowed: true, role: "admin", roleSource: "provider" });
  });

  test("OpenAPI documents roleSource and the 409", () => {
    const doc = buildOpenApiDocument() as {
      paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
      components: { schemas: Record<string, { properties: Record<string, unknown> }> };
    };
    expect(doc.paths["/api/subjects/{id}"]!.put!.responses["409"]).toBeDefined();
    const { schemas } = doc.components;
    for (const name of [
      "PanelConfig",
      "CatalogView",
      "SubjectSummary",
      "SubjectDetail",
      "CheckResult",
    ]) {
      expect(schemas[name]!.properties.roleSource, name).toBeDefined();
    }
  });
});

describe("auth providers: lookupSubject", () => {
  test("betterAuthProvider reads the user with internalAdapter.findUserById", async () => {
    const users: Record<string, Record<string, unknown>> = {
      u1: { id: "u1", name: "Ana", email: "ana@example.com", role: "admin,user" },
      u2: { id: "u2", name: "", role: null },
    };
    const findUserById = vi.fn(async (id: string) => users[id] ?? null);
    const auth = {
      api: { getSession: async () => null },
      $context: Promise.resolve({ internalAdapter: { findUserById } }),
    };
    const provider = betterAuthProvider(auth, { mapRole: { user: "member" } });
    expect(await provider.lookupSubject("u1")).toEqual({
      id: "u1",
      role: ["admin", "member"],
      name: "Ana",
      email: "ana@example.com",
    });
    expect(await provider.lookupSubject("u2")).toEqual({ id: "u2", role: null });
    expect(await provider.lookupSubject("nope")).toBeNull();
    expect(findUserById).toHaveBeenCalledWith("u1");

    const perms = createPermissions({
      catalog,
      storage: createMemoryStorage(),
      ...externalRoles(provider),
    });
    expect((await perms.snapshot("u1")).subject).toEqual({
      id: "u1",
      role: "admin",
      roleSource: "provider",
    });
    // The one-liner from the docs also type-checks.
    createPermissions({
      catalog,
      storage: createMemoryStorage(),
      roleSource: "external",
      lookupSubject: provider.lookupSubject,
    });
  });

  test("betterAuthProvider: organization roles can't be looked up; no $context is a TypeError", async () => {
    const auth = {
      api: { getSession: async () => null, getActiveMemberRole: async () => ({ role: "admin" }) },
      $context: Promise.resolve({
        internalAdapter: { findUserById: async (id: string) => ({ id, role: "admin" }) },
      }),
    };
    const org = betterAuthProvider(auth, { roleSource: "organization" });
    expect(await org.lookupSubject("u1")).toEqual({ id: "u1", role: null });
    const bare = betterAuthProvider({ api: { getSession: async () => null } });
    await expect(bare.lookupSubject("u1")).rejects.toThrow(TypeError);
  });

  test("sessionProvider / jwtProvider take a lookup (roles split and mapped)", async () => {
    const lookup = async (id: string) =>
      id === "u1" ? { id, role: "org:admin,org:member", name: "Ana", email: "" } : null;
    const session = sessionProvider({
      getSession: () => null,
      map: () => null,
      lookup,
      mapRole: { "org:admin": "admin", "org:member": "member" },
    });
    expect(await session.lookupSubject!("u1")).toEqual({
      id: "u1",
      role: ["admin", "member"],
      name: "Ana",
    });
    expect(await session.lookupSubject!("u2")).toBeNull();
    const jwt = jwtProvider({ secret: "s".repeat(32), lookup });
    expect(await jwt.lookupSubject!("u1")).toMatchObject({
      id: "u1",
      role: ["org:admin", "org:member"],
    });
    expect(sessionProvider({ getSession: () => null, map: () => null }).lookupSubject).toBe(
      undefined,
    );
    expect(externalRoles({})).toEqual({ roleSource: "external", lookupSubject: undefined });
  });
});
