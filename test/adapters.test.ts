import { describe, expect, test } from "vitest";
import { Elysia } from "elysia";
import { Hono } from "hono";
import * as bun from "../src/adapters/bun.ts";
import * as elysia from "../src/adapters/elysia.ts";
import { denialOf, evaluateGuard, guardEngine, guardFetch } from "../src/adapters/guard.ts";
import * as hono from "../src/adapters/hono.ts";
import * as next from "../src/adapters/next.ts";
import { NoSubjectError } from "../src/errors.ts";
import type { CheckResult } from "../src/schema.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog } from "./fixtures.ts";
import { as, body, headerProvider, req } from "./server-helpers.ts";

const setup = () => createTestPermissions({ catalog, now: "2026-12-01T00:00:00Z" });
const userOf = (r: Request) => r.headers.get("x-user");
const at = (path: string, user?: string, init: RequestInit = {}) =>
  new Request(`http://localhost${path}`, {
    ...init,
    headers: { ...(user ? { "x-user": user } : {}), ...(init.headers as Record<string, string>) },
  });

describe("guard core", () => {
  test("allowed / 403 / 401 (guest denied) / guest allowed", async () => {
    const { perms } = setup();
    const opts = { subject: (c: { user?: string }) => c.user ?? null };
    const engine = guardEngine(perms);
    expect(await evaluateGuard(engine, "post.delete", opts, { user: "u1" })).toMatchObject({
      allowed: false,
      status: 403,
      body: { code: "FORBIDDEN", reason: "denied-by-rule" },
    });
    expect(await evaluateGuard(engine, "post.delete", opts, {})).toMatchObject({
      allowed: false,
      status: 401,
      body: { code: "NO_SUBJECT" },
    });
    expect(await evaluateGuard(engine, "post.read", opts, {})).toMatchObject({
      allowed: true,
      result: { role: "guest" },
    });
    await perms.setRole({ subject: "u1", role: "admin" });
    expect(await evaluateGuard(engine, "post.delete", opts, { user: "u1" })).toMatchObject({
      allowed: true,
      result: { role: "admin", reason: "role-rule" },
    });
  });

  test("data and ctx resolvers; provider; empty ids and missing resolvers throw", async () => {
    const { perms } = setup();
    const engine = guardEngine(perms);
    const mine = await evaluateGuard(
      engine,
      "post.publish",
      { subject: () => "u1", data: () => ({ id: "p", authorId: "u1" }), ctx: () => undefined },
      {},
    );
    expect(mine.allowed).toBe(true);
    const viaProvider = await evaluateGuard(
      engine,
      "post.delete",
      { provider: headerProvider() },
      at("/", "boss:admin"),
      (r) => r,
    );
    expect(viaProvider.allowed).toBe(true);
    await expect(
      evaluateGuard(engine, "post.read", { subject: () => "" }, {}),
    ).rejects.toBeInstanceOf(NoSubjectError);
    await expect(evaluateGuard(engine, "post.read", {}, {})).rejects.toThrow(/subject/);
  });

  test("denial payload: the decision with a string error", () => {
    const result = {
      allowed: false,
      path: "post.publish",
      subject: "u1",
      role: "member",
      reason: "rule-threw",
      explanation: {
        type: "denied",
        path: "post.publish",
        role: "member",
        permissions: [],
        decidedBy: "threw",
        error: new Error("no data"),
      },
    } as unknown as CheckResult;
    expect(denialOf(result)).toMatchObject({
      status: 403,
      body: {
        error: "Forbidden: post.publish (rule-threw)",
        code: "FORBIDDEN",
        explanation: { error: "no data" },
      },
    });
  });

  test("guardFetch forwards extra arguments; onDenied replaces the response", async () => {
    const { perms } = setup();
    const handler = guardFetch(
      guardEngine(perms),
      "post.read",
      { subject: userOf },
      (_r, decision, extra: string) => Response.json({ extra, role: decision.role }),
    );
    expect(await body(await handler(at("/", "u1"), "ctx"))).toEqual({
      extra: "ctx",
      role: "member",
    });
    const custom = guardFetch(
      guardEngine(perms),
      "post.delete",
      { subject: userOf, onDenied: (d) => new Response(`nope ${d.status}`, { status: 302 }) },
      () => new Response("ok"),
    );
    const res = await custom(at("/", "u1"));
    expect(res.status).toBe(302);
    expect(await res.text()).toBe("nope 403");
  });
});

describe("bun adapter", () => {
  test("permissionsPanel is the fetch handler; requirePermission wraps routes", async () => {
    const { perms } = setup();
    const panel = bun.permissionsPanel({ permissions: perms, uiDir: "/no/such/ui" });
    expect(panel.engine).toBe(perms);
    expect((await panel.fetch(req("GET", "/api/catalog"))).status).toBe(200);
    const guarded = bun.requirePermission(perms, "post.delete", { provider: headerProvider() })(
      async (_r, decision) => Response.json({ role: decision.role }),
    );
    expect((await guarded(at("/", "u1"))).status).toBe(403);
    expect((await guarded(at("/"))).status).toBe(401);
    expect(await body(await guarded(at("/", "boss:admin")))).toEqual({ role: "admin" });
  });
});

