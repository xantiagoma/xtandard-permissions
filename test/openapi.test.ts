import { describe, expect, test } from "vitest";
import { buildOpenApiDocument } from "../src/server/openapi.ts";
import { API_ROUTES } from "../src/server/routes.ts";
import { body, req, testPanel } from "./server-helpers.ts";

type Doc = {
  info: { title: string; version: string };
  servers: Array<{ url: string }>;
  paths: Record<string, Record<string, Record<string, any>>>;
  components: { schemas: Record<string, any> };
};

const toOpenApi = (path: string) => path.replace(/:([A-Za-z_]+)/g, "{$1}");

describe("openapi", () => {
  test("every route is documented, with its action; schemas resolve", () => {
    const doc = buildOpenApiDocument({ basePath: "/perms" }) as Doc;
    expect(doc.info).toMatchObject({ title: "@xtandard/permissions", version: "1" });
    expect(doc.servers).toEqual([{ url: "/perms" }]);
    for (const route of API_ROUTES) {
      const op = doc.paths[toOpenApi(route.path)]?.[route.method.toLowerCase()];
      expect(op, `${route.method} ${route.path}`).toBeDefined();
      expect(op!.operationId).toBe(route.operationId);
      if (route.action) expect(op!["x-action"]).toBe(route.action);
    }
    expect(doc.paths["/config"]?.get?.operationId).toBe("getConfig");
    const refs = JSON.stringify(doc).match(/#\/components\/schemas\/[A-Za-z]+/g) ?? [];
    for (const ref of new Set(refs)) {
      expect(doc.components.schemas[ref.split("/").pop()!], ref).toBeDefined();
    }
  });

  test("readonly 423 on mutating routes; runtime routes are authenticated without x-action", () => {
    const doc = buildOpenApiDocument() as Doc;
    expect(doc.paths["/api/grants"]!.post!.responses["423"]).toBeDefined();
    expect(doc.paths["/api/grants"]!.post!.responses["200"]).toBeDefined();
    expect(doc.paths["/api/subjects/{id}"]!.put!.responses["423"]).toBeDefined();
    expect(doc.paths["/api/grants"]!.get!.responses["423"]).toBeUndefined();
    const me = doc.paths["/api/me"]!.get!;
    expect(me["x-runtime"]).toBe(true);
    expect(me["x-action"]).toBeUndefined();
    expect(me.security).toBeUndefined();
    expect(me.responses["401"]).toBeDefined();
    expect(doc.paths["/api/me/check"]!.post!.requestBody).toBeDefined();
    expect(doc.paths["/healthcheck"]!.get!.security).toEqual([]);
  });

  test("served at /api/openapi.json and /openapi.json with the panel's base path and title", async () => {
    const { panel } = testPanel({ basePath: "/perms", title: "Acme permissions" });
    for (const path of ["/perms/api/openapi.json", "/perms/openapi.json"]) {
      const doc = await body<Doc>(await panel.fetch(req("GET", path)));
      expect(doc.info.title).toBe("Acme permissions");
      expect(doc.servers).toEqual([{ url: "/perms" }]);
    }
    expect(panel.openapi()).toEqual(
      buildOpenApiDocument({ basePath: "/perms", title: "Acme permissions" }),
    );
  });
});
