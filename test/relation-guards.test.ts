import type { AddressInfo } from "node:net";
import { Elysia } from "elysia";
import express from "express";
import { Hono } from "hono";
import { describe, expect, test } from "vitest";
import * as bun from "../src/adapters/bun.ts";
import * as elysia from "../src/adapters/elysia.ts";
import * as ex from "../src/adapters/express.ts";
import { evaluateRelationGuard, relationGuardEngine } from "../src/adapters/guard.ts";
import * as hono from "../src/adapters/hono.ts";
import * as next from "../src/adapters/next.ts";
import { createTestPermissions } from "../src/testing.ts";
import { rebacCatalog } from "./fixtures.ts";
import { DRIVE_TUPLES } from "./relationship-contract.ts";
import { headerProvider } from "./server-helpers.ts";

const setup = async () => {
  const t = createTestPermissions({ catalog: rebacCatalog, now: "2026-12-01T00:00:00Z" });
  for (const tuple of DRIVE_TUPLES) await t.perms.writeRelationship(tuple);
  return t.perms;
};
const at = (path: string, user?: string, method = "GET") =>
  new Request(`http://localhost${path}`, { method, headers: user ? { "x-user": user } : {} });
const docOf = (r: Request) => `doc:${new URL(r.url).pathname.split("/").pop()}`;
const provider = headerProvider();

describe("relationship guard core", () => {
  test("allowed with the path / 403 / 401 without a session / subjectRef", async () => {
    const engine = relationGuardEngine(await setup());
    const opts = { subject: (c: { user?: string }) => c.user ?? null };
    const allowed = await evaluateRelationGuard(engine, "viewer", "doc:1", opts, { user: "bob" });
    expect(allowed).toMatchObject({
      allowed: true,
      result: { subject: "user:bob", object: "doc:1" },
    });
    expect(allowed.allowed && allowed.result.path.at(-1)).toBe("user:bob");
    expect(
      await evaluateRelationGuard(engine, "reader", "doc:1", opts, { user: "bob" }),
    ).toMatchObject({
      allowed: false,
      status: 403,
      body: { code: "FORBIDDEN", relation: "reader" },
    });
    expect(await evaluateRelationGuard(engine, "viewer", "doc:1", opts, {})).toMatchObject({
      allowed: false,
      status: 401,
      body: { code: "NO_SUBJECT" },
    });
    const mapped = { ...opts, subjectRef: (id: string) => `user:${id.toLowerCase()}` };
    expect(
      (await evaluateRelationGuard(engine, "viewer", () => "doc:1", mapped, { user: "BOB" }))
        .allowed,
    ).toBe(true);
    await expect(evaluateRelationGuard(engine, "viewer", "doc:1", {}, {})).rejects.toThrow(
      TypeError,
    );
  });
});

describe("framework guards", () => {
  test("bun, hono, next, elysia", async () => {
    const perms = await setup();
    const handler = bun.requireRelation(perms, "reader", docOf, { provider })((_r, d) =>
      Response.json(d.path.length),
    );
    expect((await handler(at("/docs/1", "ana"))).status).toBe(200);
    expect((await handler(at("/docs/1", "bob"))).status).toBe(403);
    expect((await handler(at("/docs/1"))).status).toBe(401);

    const app = new Hono<{ Variables: hono.RelationVariables }>();
    app.get(
      "/docs/:id",
      hono.requireRelation(perms, "viewer", (c) => `doc:${c.req.param("id")}`, { provider }),
      (c) => c.json({ subject: c.get("relation").subject }),
    );
    expect(await (await app.request(at("/docs/4", "bob"))).json()).toEqual({ subject: "user:bob" });
    expect((await app.request(at("/docs/4", "zed"))).status).toBe(403);

    const route = next.withRelation((_r, ctx) => Response.json(ctx.relation.allowed), {
      engine: perms,
      relation: "approver",
      object: "doc:4",
      provider,
    });
    const params = { params: Promise.resolve({}) };
    expect(await (await route(at("/x", "ana"), params)).json()).toBe(true);
    expect((await route(at("/x", "dan"), params)).status).toBe(403);

    const ely = new Elysia().get(
      "/docs/:id",
      (ctx) => ({ object: (ctx as unknown as elysia.ElysiaGuardContext).relation!.object }),
      {
        beforeHandle: elysia.requireRelation(
          perms,
          "viewer",
          (c) => `doc:${(c as unknown as { params: { id: string } }).params.id}`,
          { provider },
        ),
      },
    );
    expect(await (await ely.handle(at("/docs/2", "anyone"))).json()).toEqual({ object: "doc:2" });
    expect((await ely.handle(at("/docs/1", "zed"))).status).toBe(403);
  });

  test("express: req.relation, 403, onDenied", async () => {
    const perms = await setup();
    const app = express();
    app.get(
      "/docs/:id",
      ex.requireRelation(perms, "editor", (req) => `doc:${req.params.id}`, { provider }),
      (req, res) =>
        void res.json((req as express.Request & { relation: ex.RelationDecision }).relation),
    );
    app.get(
      "/custom",
      ex.requireRelation(perms, "editor", "doc:4", {
        provider,
        onDenied: () => new Response("nope", { status: 402 }),
      }),
      (_req, res) => void res.json(true),
    );
    const server = app.listen(0);
    try {
      await new Promise((resolve) => server.once("listening", resolve));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const ok = await fetch(`${base}/docs/4`, { headers: { "x-user": "bob" } });
      expect((await ok.json()).object).toBe("doc:4");
      expect((await fetch(`${base}/docs/1`, { headers: { "x-user": "bob" } })).status).toBe(403);
      expect((await fetch(`${base}/custom`, { headers: { "x-user": "zed" } })).status).toBe(402);
    } finally {
      server.close();
    }
  });
});