describe("hono adapter", () => {
  test("panel sub-app under a base path + guard middleware", async () => {
    const { perms } = setup();
    const app = new Hono();
    const panel = hono.permissionsPanel({
      permissions: perms,
      basePath: "/perms",
      uiDir: "/no/such/ui",
    });
    app.route("/perms", panel);
    app.post(
      "/posts/:id/publish",
      hono.requirePermission(perms, "post.publish", {
        subject: (c) => c.req.header("x-user") ?? null,
        data: (c) => ({ id: c.req.param("id"), authorId: c.req.header("x-author") ?? "" }),
      }),
      (c) => c.json({ reason: c.var.permission.reason }),
    );
    app.delete(
      "/posts/:id",
      hono.requirePermission(perms, "post.delete", { provider: headerProvider() }),
      (c) => c.json({ ok: true, role: c.var.permission.role }),
    );
    expect(panel.engine).toBe(perms);
    expect((await app.request("/perms/api/catalog")).status).toBe(200);
    expect((await app.request("/perms/config")).status).toBe(200);
    const own = await app.request("/posts/p1/publish", {
      method: "POST",
      headers: { "x-user": "u1", "x-author": "u1" },
    });
    expect(await own.json()).toEqual({ reason: "role-rule" });
    const other = await app.request("/posts/p1/publish", {
      method: "POST",
      headers: { "x-user": "u1", "x-author": "u2" },
    });
    expect(other.status).toBe(403);
    expect(await other.json()).toMatchObject({ code: "FORBIDDEN", path: "post.publish" });
    expect((await app.request("/posts/p1", { method: "DELETE", headers: as("u1") })).status).toBe(
      403,
    );
    expect(
      await (await app.request("/posts/p1", { method: "DELETE", headers: as("x:admin") })).json(),
    ).toEqual({
      ok: true,
      role: "admin",
    });
  });
});

describe("next adapter", () => {
  test("toNextHandler + withPermission + permissionsFromHeaders", async () => {
    const { perms } = setup();
    await perms.grant({ subject: "u1", permission: "billing:refund" });
    const panel = next.permissionsPanel({
      permissions: perms,
      basePath: "/perms",
      uiDir: "/no/such/ui",
    });
    const { GET } = next.toNextHandler(panel);
    expect((await GET(req("GET", "/perms/api/grants"), {})).status).toBe(200);

    const POST = next.withPermission(
      async (_r, { permission, params }) =>
        Response.json({ reason: permission.reason, id: (await params).id }),
      { engine: perms, path: "billing.refund", provider: headerProvider() },
    );
    const ctx = { params: Promise.resolve({ id: "r1" }) };
    expect(await body(await POST(at("/", "u1"), ctx))).toEqual({ reason: "role-rule", id: "r1" });
    expect((await POST(at("/", "u2"), ctx)).status).toBe(403);
    expect((await POST(at("/"), ctx)).status).toBe(401);

    const server = next.permissionsFromHeaders(perms, headerProvider(), new Headers(as("u1")));
    expect(await server.snapshot()).toEqual({
      subject: { id: "u1", role: "member", roleSource: "default" },
      permissions: ["billing:refund"],
    });
    expect(await server.can("billing.refund")).toBe(true);
    expect((await server.check("post.delete")).allowed).toBe(false);
    expect(await server.subject()).toEqual({ id: "u1", role: null, name: "User u1" });
    const guest = next.permissionsFromHeaders(perms, headerProvider(), new Headers());
    expect(await guest.snapshot()).toEqual({
      subject: { id: null, role: "guest" },
      permissions: [],
    });
  });
});

describe("elysia 1.x adapter", () => {
  test("mount + typed plugin + beforeHandle guard", async () => {
    const { perms } = setup();
    const mounted = new Elysia().mount(
      "/perms",
      elysia.permissionsPanel({ permissions: perms, basePath: "/perms", uiDir: "/no/such/ui" }),
    );
    expect((await mounted.handle(req("GET", "/perms/api/catalog"))).status).toBe(200);

    const app = new Elysia()
      .use(elysia.permissionsElysia({ permissions: perms, uiDir: "/no/such/ui" }))
      .delete(
        "/posts/:id",
        (ctx) => ({ role: (ctx as unknown as elysia.ElysiaGuardContext).permission!.role }),
        {
          beforeHandle: elysia.requirePermission(perms, "post.delete", {
            provider: headerProvider(),
          }),
        },
      );
    const granted = await app.handle(
      req("POST", "/permissions/api/grants", { subject: "u1", permission: "post:moderate" }),
    );
    expect(granted.status).toBe(201);
    expect((await app.handle(req("GET", "/permissions/api/grants?subject=u1"))).status).toBe(200);
    expect((await app.handle(req("DELETE", "/posts/p1", undefined, as("u1")))).status).toBe(403);
    const ok = await app.handle(req("DELETE", "/posts/p1", undefined, as("x:admin")));
    expect(await ok.json()).toEqual({ role: "admin" });
  });
});
