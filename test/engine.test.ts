import { describe, expect, test, vi } from "vitest";
import { definePermissions } from "../src/catalog.ts";
import { createPermissions } from "../src/engine.ts";
import { asyncRule } from "../src/policy.ts";
import {
  AsyncRuleError,
  NoSubjectError,
  ReadonlyError,
  UnknownPermissionError,
  UnknownRoleError,
  ValidationError,
} from "../src/errors.ts";
import { HookDeniedError, type AfterEvent, type BeforeEvent } from "../src/hooks/contract.ts";
import { grantKey, subjectKey } from "../src/keys.ts";
import { createMemoryStorage } from "../src/storage/memory.ts";
import { createUnstorageStorage } from "../src/storage/unstorage.ts";
import { createTestClock, createTestPermissions } from "../src/testing.ts";
import { createStorage } from "unstorage";
import { catalog, directCatalog, type Post } from "./fixtures.ts";

const T0 = "2026-12-01T00:00:00.000Z";
const HOUR = 3_600_000;
const post = (authorId: string): Post => ({ id: "p1", authorId });

describe("grant / revoke", () => {
  test("grant is idempotent: one record, one history entry, one after-hook", async () => {
    const { perms, events } = createTestPermissions({ catalog, now: T0 });
    const first = await perms.grant({
      subject: "u1",
      permission: "post:moderate",
      actor: "admin_1",
      reason: "trusted",
    });
    expect(first.created).toBe(true);
    expect(first.grant).toEqual({
      subject: "u1",
      permission: "post:moderate",
      grantedBy: "admin_1",
      grantedAt: T0,
      reason: "trusted",
    });
    const again = await perms.grant({
      subject: "u1",
      permission: "post:moderate",
      actor: "admin_2",
    });
    expect(again).toEqual({ grant: first.grant, created: false });
    expect(await perms.list({ subject: "u1" })).toEqual([first.grant]);
    expect((await perms.history()).entries).toHaveLength(1);
    expect(events.map((e) => e.type)).toEqual(["grant.created"]);
  });

  test("validates the subject, the permission and the input", async () => {
    const { perms } = createTestPermissions({ catalog, now: T0 });
    await expect(perms.grant({ subject: "", permission: "post:moderate" })).rejects.toThrow(
      NoSubjectError,
    );
    // @ts-expect-error — not a string
    await expect(perms.grant({ subject: undefined, permission: "post:moderate" })).rejects.toThrow(
      NoSubjectError,
    );
    // @ts-expect-error — not assignable
    await expect(perms.grant({ subject: "u1", permission: "post:moderat" })).rejects.toThrow(
      UnknownPermissionError,
    );
    // @ts-expect-error — not assignable
    await expect(perms.revoke({ subject: "u1", permission: "nope" })).rejects.toThrow(
      UnknownPermissionError,
    );
    await expect(perms.revoke({ subject: "", permission: "post:moderate" })).rejects.toThrow(
      NoSubjectError,
    );
    await expect(
      perms.grant({
        subject: "u1",
        permission: "post:moderate",
        expiresAt: "2026-11-30T00:00:00Z",
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      perms.grant({ subject: "u1", permission: "post:moderate", expiresAt: "not a date" }),
    ).rejects.toThrow(ValidationError);
    const badReason = { subject: "u1", permission: "post:moderate", reason: 3 } as unknown as {
      subject: string;
      permission: "post:moderate";
    };
    await expect(perms.grant(badReason)).rejects.toThrow(ValidationError);
    expect(await perms.list()).toEqual([]);
  });

  test("error names are what the kit maps by", () => {
    expect(new NoSubjectError().name).toBe("NoSubjectError");
    expect(new UnknownPermissionError("x").name).toBe("UnknownPermissionError");
    expect(new UnknownRoleError("x").name).toBe("UnknownRoleError");
    expect(new ReadonlyError("grant").name).toBe("ReadonlyError");
    expect(new ValidationError([]).name).toBe("ValidationError");
    expect(new AsyncRuleError("a.b").name).toBe("AsyncRuleError");
  });

  test("revoke is idempotent and records history", async () => {
    const { perms, events } = createTestPermissions({ catalog, now: T0 });
    expect(await perms.revoke({ subject: "u1", permission: "post:moderate" })).toEqual({
      removed: false,
      grant: null,
    });
    const { grant } = await perms.grant({ subject: "u1", permission: "post:moderate" });
    expect(
      await perms.revoke({
        subject: "u1",
        permission: "post:moderate",
        actor: { id: "admin_1", name: "Ann" },
        reason: "left",
      }),
    ).toEqual({
      removed: true,
      grant,
    });
    expect(await perms.revoke({ subject: "u1", permission: "post:moderate" })).toEqual({
      removed: false,
      grant: null,
    });
    expect(await perms.list()).toEqual([]);
    const { entries } = await perms.history({ subject: "u1" });
    expect(entries.map((e) => [e.type, e.actor, e.reason])).toEqual([
      ["revoke", "admin_1", "left"],
      ["grant", null, undefined],
    ]);
    expect(events.map((e) => e.type)).toEqual(["grant.created", "grant.revoked"]);
    const revoked = events[1] as Extract<AfterEvent, { type: "grant.revoked" }>;
    expect(revoked.actor).toEqual({ id: "admin_1", name: "Ann" });
  });

  test("expired grants are excluded and may be replaced", async () => {
    const { perms, clock } = createTestPermissions({ catalog, now: T0 });
    const { grant } = await perms.grant({
      subject: "u1",
      permission: "post:moderate",
      expiresAt: Date.parse(T0) + HOUR,
    });
    expect(grant.expiresAt).toBe("2026-12-01T01:00:00.000Z");
    expect(await perms.can("u1", "post.publish", post("someone"))).toBe(true);
    clock.advance(HOUR);
    expect(await perms.can("u1", "post.publish", post("someone"))).toBe(false);
    expect(await perms.list({ subject: "u1" })).toEqual([]);
    expect(await perms.list({ subject: "u1", includeExpired: true })).toEqual([grant]);
    const renewed = await perms.grant({ subject: "u1", permission: "post:moderate" });
    expect(renewed.created).toBe(true);
    expect(renewed.grant.expiresAt).toBeUndefined();
    expect(await perms.can("u1", "post.publish", post("someone"))).toBe(true);
  });

  test("list by permission, by subject, by both and all", async () => {
    const { perms } = createTestPermissions({ catalog, now: T0 });
    await perms.grant({ subject: "b", permission: "post:moderate" });
    await perms.grant({ subject: "a", permission: "post:moderate" });
    await perms.grant({ subject: "a", permission: "billing:refund" });
    await perms.grant({ subject: "a/b", permission: "billing:refund" });
    const pairs = (gs: { subject: string; permission: string }[]) =>
      gs.map((g) => `${g.subject}:${g.permission}`);
    expect(pairs(await perms.list())).toEqual([
      "a:billing:refund",
      "a:post:moderate",
      "a/b:billing:refund",
      "b:post:moderate",
    ]);
    expect(pairs(await perms.list({ permission: "post:moderate" }))).toEqual([
      "a:post:moderate",
      "b:post:moderate",
    ]);
    expect(pairs(await perms.list({ subject: "a" }))).toEqual([
      "a:billing:refund",
      "a:post:moderate",
    ]);
    expect(pairs(await perms.list({ subject: "a", permission: "billing:refund" }))).toEqual([
      "a:billing:refund",
    ]);
    expect(pairs(await perms.list({ subject: "zzz", permission: "billing:refund" }))).toEqual([]);
  });

  test("before hooks veto; after hooks are isolated", async () => {
    const before = vi.fn((e: BeforeEvent) => {
      if (e.type === "grant.create" && e.grant.permission === "billing:refund") {
        throw new HookDeniedError("refunds are frozen");
      }
    });
    const onHookError = vi.fn();
    const { perms } = createTestPermissions({
      catalog,
      now: T0,
      hooks: [{ before }, { after: () => Promise.reject(new Error("boom")) }],
      onHookError,
    });
    await expect(perms.grant({ subject: "u1", permission: "billing:refund" })).rejects.toThrow(
      "refunds are frozen",
    );
    expect(await perms.list()).toEqual([]);
    expect((await perms.history()).entries).toEqual([]);
    await perms.grant({ subject: "u1", permission: "post:moderate", actor: "root" });
    expect(before).toHaveBeenCalledTimes(2);
    expect(before.mock.calls[1]![0]).toMatchObject({
      type: "grant.create",
      subject: "u1",
      actor: { id: "root" },
    });
    expect(onHookError).toHaveBeenCalledTimes(1);
  });

  test("readonly engines refuse every write", async () => {
    const perms = createPermissions({ catalog, storage: createMemoryStorage(), readonly: true });
    expect(perms.readonly).toBe(true);
    await expect(perms.grant({ subject: "u1", permission: "post:moderate" })).rejects.toThrow(
      ReadonlyError,
    );
    await expect(perms.revoke({ subject: "u1", permission: "post:moderate" })).rejects.toThrow(
      ReadonlyError,
    );
    await expect(perms.setRole({ subject: "u1", role: "admin" })).rejects.toThrow(ReadonlyError);
    await expect(perms.upsertSubject({ id: "u1", name: "Ann" })).rejects.toThrow(ReadonlyError);
    expect(await perms.can("u1", "post.read")).toBe(true);
  });

  test("concurrent grants of one pair converge on one grant (no compare-and-swap)", async () => {
    const perms = createPermissions({
      catalog,
      storage: createUnstorageStorage({ storage: createStorage() }),
    });
    const results = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        perms.grant({ subject: "u1", permission: "post:moderate", actor: `a${i}` }),
      ),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await perms.list()).toHaveLength(1);
    expect((await perms.history()).entries).toHaveLength(1);
  });

  test("the granting admin's subject record can be deleted without touching the grant", async () => {
    const storage = createMemoryStorage();
    const perms = createPermissions({ catalog, storage, cache: false });
    await perms.upsertSubject({ id: "admin_1", name: "Admin" });
    await perms.setRole({ subject: "admin_1", role: "admin" });
    const { grant } = await perms.grant({
      subject: "u1",
      permission: "post:moderate",
      actor: "admin_1",
    });
    await storage.removeItem(subjectKey("admin_1"));
    expect(await perms.list({ subject: "u1" })).toEqual([grant]);
    expect(grant.grantedBy).toBe("admin_1");
  });
});

