import { describe, expect, test } from "vitest";
import { rolesAuthorization } from "../src/authorization/roles.ts";
import { basicAuth } from "../src/auth/basic.ts";
import type { AnyPermissions } from "../src/engine.ts";
import type { RelationsOptions } from "../src/relationships.ts";
import {
  createFetchHandler,
  type PermissionsPanelOptions,
} from "../src/server/create-fetch-handler.ts";
import { buildOpenApiDocument } from "../src/server/openapi.ts";
import { catalogView } from "../src/server/routes.ts";
import { createTestPermissions } from "../src/testing.ts";
import { rebacCatalog } from "./fixtures.ts";
import { DRIVE_TUPLES } from "./relationship-contract.ts";
import { basic, body, NOW, req } from "./server-helpers.ts";

type Options = Omit<PermissionsPanelOptions, "permissions"> & { relations?: RelationsOptions };

async function rebacPanel(options: Options = {}) {
  const { relations, ...panelOptions } = options;
  const t = createTestPermissions({
    catalog: rebacCatalog,
    now: NOW,
    ...(relations ? { relations } : {}),
  });
  for (const tuple of DRIVE_TUPLES) await t.perms.writeRelationship(tuple);
  const panel = createFetchHandler({
    ...panelOptions,
    permissions: t.perms as AnyPermissions,
    uiDir: "/no/such/ui",
  });
  return { ...t, panel };
}

const q = (params: Record<string, string>) => `?${new URLSearchParams(params)}`;

