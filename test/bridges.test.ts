import { describe, expect, test, vi } from "vitest";
import {
  auditHooks,
  PERMISSIONS_AUDIT_ACTIONS,
  PERMISSIONS_SYSTEM_ACTOR,
  permissionsAuditActions,
  type AuditRecordInputLike,
} from "../src/bridges/audit.ts";
import {
  PERMISSIONS_EVENT_TYPES,
  webhooksHooks,
  type WebhooksPublishInputLike,
} from "../src/bridges/webhooks.ts";
import type { AnyPermissions } from "../src/engine.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog, rebacCatalog } from "./fixtures.ts";

const START = "2026-12-01T10:00:00.000Z";
const actor = { id: "admin_1", name: "Ada", email: "ada@acme.test", type: "user" };

/** Grant, re-grant (no-op), revoke, set a role, change it, clear it. */
async function script(perms: AnyPermissions) {
  await perms.grant({
    subject: "u1",
    permission: "post:moderate",
    actor,
    reason: "on call",
    expiresAt: "2026-12-02T00:00:00.000Z",
  });
  await perms.grant({ subject: "u1", permission: "post:moderate", actor }); // no-op
  await perms.revoke({
    subject: "u1",
    permission: "post:moderate",
    actor: "admin_2",
    reason: "done",
  });
  await perms.revoke({ subject: "u1", permission: "post:moderate" }); // no-op
  await perms.setRole({ subject: "u1", role: "editor", actor });
  await perms.setRole({ subject: "u1", role: "admin", actor, reason: "promoted" });
  await perms.setRole({ subject: "u1", role: null });
}

describe("auditHooks", () => {
  test("records grants, revokes and role changes with targets, actor and metadata", async () => {
    const recorded: AuditRecordInputLike[] = [];
    const audit = { record: async (input: AuditRecordInputLike) => void recorded.push(input) };
    const { perms } = createTestPermissions({
      catalog,
      now: START,
      hooks: auditHooks(audit, { tenant: "acme" }),
    });
    await script(perms);

    expect(recorded.map((r) => r.action)).toEqual([
      "permissions.granted",
      "permissions.revoked",
      "permissions.role_changed",
      "permissions.role_changed",
      "permissions.role_changed",
    ]);
    expect(recorded[0]).toEqual({
      tenant: "acme",
      action: "permissions.granted",
      occurredAt: START,
      actor,
      targets: [
        { type: "subject", id: "u1" },
        { type: "permission", id: "post:moderate" },
      ],
      metadata: {
        permission: "post:moderate",
        grantedBy: "admin_1",
        grantedAt: START,
        expiresAt: "2026-12-02T00:00:00.000Z",
        reason: "on call",
      },
      description: "Granted post:moderate",
    });
    // The revoke carries the revoker (a bare id) and its own reason.
    expect(recorded[1]!.actor).toEqual({ id: "admin_2" });
    expect(recorded[1]!.metadata).toMatchObject({ grantedBy: "admin_1", reason: "done" });
    expect(recorded[1]!.description).toBe("Revoked post:moderate");
    expect(recorded.slice(2).map((r) => [r.description, r.targets, r.metadata])).toEqual([
      [
        "Role set to editor",
        [
          { type: "subject", id: "u1" },
          { type: "role", id: "editor" },
        ],
        { role: "editor", previous: null },
      ],
      [
        "Role editor → admin",
        [
          { type: "subject", id: "u1" },
          { type: "role", id: "admin" },
        ],
        { role: "admin", previous: "editor", reason: "promoted" },
      ],
      [
        "Cleared the stored role (was admin)",
        [{ type: "subject", id: "u1" }],
        { role: null, previous: "admin" },
      ],
    ]);
    // A system write (no actor) records the system actor (audit requires one).
    expect(recorded[4]!.actor).toEqual(PERMISSIONS_SYSTEM_ACTOR);
  });

  test("filters events, renames the prefix, resolves the tenant per event", async () => {
    const recorded: AuditRecordInputLike[] = [];
    const { perms } = createTestPermissions({
      catalog,
      now: START,
      hooks: auditHooks(
        { record: (input: AuditRecordInputLike) => void recorded.push(input) },
        {
          events: ["role.changed"],
          actionPrefix: "acl.",
          tenant: (event) => (event.subject === "u1" ? "t1" : undefined),
        },
      ),
    });
    await perms.grant({ subject: "u1", permission: "post:moderate" });
    await perms.setRole({ subject: "u1", role: "editor" });
    await perms.setRole({ subject: "u2", role: "editor" });
    expect(recorded.map((r) => [r.action, r.tenant])).toEqual([
      ["acl.role_changed", "t1"],
      ["acl.role_changed", undefined],
    ]);
  });

  test("a failing audit log is reported, never undoes the write", async () => {
    const onHookError = vi.fn();
    const { perms } = createTestPermissions({
      catalog,
      now: START,
      onHookError,
      hooks: auditHooks({
        record: async () => {
          throw new Error("audit down");
        },
      }),
    });
    const { created } = await perms.grant({ subject: "u1", permission: "post:moderate" });
    expect(created).toBe(true);
    expect((await perms.list({ subject: "u1" })).map((g) => g.permission)).toEqual([
      "post:moderate",
    ]);
    expect(onHookError).toHaveBeenCalledTimes(1);
  });
});

