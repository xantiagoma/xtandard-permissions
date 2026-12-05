import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  permissionsPanel,
  requestOf,
  requirePermission,
  type PermissionRequest,
} from "../src/adapters/express.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog } from "./fixtures.ts";
import { as, headerProvider } from "./server-helpers.ts";

let server: Server;
let base: string;
const { perms } = createTestPermissions({ catalog, now: "2026-12-01T00:00:00Z" });
const panel = permissionsPanel({ permissions: perms, basePath: "/perms", uiDir: "/no/such/ui" });

beforeAll(async () => {
  const app = express();
  app.use("/perms", panel);
  // An upstream body parser consumes the stream first: the bridge re-serialises req.body.
  app.use(
    "/parsed",
    express.json(),
    permissionsPanel({ permissions: perms, basePath: "/parsed", uiDir: "/no/such/ui" }),
  );
  app.delete(
    "/posts/:id",
    requirePermission(perms, "post.delete", { provider: headerProvider() }),
    (req, res) => res.json({ role: (req as PermissionRequest).permission!.role }),
  );
  app.post(
    "/posts/:id/publish",
    express.json(),
    requirePermission(perms, "post.publish", {
      subject: (req) => req.get("x-user") ?? null,
      data: (req) => ({ id: req.params.id, authorId: (req.body as { authorId: string }).authorId }),
    }),
    (_req, res) => res.json({ reason: res.locals.permission.reason }),
  );
  app.get(
    "/custom",
    requirePermission(perms, "billing.refund", {
      subject: (req) => req.get("x-user") ?? null,
      onDenied: () => new Response("upgrade", { status: 402, headers: { "x-why": "custom" } }),
    }),
    (_req, res) => res.send("ok"),
  );
  app.get("/boom", requirePermission(perms, "post.read", { subject: () => "" }), (_req, res) =>
    res.send("ok"),
  );
  app.use(
    (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ error: err.name });
    },
  );
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const address = server.address();
  base = `http://localhost:${typeof address === "object" && address ? address.port : 0}`;
});
afterAll(() => {
  server?.close();
});

describe("express adapter", () => {
  test("panel under a base path, with and without an upstream body parser", async () => {
    expect(panel.engine).toBe(perms);
    expect((await fetch(`${base}/perms/api/catalog`)).status).toBe(200);
    for (const prefix of ["/perms", "/parsed"]) {
      const res = await fetch(`${base}${prefix}/api/grants`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject: `u${prefix}`, permission: "post:moderate" }),
      });
      expect(res.status).toBe(201);
    }
    expect(await perms.list({ permission: "post:moderate" })).toHaveLength(2);
  });

  test("guards: provider, data from the parsed body, onDenied, errors to next()", async () => {
    expect((await fetch(`${base}/posts/1`, { method: "DELETE", headers: as("u1") })).status).toBe(
      403,
    );
    expect((await fetch(`${base}/posts/1`, { method: "DELETE" })).status).toBe(401);
    const admin = await fetch(`${base}/posts/1`, { method: "DELETE", headers: as("a:admin") });
    expect(await admin.json()).toEqual({ role: "admin" });

    const publish = (user: string, authorId: string) =>
      fetch(`${base}/posts/1/publish`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-user": user },
        body: JSON.stringify({ authorId }),
      });
    expect(await (await publish("u9", "u9")).json()).toEqual({ reason: "role-rule" });
    expect((await publish("u9", "u8")).status).toBe(403);

    const custom = await fetch(`${base}/custom`, { headers: as("u1") });
    expect(custom.status).toBe(402);
    expect(custom.headers.get("x-why")).toBe("custom");
    expect(await custom.text()).toBe("upgrade");
    expect(await (await fetch(`${base}/boom`)).json()).toEqual({ error: "NoSubjectError" });
  });

  test("requestOf builds a body-less web Request with the headers", () => {
    const fake = {
      protocol: "https",
      originalUrl: "/a?b=1",
      method: "POST",
      headers: { host: "example.com", "x-user": "u1" },
      get: (name: string) => (name === "host" ? "example.com" : undefined),
    };
    const request = requestOf(fake as never);
    expect(request.url).toBe("https://example.com/a?b=1");
    expect(request.headers.get("x-user")).toBe("u1");
  });
});
