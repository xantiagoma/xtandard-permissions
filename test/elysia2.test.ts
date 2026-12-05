// Runs in the `elysia2` vitest project: `elysia` → the elysia-v2 devDep alias
// (see vite.config.ts + tsconfig.elysia2.json). Elysia 2's Eden is `@elysia/eden`.
import { treaty } from "@elysia/eden";
import { Elysia, t } from "elysia";
import { describe, expect, test } from "vitest";
import {
  permissionsElysia,
  permissionsPanel,
  requirePermission,
  type ElysiaGuardContext,
} from "../src/adapters/elysia2.ts";
import type { CheckResult, Grant } from "../src/schema.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog } from "./fixtures.ts";

const { perms } = createTestPermissions({ catalog, now: "2026-12-01T00:00:00Z" });
const app = new Elysia().use(
  permissionsElysia({
    permissions: perms,
    prefix: "/perms",
    title: "Eden v2",
    uiDir: "/no/such/ui",
  }),
);
const client = treaty<typeof app>(app);
const api = client.perms!;
// Handlers delegate to a web Response, so Eden infers `data: Response`; cast via unknown.
const as = <T>(v: unknown): T => v as unknown as T;

describe("elysia 2 adapter", () => {
  test("runs against Elysia 2 (rejects the 1.x handler-then-hook order)", () => {
    const legacy = () => new Elysia().post("/x", () => "x", { body: t.Object({ k: t.String() }) });
    expect(legacy).toThrow(/1\.x order/);
  });

  test("typed routes through Eden: config, grant, list, revoke, subject, check, me", async () => {
    const config = await api.config.get();
    expect(as<{ title: string; basePath: string }>(config.data)).toMatchObject({
      title: "Eden v2",
      basePath: "/perms",
    });
    const granted = await api.api.grants.post({ subject: "u1", permission: "post:moderate" });
    expect(granted.response.status).toBe(201);
    const list = await api.api.grants.get({ query: { subject: "u1" } });
    expect(as<{ grants: Grant[] }>(list.data).grants).toHaveLength(1);
    const put = await api.api.subjects({ id: "u1" }).put({ role: "editor" });
    expect(put.response.status).toBe(200);
    const check = await api.api.check.post({
      subject: "u1",
      path: "post.publish",
      data: { id: "p", authorId: "x" },
    });
    expect(as<CheckResult>(check.data)).toMatchObject({ allowed: true, role: "editor" });
    const me = await api.api.me.get();
    expect(as<{ subject: { id: string } }>(me.data).subject.id).toBe("anonymous");
    const revoked = await api.api
      .grants({ subject: "u1" })({ permission: "post:moderate" })
      .delete({
        reason: "done",
      });
    expect(as<{ removed: boolean }>(revoked.data).removed).toBe(true);
  });

  test("mount + beforeHandle guard", async () => {
    const mounted = new Elysia().mount(
      "/m",
      permissionsPanel({ permissions: perms, basePath: "/m", uiDir: "/no/such/ui" }),
    );
    expect((await mounted.handle(new Request("http://localhost/m/api/catalog"))).status).toBe(200);
    const guarded = new Elysia().get(
      "/refund",
      {
        beforeHandle: requirePermission(perms, "billing.refund", {
          subject: ({ request }) => request.headers.get("x-user"),
        }),
      },
      (ctx) => ({ reason: (ctx as unknown as ElysiaGuardContext).permission!.reason }),
    );
    const denied = await guarded.handle(
      new Request("http://localhost/refund", { headers: { "x-user": "u7" } }),
    );
    expect(denied.status).toBe(403);
    await perms.grant({ subject: "u7", permission: "billing:refund" });
    const ok = await guarded.handle(
      new Request("http://localhost/refund", { headers: { "x-user": "u7" } }),
    );
    expect(await ok.json()).toEqual({ reason: "role-rule" });
  });
});