describe("roles and subjects", () => {
  test("setRole stores, overrides the provider role, clears and records history", async () => {
    const { perms, events } = createTestPermissions({ catalog, now: T0 });
    expect((await perms.check({ id: "u1", role: "member" }, "post.delete")).allowed).toBe(false);
    const set = await perms.setRole({
      subject: "u1",
      role: "admin",
      actor: "root",
      reason: "promotion",
    });
    expect(set).toEqual({ changed: true, record: { id: "u1", role: "admin", updatedAt: T0 } });
    expect(await perms.setRole({ subject: "u1", role: "admin" })).toMatchObject({ changed: false });
    const decision = await perms.check({ id: "u1", role: "member" }, "post.delete");
    expect(decision).toMatchObject({ allowed: true, role: "admin", reason: "role-rule" });
    await perms.setRole({ subject: "u1", role: null });
    expect((await perms.check({ id: "u1", role: "member" }, "post.delete")).role).toBe("member");
    expect(await perms.setRole({ subject: "u2", role: null })).toEqual({
      record: null,
      changed: false,
    });
    const { entries } = await perms.history({ subject: "u1" });
    expect(entries.map((e) => [e.type, e.role, e.previousRole])).toEqual([
      ["role", null, "admin"],
      ["role", "admin", null],
    ]);
    expect(events.map((e) => e.type)).toEqual(["role.changed", "role.changed"]);
  });

  test("setRole validates the role (never the guest role, never a prototype key)", async () => {
    const { perms } = createTestPermissions({ catalog, now: T0 });
    // @ts-expect-error — not a role
    await expect(perms.setRole({ subject: "u1", role: "owner" })).rejects.toThrow(UnknownRoleError);
    // @ts-expect-error — not a role
    await expect(perms.setRole({ subject: "u1", role: "constructor" })).rejects.toThrow(
      UnknownRoleError,
    );
    await expect(perms.setRole({ subject: "u1", role: "guest" })).rejects.toThrow(/guest role/);
    await expect(perms.setRole({ subject: "", role: "admin" })).rejects.toThrow(NoSubjectError);
  });

  test("a stored or reported role 'constructor' never reaches the prototype", async () => {
    const storage = createMemoryStorage();
    const perms = createPermissions({ catalog, storage, cache: false });
    await storage.setItem(subjectKey("u1"), { id: "u1", role: "constructor", updatedAt: T0 });
    for (const subject of [
      { id: "u1", role: "constructor" },
      { id: "u2", role: "__proto__" },
      "u1",
    ]) {
      const decision = await perms.check(subject, "post.read");
      expect(decision).toMatchObject({ allowed: true, role: "member" });
      expect((await perms.check(subject, "post.delete")).allowed).toBe(false);
    }
    expect((await perms.getSubject("u1")).role).toBeNull();
  });

  test("subjects: upsert, get, list", async () => {
    const { perms, clock } = createTestPermissions({ catalog, now: T0 });
    expect(await perms.upsertSubject({ id: "u1", name: "Ann", email: "ann@example.com" })).toEqual({
      id: "u1",
      name: "Ann",
      email: "ann@example.com",
      updatedAt: T0,
    });
    await perms.setRole({ subject: "u1", role: "editor" });
    clock.advance(1000);
    const updated = await perms.upsertSubject({ id: "u1", email: null });
    expect(updated).toEqual({
      id: "u1",
      name: "Ann",
      role: "editor",
      updatedAt: "2026-12-01T00:00:01.000Z",
    });
    await perms.grant({
      subject: "u2",
      permission: "billing:refund",
      expiresAt: Date.parse(T0) + 2 * HOUR,
    });
    await perms.grant({
      subject: "u2",
      permission: "post:moderate",
      expiresAt: Date.parse(T0) + 2_000,
    });
    clock.advance(1000);
    expect(await perms.listSubjects()).toEqual([
      {
        id: "u1",
        role: "editor",
        effectiveRole: "editor",
        roleSource: "stored",
        name: "Ann",
        grantCount: 0,
      },
      { id: "u2", role: null, effectiveRole: "member", roleSource: "default", grantCount: 2 },
    ]);
    const u2 = await perms.getSubject("u2");
    expect(u2).toMatchObject({ id: "u2", record: null, role: null });
    expect(u2.grants.map((g) => g.permission)).toEqual(["billing:refund"]);
    expect((await perms.getSubject("u2", { includeExpired: true })).grants).toHaveLength(2);
    expect(await perms.getSubject("nobody")).toEqual({
      id: "nobody",
      record: null,
      role: null,
      effectiveRole: "member",
      roleSource: "default",
      grants: [],
    });
    await expect(perms.getSubject("")).rejects.toThrow(NoSubjectError);
    await expect(perms.upsertSubject({ id: "" })).rejects.toThrow(NoSubjectError);
  });
});