describe("webhooksHooks", () => {
  test("publishes the three event types to the application with stable idempotency keys", async () => {
    const published: [string, WebhooksPublishInputLike][] = [];
    const webhooks = {
      publish: async (application: string, input: WebhooksPublishInputLike) =>
        void published.push([application, input]),
    };
    const { perms } = createTestPermissions({
      catalog,
      now: START,
      hooks: webhooksHooks(webhooks, { application: "my-app" }),
    });
    await script(perms);

    expect(published.map(([app, i]) => [app, i.eventType])).toEqual([
      ["my-app", "permissions.granted"],
      ["my-app", "permissions.revoked"],
      ["my-app", "permissions.role_changed"],
      ["my-app", "permissions.role_changed"],
      ["my-app", "permissions.role_changed"],
    ]);
    const [, granted] = published[0]!;
    expect(granted).toEqual({
      eventType: "permissions.granted",
      timestamp: START,
      idempotencyKey: `permissions.granted.u1.post_moderate.${START.replace(/:/g, "_")}`,
      payload: {
        subject: "u1",
        permission: "post:moderate",
        actor: "admin_1",
        grant: {
          subject: "u1",
          permission: "post:moderate",
          grantedBy: "admin_1",
          grantedAt: START,
          reason: "on call",
          expiresAt: "2026-12-02T00:00:00.000Z",
        },
      },
    });
    expect(published[1]![1].payload).toMatchObject({ actor: "admin_2", reason: "done" });
    expect(published.slice(2).map(([, i]) => i.payload)).toEqual([
      { subject: "u1", role: "editor", previous: null, actor: "admin_1" },
      { subject: "u1", role: "admin", previous: "editor", actor: "admin_1", reason: "promoted" },
      { subject: "u1", role: null, previous: "admin", actor: null },
    ]);
    for (const [, input] of published) {
      expect(input.idempotencyKey).toMatch(/^[a-zA-Z0-9._-]{1,256}$/);
    }
    // Every published type is in the catalog the host registers.
    const registered = new Set(PERMISSIONS_EVENT_TYPES.map((t) => t.name));
    for (const [, input] of published) expect(registered.has(input.eventType)).toBe(true);
  });

  test("routes per event and filters event types", async () => {
    const published: [string, string][] = [];
    const { perms } = createTestPermissions({
      catalog,
      now: START,
      hooks: webhooksHooks(
        {
          publish: async (application: string, input: WebhooksPublishInputLike) =>
            void published.push([application, input.eventType]),
        },
        {
          application: (event) => `tenant-${event.subject}`,
          events: ["grant.created"],
          eventPrefix: "acl.",
        },
      ),
    });
    await perms.grant({ subject: "u1", permission: "post:moderate" });
    await perms.revoke({ subject: "u1", permission: "post:moderate" });
    await perms.grant({ subject: "u2", permission: "billing:refund" });
    expect(published).toEqual([
      ["tenant-u1", "acl.granted"],
      ["tenant-u2", "acl.granted"],
    ]);
  });

  test("PERMISSIONS_EVENT_TYPES names the ADR 0011 events", () => {
    expect(PERMISSIONS_EVENT_TYPES).toEqual([
      {
        name: "permissions.granted",
        description: "A permission was granted to a subject.",
        groupName: "Permissions",
      },
      {
        name: "permissions.revoked",
        description: "A permission was revoked from a subject.",
        groupName: "Permissions",
      },
      {
        name: "permissions.role_changed",
        description: "A subject's stored role was set, changed or cleared.",
        groupName: "Permissions",
      },
      {
        name: "permissions.relationship_written",
        description: "A relationship (ReBAC tuple) was written.",
        groupName: "Permissions",
      },
      {
        name: "permissions.relationship_deleted",
        description: "A relationship (ReBAC tuple) was deleted.",
        groupName: "Permissions",
      },
    ]);
  });
});