describe("relationships API", () => {
  test("the catalog exposes the relation schema", async () => {
    const { panel } = await rebacPanel();
    const view = await body(await panel.fetch(req("GET", "/api/catalog")));
    expect(view).toEqual(catalogView(rebacCatalog));
    const doc = view.relations.find((t: { type: string }) => t.type === "doc");
    expect(doc.relations.find((r: { name: string }) => r.name === "viewer")).toEqual({
      name: "viewer",
      subjects: ["user", "user:*", "group#member"],
      rule: "[user, user:*, group#member] or editor or viewer from parent",
    });
    expect(doc.relations.find((r: { name: string }) => r.name === "reader")).toEqual({
      name: "reader",
      subjects: [],
      rule: "viewer but not blocked",
    });
  });

  test("write (201, then 200), read, delete (body or query); actor is the principal", async () => {
    const { panel, perms } = await rebacPanel();
    const tuple = { object: "doc:9", relation: "viewer", subject: "user:ana" };
    const first = await panel.fetch(
      req("POST", "/api/relationships", { ...tuple, reason: "share" }),
    );
    expect(first.status).toBe(201);
    expect((await body(first)).relationship).toMatchObject({
      ...tuple,
      createdBy: "anonymous",
      reason: "share",
    });
    expect((await panel.fetch(req("POST", "/api/relationships", tuple))).status).toBe(200);
    const page = await body(
      await panel.fetch(req("GET", `/api/relationships${q({ object: "doc:9" })}`)),
    );
    expect(page.relationships.map((r: { subject: string }) => r.subject)).toEqual(["user:ana"]);
    const bySubject = await body(
      await panel.fetch(req("GET", `/api/relationships${q({ subject: "user:ana", limit: "1" })}`)),
    );
    expect(bySubject.relationships.length).toBe(1);
    expect(bySubject.nextCursor).not.toBeNull();
    const removed = await body(
      await panel.fetch(req("DELETE", `/api/relationships${q({ ...tuple, reason: "unshare" })}`)),
    );
    expect(removed.removed).toBe(true);
    expect(await body(await panel.fetch(req("DELETE", "/api/relationships", tuple)))).toEqual({
      removed: false,
      relationship: null,
    });
    const history = (await perms.history({ subject: "user:ana" })).entries.slice(0, 2);
    expect(history.map((e) => [e.type, e.reason])).toEqual([
      ["unrelate", "unshare"],
      ["relate", "share"],
    ]);
  });

  test("check with the explain path; objects; subjects", async () => {
    const { panel } = await rebacPanel();
    const check = await body(
      await panel.fetch(
        req("POST", "/api/relationships/check", {
          subject: "user:bob",
          relation: "viewer",
          object: "doc:1",
        }),
      ),
    );
    expect(check.allowed).toBe(true);
    expect(check.path[0]).toBe("doc:1#viewer");
    expect(check.path.at(-1)).toBe("user:bob");
    expect(
      await body(
        await panel.fetch(
          req("POST", "/api/relationships/check", {
            subject: "user:bob",
            relation: "reader",
            object: "doc:1",
          }),
        ),
      ),
    ).toEqual({ allowed: false, path: [] });
    expect(
      await body(
        await panel.fetch(
          req(
            "GET",
            `/api/relationships/objects${q({ subject: "user:bob", relation: "reader", type: "doc" })}`,
          ),
        ),
      ),
    ).toEqual({ objects: ["doc:2", "doc:4"] });
    expect(
      await body(
        await panel.fetch(
          req(
            "GET",
            `/api/relationships/subjects${q({ object: "doc:1", relation: "viewer", type: "user" })}`,
          ),
        ),
      ),
    ).toEqual({ subjects: ["user:ana", "user:bob", "user:olga"] });
  });

  test("errors: schema violations are 400 INVALID_RELATION, malformed refs 400, depth 422", async () => {
    const { panel } = await rebacPanel({ relations: { maxDepth: 2 } });
    const bad = await panel.fetch(
      req("POST", "/api/relationships", {
        object: "doc:1",
        relation: "viewer",
        subject: "folder:root",
      }),
    );
    expect(bad.status).toBe(400);
    expect((await body(bad)).code).toBe("INVALID_RELATION");
    const malformed = await panel.fetch(
      req("POST", "/api/relationships", { object: "doc", relation: "viewer", subject: "user:a" }),
    );
    expect(malformed.status).toBe(400);
    const deep = await panel.fetch(
      req("POST", "/api/relationships/check", {
        subject: "user:bob",
        relation: "viewer",
        object: "doc:1",
      }),
    );
    expect(deep.status).toBe(422);
    expect((await body(deep)).code).toBe("RELATION_DEPTH");
    const missing = await panel.fetch(
      req("GET", `/api/relationships/objects${q({ subject: "user:a" })}`),
    );
    expect(missing.status).toBe(400);
  });

  test("runtime: POST /api/me/relation checks the caller (user:{id}, or relationSubject)", async () => {
    const { panel } = await rebacPanel({
      auth: basicAuth({ users: [{ username: "bob", password: "pw", roles: ["viewer"] }] }),
      authorization: rolesAuthorization(),
    });
    const res = await panel.fetch(
      req("POST", "/api/me/relation", { relation: "viewer", object: "doc:1" }, basic("bob", "pw")),
    );
    expect((await body(res)).allowed).toBe(true);
    expect(
      (await panel.fetch(req("POST", "/api/me/relation", { relation: "viewer", object: "doc:1" })))
        .status,
    ).toBe(401);
    const mapped = await rebacPanel({
      auth: basicAuth({ users: [{ username: "bob", password: "pw", roles: ["viewer"] }] }),
      relationSubject: () => "user:zed",
    });
    expect(
      (
        await body(
          await mapped.panel.fetch(
            req(
              "POST",
              "/api/me/relation",
              { relation: "viewer", object: "doc:1" },
              basic("bob", "pw"),
            ),
          ),
        )
      ).allowed,
    ).toBe(false);
  });

  test("role policy: viewer reads, manager writes, readonly blocks writes", async () => {
    const users = [
      { username: "v", password: "pw", roles: ["viewer"] },
      { username: "m", password: "pw", roles: ["manager"] },
    ];
    const { panel } = await rebacPanel({
      auth: basicAuth({ users }),
      authorization: rolesAuthorization(),
    });
    const tuple = { object: "doc:9", relation: "viewer", subject: "user:ana" };
    expect(
      (await panel.fetch(req("GET", "/api/relationships", undefined, basic("v", "pw")))).status,
    ).toBe(200);
    expect(
      (await panel.fetch(req("POST", "/api/relationships", tuple, basic("v", "pw")))).status,
    ).toBe(403);
    expect(
      (await panel.fetch(req("POST", "/api/relationships", tuple, basic("m", "pw")))).status,
    ).toBe(201);
    const ro = await rebacPanel({ readonly: true });
    expect((await ro.panel.fetch(req("POST", "/api/relationships", tuple))).status).toBe(423);
  });

  test("OpenAPI documents every relationships route with its action", () => {
    const doc = buildOpenApiDocument() as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };
    expect(doc.paths["/api/relationships"]!.post!["x-action"]).toBe("relationships:write");
    expect(doc.paths["/api/relationships"]!.get!["x-action"]).toBe("relationships:read");
    expect(doc.paths["/api/relationships/check"]!.post!.operationId).toBe("checkRelation");
    expect(doc.paths["/api/relationships/objects"]!.get).toBeDefined();
    expect(doc.paths["/api/relationships/subjects"]!.get).toBeDefined();
    expect(doc.paths["/api/me/relation"]!.post!["x-runtime"]).toBe(true);
  });
});
