import { treaty } from "@elysiajs/eden";
import { Elysia } from "elysia";
import { describe, expect, test } from "vitest";
import { permissionsElysia } from "../src/adapters/elysia.ts";
import type { CheckResult, Grant, PermissionsSnapshot } from "../src/schema.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog } from "./fixtures.ts";

// Mounting the typed plugin under /permissions gives Eden's treaty a typed surface.
const { perms } = createTestPermissions({ catalog, now: "2026-12-01T00:00:00Z" });
const app = new Elysia().use(
  permissionsElysia({ permissions: perms, title: "Eden Test", uiDir: "/no/such/ui" }),
);
const client = treaty<typeof app>(app);
const api = client.permissions!;
const as = <T>(v: unknown): T => v as unknown as T;

describe("eden typed client (elysia 1.x)", () => {
  test("reads bootstrap config and the catalog", async () => {
    const { data, error } = await api.config.get();
    expect(error).toBeNull();
    expect(as<{ title: string; basePath: string }>(data)).toMatchObject({
      title: "Eden Test",
      basePath: "/permissions",
    });
    const catalogView = await api.api.catalog.get();
    expect(as<{ paths: string[] }>(catalogView.data).paths).toContain("post.publish");
  });

  test("grants, lists, checks and revokes through typed paths", async () => {
    const granted = await api.api.grants.post({ subject: "u1", permission: "billing:refund" });
    expect(granted.response.status).toBe(201);
    const list = await api.api.grants.get({ query: { permission: "billing:refund" } });
    expect(as<{ grants: Grant[] }>(list.data).grants.map((g) => g.subject)).toEqual(["u1"]);
    const check = await api.api.check.post({ subject: "u1", path: "billing.refund" });
    expect(as<CheckResult>(check.data).allowed).toBe(true);
    const me = await api.api.me.check.post({ path: "post.read" });
    expect(as<CheckResult>(me.data).allowed).toBe(true);
    const snapshot = await api.api.me.get();
    expect(as<PermissionsSnapshot>(snapshot.data).subject.role).toBe("member");
    const history = await api.api.history.get({ query: { subject: "u1" } });
    expect(history.response.status).toBe(200);
    const revoked = await api.api
      .grants({ subject: "u1" })({ permission: "billing:refund" })
      .delete({});
    expect(as<{ removed: boolean }>(revoked.data).removed).toBe(true);
    const subject = await api.api.subjects({ id: "u1" }).get({ query: {} });
    expect(subject.response.status).toBe(200);
  });
});