describe("relationship events", () => {
  const tuple = { object: "doc:1", relation: "viewer", subject: "user:ana" };
  async function relate(perms: AnyPermissions) {
    await perms.writeRelationship({ ...tuple, actor, reason: "shared" });
    await perms.writeRelationship({ ...tuple, actor }); // no-op
    await perms.deleteRelationship({ ...tuple, actor: "admin_2", reason: "unshared" });
    await perms.deleteRelationship(tuple); // no-op
  }

  test("audit records relationship_written / _deleted with the object as a target", async () => {
    const recorded: AuditRecordInputLike[] = [];
    const audit = { record: async (input: AuditRecordInputLike) => void recorded.push(input) };
    const { perms } = createTestPermissions({
      catalog: rebacCatalog,
      now: START,
      hooks: auditHooks(audit),
    });
    await relate(perms);
    expect(recorded.map((r) => r.action)).toEqual([
      "permissions.relationship_written",
      "permissions.relationship_deleted",
    ]);
    expect(recorded[0]!.targets).toEqual([
      { type: "subject", id: "user:ana" },
      { type: "object", id: "doc:1" },
    ]);
    expect(recorded[0]!.metadata).toMatchObject({ relation: "viewer", reason: "shared" });
    expect(recorded[1]!.metadata).toMatchObject({ reason: "unshared" });
  });

  test("webhooks publish relationship_written / _deleted with a safe idempotency key", async () => {
    const published: WebhooksPublishInputLike[] = [];
    const webhooks = {
      publish: async (_app: string, input: WebhooksPublishInputLike) => void published.push(input),
    };
    const { perms } = createTestPermissions({
      catalog: rebacCatalog,
      now: START,
      hooks: webhooksHooks(webhooks, { application: "my-app" }),
    });
    await relate(perms);
    expect(published.map((p) => p.eventType)).toEqual([
      "permissions.relationship_written",
      "permissions.relationship_deleted",
    ]);
    expect(published[0]!.payload).toMatchObject({
      subject: "user:ana",
      relationship: tuple,
      actor: "admin_1",
    });
    expect(published[1]!.idempotencyKey).toMatch(/^[a-zA-Z0-9._-]+$/);
  });
});

describe("PERMISSIONS_AUDIT_ACTIONS", () => {
  const tuple = { object: "doc:1", relation: "viewer", subject: "user:ana" };

  /** Every hook event type, recorded by one bridge (grants and roles, then relationships). */
  async function recordAll(prefix?: string) {
    const recorded: AuditRecordInputLike[] = [];
    const audit = { record: async (input: AuditRecordInputLike) => void recorded.push(input) };
    const hooks = auditHooks(audit, prefix ? { actionPrefix: prefix } : {});
    await script(createTestPermissions({ catalog, now: START, hooks }).perms);
    const { perms } = createTestPermissions({ catalog: rebacCatalog, now: START, hooks });
    await perms.writeRelationship({ ...tuple, actor });
    await perms.deleteRelationship({ ...tuple, actor });
    return recorded;
  }

  test("lists exactly the actions the bridge records, with the targets it sends", async () => {
    const recorded = await recordAll();
    expect(new Set(recorded.map((r) => r.action))).toEqual(
      new Set(Object.keys(PERMISSIONS_AUDIT_ACTIONS)),
    );
    for (const r of recorded) {
      const spec = PERMISSIONS_AUDIT_ACTIONS[r.action as keyof typeof PERMISSIONS_AUDIT_ACTIONS];
      expect(spec.group).toBe("Permissions");
      expect(spec.description).not.toBe("");
      for (const target of r.targets ?? []) expect(spec.targets).toContain(target.type);
    }
  });

  test("permissionsAuditActions(prefix) matches a renamed bridge", async () => {
    const recorded = await recordAll("acl.");
    const actions = permissionsAuditActions("acl.");
    expect(new Set(recorded.map((r) => r.action))).toEqual(new Set(Object.keys(actions)));
    expect(actions["acl.granted"]).toEqual(PERMISSIONS_AUDIT_ACTIONS["permissions.granted"]);
  });

  test("systemActor fills changes made without one; false leaves it to the audit context", async () => {
    async function run(options: Parameters<typeof auditHooks>[1]) {
      const recorded: AuditRecordInputLike[] = [];
      const { perms } = createTestPermissions({
        catalog,
        now: START,
        hooks: auditHooks(
          { record: (input: AuditRecordInputLike) => void recorded.push(input) },
          options,
        ),
      });
      await perms.grant({ subject: "u1", permission: "post:moderate" });
      await perms.setRole({ subject: "u1", role: "editor", actor: "admin_1" });
      return recorded.map((r) => r.actor);
    }
    const jobs = { id: "jobs", type: "system" };
    expect(await run({})).toEqual([PERMISSIONS_SYSTEM_ACTOR, { id: "admin_1" }]);
    expect(await run({ systemActor: jobs })).toEqual([jobs, { id: "admin_1" }]);
    expect(await run({ systemActor: false })).toEqual([undefined, { id: "admin_1" }]);
    // `actor` (0.3.0) is a deprecated alias; `systemActor` wins.
    expect(await run({ actor: jobs })).toEqual([jobs, { id: "admin_1" }]);
    expect(await run({ actor: jobs, systemActor: false })).toEqual([undefined, { id: "admin_1" }]);
    expect(PERMISSIONS_SYSTEM_ACTOR.id).toBe("system:permissions");
  });
});