describe("checks", () => {
  test("reasons: role-rule, denied-by-rule, unknown-path, rule-threw", async () => {
    const { perms } = createTestPermissions({ catalog, now: T0 });
    const member = { id: "u1", role: "member" };
    expect(await perms.check(member, "post.publish", post("u1"))).toMatchObject({
      allowed: true,
      reason: "role-rule",
      path: "post.publish",
      subject: "u1",
      role: "member",
      explanation: { decidedBy: "predicate", permissions: [] },
    });
    expect(await perms.check(member, "post.publish", post("u2"))).toMatchObject({
      allowed: false,
      reason: "denied-by-rule",
    });
    expect(await perms.check(member, "post.delete")).toMatchObject({
      allowed: false,
      reason: "denied-by-rule",
      explanation: { decidedBy: "constant" },
    });
    // A predicate reading a field of missing data throws → denied.
    expect(await perms.check(member, "post.publish")).toMatchObject({
      allowed: false,
      reason: "rule-threw",
    });
    const ability = await perms.ability(member);
    expect(ability.check("post.archive")).toMatchObject({ allowed: false, reason: "unknown-path" });
    expect(ability.check("__proto__.constructor")).toMatchObject({
      allowed: false,
      reason: "unknown-path",
    });
  });

  test("grants feed the rules", async () => {
    const { perms } = createTestPermissions({ catalog, now: T0 });
    expect(await perms.can("u1", "billing.refund")).toBe(false);
    await perms.grant({ subject: "u1", permission: "billing:refund" });
    const decision = await perms.check("u1", "billing.refund");
    expect(decision).toMatchObject({
      allowed: true,
      reason: "role-rule",
      explanation: { permissions: ["billing:refund"] },
    });
    await perms.revoke({ subject: "u1", permission: "billing:refund" });
    expect(await perms.can("u1", "billing.refund")).toBe(false);
  });

  test("no session → guest; an empty id → NoSubjectError", async () => {
    const { perms } = createTestPermissions({ catalog, now: T0 });
    expect(await perms.check(null, "post.read")).toMatchObject({
      allowed: true,
      role: "guest",
      subject: null,
    });
    expect(await perms.can(undefined, "post.publish", post("x"))).toBe(false);
    const guest = await perms.ability(null);
    expect(guest.role).toBe("guest");
    expect(guest.user).toBeUndefined();
    expect(guest.permissions.size).toBe(0);
    await expect(perms.check("", "post.read")).rejects.toThrow(NoSubjectError);
    await expect(perms.check({ id: "", role: "admin" }, "post.read")).rejects.toThrow(
      NoSubjectError,
    );
    expect(await perms.snapshot(null)).toEqual({
      subject: { id: null, role: "guest" },
      permissions: [],
    });
  });

  test("the identity's role decides when nothing is stored; several → the most privileged", async () => {
    const { perms } = createTestPermissions({ catalog, now: T0 });
    expect((await perms.check({ id: "u1", role: ["member", "editor"] }, "post.read")).role).toBe(
      "editor",
    );
    expect((await perms.check({ id: "u1", role: "owner" }, "post.read")).role).toBe("member");
    expect((await perms.check("u1", "post.read")).role).toBe("member");
    const ability = await perms.ability({
      id: "u1",
      role: "editor",
      name: "Ann",
      attributes: { team: "a" },
    });
    expect(ability.user).toEqual({
      id: "u1",
      role: "editor",
      name: "Ann",
      attributes: { team: "a" },
    });
    expect(ability.can("post.publish", post("x"))).toBe(true);
    expect(ability.cannot("post.delete")).toBe(true);
  });

  test("an unmarked async rule: the async engine awaits it (only true allows), the sync ability throws", async () => {
    const asyncCatalog = definePermissions<{ doc: ["read", "edit", "delete"] }>()({
      roles: ["guest", "member"],
      guestRole: "guest",
      defaultRole: "member",
      assignable: [],
      rules: {
        guest: () => ({ doc: { read: false, edit: false, delete: false } }),
        // @ts-expect-error — rules must be synchronous (or wrapped in asyncRule)
        member: () => ({ doc: { read: true, edit: async () => true, delete: async () => false } }),
      },
    });
    const { perms } = createTestPermissions({ catalog: asyncCatalog, now: T0 });
    // The origin bug: a Promise is truthy. A Promise resolving to false must never allow.
    expect(await perms.can("u1", "doc.delete")).toBe(false);
    expect(await perms.check("u1", "doc.delete")).toMatchObject({
      allowed: false,
      reason: "denied-by-rule",
    });
    expect(await perms.can("u1", "doc.edit")).toBe(true);
    const ability = await perms.ability("u1");
    expect(() => ability.can("doc.edit")).toThrow(AsyncRuleError);
    expect(ability.can("doc.read")).toBe(true);
  });

  test("directGrants: a grant named like the path allows it", async () => {
    const { perms, clock } = createTestPermissions({ catalog: directCatalog, now: T0 });
    expect(await perms.check("u1", "report.export")).toMatchObject({
      allowed: false,
      reason: "denied-by-rule",
    });
    await perms.grant({
      subject: "u1",
      permission: "report.export",
      expiresAt: Date.parse(T0) + HOUR,
    });
    expect(await perms.check("u1", "report.export")).toMatchObject({
      allowed: true,
      reason: "grant",
      explanation: { type: "denied" },
    });
    expect(await perms.check(null, "report.export")).toMatchObject({ allowed: false });
    clock.advance(HOUR);
    expect(await perms.can("u1", "report.export")).toBe(false);
  });

  test("ctx reaches the rules", async () => {
    const ctxCatalog = definePermissions<{ doc: ["edit"] }, { frozen: boolean }>()({
      roles: ["guest", "member"],
      guestRole: "guest",
      defaultRole: "member",
      assignable: [],
      rules: {
        guest: () => ({ doc: { edit: false } }),
        member: ({ ctx }) => ({ doc: { edit: !ctx.frozen } }),
      },
    });
    const { perms } = createTestPermissions({ catalog: ctxCatalog, now: T0 });
    expect(await perms.can("u1", "doc.edit", undefined, { ctx: { frozen: false } })).toBe(true);
    expect(await perms.can("u1", "doc.edit", undefined, { ctx: { frozen: true } })).toBe(false);
  });

  test("asyncRule: the engine's async check evaluates it, the sync ability refuses it", async () => {
    const lookups: string[] = [];
    const asyncCatalog = definePermissions<{ doc: ["read", "edit"] }>()({
      roles: ["guest", "member"],
      guestRole: "guest",
      defaultRole: "member",
      assignable: [],
      rules: {
        guest: () => ({ doc: { read: false, edit: false } }),
        member: ({ user }) => ({
          doc: {
            read: true,
            edit: asyncRule(async () => {
              lookups.push(user!.id);
              return user!.id === "owner";
            }),
          },
        }),
      },
    });
    const { perms } = createTestPermissions({ catalog: asyncCatalog, now: T0 });
    expect(await perms.can("owner", "doc.edit")).toBe(true);
    const denied = await perms.check("other", "doc.edit");
    expect(denied).toMatchObject({ allowed: false, reason: "denied-by-rule" });
    expect(lookups).toEqual(["owner", "other"]);
    const ability = await perms.ability("owner");
    expect(() => ability.check("doc.edit")).toThrow(AsyncRuleError);
    expect(ability.check("doc.read").allowed).toBe(true);
    expect(lookups).toEqual(["owner", "other"]);
  });

  test("snapshot: effective role and active assignable permissions", async () => {
    const storage = createMemoryStorage();
    const { perms } = createTestPermissions({ catalog, storage, now: T0 });
    await perms.grant({ subject: "u1", permission: "post:moderate" });
    await perms.grant({ subject: "u1", permission: "billing:refund" });
    await storage.setItem(grantKey("u1", "retired:perm"), {
      subject: "u1",
      permission: "retired:perm",
      grantedBy: null,
      grantedAt: T0,
    });
    expect(await perms.snapshot({ id: "u1", role: "editor" })).toEqual({
      subject: { id: "u1", role: "editor", roleSource: "provider" },
      permissions: ["billing:refund", "post:moderate"],
    });
  });
});

describe("cache", () => {
  test("serves from cache until the TTL; this engine's writes invalidate", async () => {
    const clock = createTestClock(T0);
    const storage = createUnstorageStorage({ storage: createStorage() }); // not watchable
    const perms = createPermissions({ catalog, storage, now: clock.now, cache: { ttlMs: 1000 } });
    const other = createPermissions({ catalog, storage, now: clock.now, cache: false });
    expect(await perms.can("u1", "billing.refund")).toBe(false);
    await other.grant({ subject: "u1", permission: "billing:refund" });
    expect(await perms.can("u1", "billing.refund")).toBe(false); // cached
    clock.advance(1000);
    expect(await perms.can("u1", "billing.refund")).toBe(true); // TTL passed
    await perms.revoke({ subject: "u1", permission: "billing:refund" });
    expect(await perms.can("u1", "billing.refund")).toBe(false); // own write
    await other.grant({ subject: "u1", permission: "billing:refund" });
    perms.invalidate("u1");
    expect(await perms.can("u1", "billing.refund")).toBe(true);
    await other.revoke({ subject: "u1", permission: "billing:refund" });
    perms.invalidate();
    expect(await perms.can("u1", "billing.refund")).toBe(false);
    await perms.close();
  });

  test("watchable storage invalidates on another writer's change", async () => {
    const storage = createMemoryStorage();
    const perms = createPermissions({ catalog, storage, cache: { ttlMs: 60_000 } });
    const other = createPermissions({ catalog, storage, cache: false });
    expect(await perms.can("u1", "billing.refund")).toBe(false);
    await other.grant({ subject: "u1", permission: "billing:refund" });
    await vi.waitFor(async () => expect(await perms.can("u1", "billing.refund")).toBe(true));
    await other.setRole({ subject: "u1", role: "admin" });
    await vi.waitFor(async () =>
      expect((await perms.check("u1", "post.delete")).allowed).toBe(true),
    );
    await perms.close();
    await perms.close();
  });

  test("close() unsubscribes from the storage watch exactly once", async () => {
    const memory = createMemoryStorage();
    let unsubscribed = 0;
    // A strict unwatch, like the Redis driver's: a second call throws ("The client is closed").
    const storage = Object.assign(Object.create(memory) as typeof memory, {
      watch: async (...args: Parameters<typeof memory.watch>) => {
        const off = await memory.watch(...args);
        return () => {
          if (++unsubscribed > 1) throw new Error("The client is closed");
          off();
        };
      },
    });
    const perms = createPermissions({ catalog, storage, cache: { ttlMs: 60_000 } });
    expect(await perms.can("u1", "billing.refund")).toBe(false); // starts the watch
    await perms.close();
    await perms.close();
    expect(unsubscribed).toBe(1);
  });

  test("a write during a load does not leave a stale entry", async () => {
    const storage = createMemoryStorage();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = {
      ...storage,
      getKeys: async (prefix: string) => {
        const keys = await storage.getKeys(prefix);
        if (prefix.startsWith("perm/grants/u1/")) await gate;
        return keys;
      },
    };
    const perms = createPermissions({ catalog, storage: slow, cache: { ttlMs: 60_000 } });
    const pending = perms.can("u1", "billing.refund");
    const granting = perms.grant({ subject: "u1", permission: "billing:refund" });
    release();
    expect(await pending).toBe(false);
    await granting;
    expect(await perms.can("u1", "billing.refund")).toBe(true);
  });
});

describe("history", () => {
  test("newest first, filtered by subject, paginated", async () => {
    const { perms, clock } = createTestPermissions({ catalog, now: T0 });
    for (const subject of ["a", "b", "a", "b", "a"]) {
      await perms.grant({ subject, permission: "post:moderate" });
      await perms.revoke({ subject, permission: "post:moderate" });
      clock.advance(1000);
    }
    const all = await perms.history();
    expect(all.entries).toHaveLength(10);
    expect(all.nextCursor).toBeNull();
    const ats = all.entries.map((e) => e.at);
    expect([...ats].sort().reverse()).toEqual(ats);
    expect(all.entries[0]).toMatchObject({ type: "revoke", subject: "a" });
    expect((await perms.history({ subject: "b" })).entries).toHaveLength(4);
    const seen: string[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await perms.history({ limit: 3, ...(cursor ? { cursor } : {}) });
      seen.push(...page.entries.map((e) => e.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(all.entries.map((e) => e.id));
    await expect(perms.history({ limit: 0 })).rejects.toThrow(ValidationError);
  });
});
