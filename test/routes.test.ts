import { describe, expect, test } from "vitest";
import { catalogPaths, catalogView, serializeCheck } from "../src/server/routes.ts";
import type { CheckResult } from "../src/schema.ts";
import { catalog } from "./fixtures.ts";
import { body, NOW, req, testPanel } from "./server-helpers.ts";

const HOUR = 3_600_000;

describe("public routes", () => {
  test("healthcheck, openapi, config, 404 / 405", async () => {
    const { panel } = testPanel();
    expect(await body(await panel.fetch(req("GET", "/healthcheck")))).toEqual({ ok: true });
    const doc = await body(await panel.fetch(req("GET", "/api/openapi.json")));
    expect(doc.openapi).toBe("3.1.0");
    const config = await body(await panel.fetch(req("GET", "/config")));
    expect(config).toMatchObject({
      title: "@xtandard/permissions",
      basePath: "",
      readonly: false,
      authenticated: true,
      principal: { id: "anonymous", role: "member" },
    });
    expect(config.allowed).toEqual([
      "catalog:read",
      "subjects:read",
      "grants:read",
      "history:read",
      "check:run",
      "relationships:read",
      "grants:write",
      "roles:write",
      "relationships:write",
    ]);
    expect((await panel.fetch(req("GET", "/api/nope"))).status).toBe(404);
    const wrong = await panel.fetch(req("PATCH", "/api/grants"));
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get("allow")).toBe("GET, HEAD, POST");
  });

  test("basePath prefixes every route", async () => {
    const { panel } = testPanel({ basePath: "/perms/" });
    expect((await panel.fetch(req("GET", "/perms/api/catalog"))).status).toBe(200);
    expect((await body(await panel.fetch(req("GET", "/perms/config")))).basePath).toBe("/perms");
  });
});

describe("catalog", () => {
  test("roles, assignable, labels and every rule path", async () => {
    const { panel } = testPanel();
    const view = await body(await panel.fetch(req("GET", "/api/catalog")));
    expect(view).toEqual(catalogView(catalog));
    expect(view).toEqual({
      roles: [
        { key: "guest", label: "guest" },
        { key: "member", label: "member" },
        { key: "editor", label: "Editor", description: "Edits posts" },
        { key: "admin", label: "Administrator" },
      ],
      assignable: [
        { key: "post:moderate", label: "Moderate posts" },
        { key: "billing:refund", label: "billing:refund" },
      ],
      guestRole: "guest",
      defaultRole: "member",
      managerRoles: ["admin"],
      directGrants: false,
      roleSource: "stored",
      paths: ["billing.refund", "post.delete", "post.publish", "post.read"],
      relations: null,
    });
  });

  test("a role whose rules can't be built is skipped, not fatal", () => {
    const broken = {
      ...catalog,
      roles: ["guest", "member"],
      authorization: {
        ...catalog.authorization,
        createRules: (user: unknown) => {
          if (user) throw new Error("needs ctx");
          return { a: { b: true, c: () => true }, d: 1 };
        },
      },
    };
    expect(catalogPaths(broken as never)).toEqual(["a.b", "a.c"]);
  });
});

describe("grants", () => {
  test("grant (201 then 200), list, revoke with a reason; actor is the principal", async () => {
    const { panel, perms } = testPanel();
    const input = { subject: "u1", permission: "post:moderate", reason: "trusted" };
    const created = await panel.fetch(req("POST", "/api/grants", input));
    expect(created.status).toBe(201);
    expect(await body(created)).toEqual({
      created: true,
      grant: {
        subject: "u1",
        permission: "post:moderate",
        grantedBy: "anonymous",
        grantedAt: NOW,
        reason: "trusted",
      },
    });
    const again = await panel.fetch(req("POST", "/api/grants", input));
    expect(again.status).toBe(200);
    expect((await body(again)).created).toBe(false);

    const list = await body(await panel.fetch(req("GET", "/api/grants?subject=u1")));
    expect(list.grants).toHaveLength(1);
    const byPermission = await body(
      await panel.fetch(req("GET", "/api/grants?permission=billing:refund")),
    );
    expect(byPermission.grants).toEqual([]);

    const revoked = await panel.fetch(req("DELETE", "/api/grants/u1/post%3Amoderate?reason=done"));
    expect(await body(revoked)).toMatchObject({ removed: true });
    const noop = await body(
      await panel.fetch(req("DELETE", "/api/grants/u1/post:moderate", { reason: "x" })),
    );
    expect(noop).toEqual({ removed: false, grant: null });
    const history = await perms.history({ subject: "u1" });
    expect(history.entries.map((e) => [e.type, e.actor, e.reason])).toEqual([
      ["revoke", "anonymous", "done"],
      ["grant", "anonymous", "trusted"],
    ]);
  });

  test("an actor in the body is ignored", async () => {
    const { panel } = testPanel();
    const res = await panel.fetch(
      req("POST", "/api/grants", { subject: "u1", permission: "post:moderate", actor: "evil" }),
    );
    expect((await body(res)).grant.grantedBy).toBe("anonymous");
  });

  test("expiring grants: includeExpired", async () => {
    const { panel, clock } = testPanel();
    const expiresAt = new Date(Date.parse(NOW) + HOUR).toISOString();
    await panel.fetch(
      req("POST", "/api/grants", { subject: "u1", permission: "post:moderate", expiresAt }),
    );
    clock.advance(2 * HOUR);
    expect((await body(await panel.fetch(req("GET", "/api/grants")))).grants).toEqual([]);
    const all = await body(await panel.fetch(req("GET", "/api/grants?includeExpired=true")));
    expect(all.grants).toHaveLength(1);
  });
});

describe("validation and errors", () => {
  test.each([
    ["missing permission", { subject: "u1" }, 400, "VALIDATION"],
    ["empty subject", { subject: "", permission: "post:moderate" }, 400, "VALIDATION"],
    ["unknown permission", { subject: "u1", permission: "nope" }, 400, "UNKNOWN_PERMISSION"],
    [
      "expiry in the past",
      { subject: "u1", permission: "post:moderate", expiresAt: "2000-01-01T00:00:00Z" },
      400,
      "VALIDATION",
    ],
  ])("POST /api/grants: %s", async (_name, input, status, code) => {
    const { panel } = testPanel();
    const res = await panel.fetch(req("POST", "/api/grants", input));
    expect(res.status).toBe(status);
    expect((await body(res)).code).toBe(code);
  });

  test("invalid JSON is a 400", async () => {
    const { panel } = testPanel();
    const res = await panel.fetch(req("POST", "/api/grants", "{nope"));
    expect(res.status).toBe(400);
    expect((await body(res)).code).toBe("VALIDATION");
  });

  test("bad history limit is a 400", async () => {
    const { panel } = testPanel();
    expect((await panel.fetch(req("GET", "/api/history?limit=abc"))).status).toBe(400);
    expect((await panel.fetch(req("GET", "/api/history?limit=5000"))).status).toBe(400);
  });

  test("an async rule outside asyncRule() is a 500 ASYNC_RULE", async () => {
    const { panel, perms } = testPanel();
    const broken = {
      ...perms,
      ability: async () => ({
        checkAsync: async () => {
          const error = new Error("rule at post.read returned a Promise");
          error.name = "AsyncRuleError";
          throw error;
        },
      }),
    };
    const { createFetchHandler } = await import("../src/server/create-fetch-handler.ts");
    const p = createFetchHandler({ permissions: broken as never, uiDir: "/no/such/ui" });
    void panel;
    const res = await p.fetch(req("POST", "/api/check", { path: "post.read" }));
    expect(res.status).toBe(500);
    expect((await body(res)).code).toBe("ASYNC_RULE");
  });
});

describe("subjects and roles", () => {
  test("PUT assigns a role and display fields; GET shows the effective role", async () => {
    const { panel, perms } = testPanel();
    await perms.grant({ subject: "u1", permission: "billing:refund" });
    const put = await panel.fetch(
      req("PUT", "/api/subjects/u1", { role: "editor", name: "Ada", reason: "promoted" }),
    );
    expect(put.status).toBe(200);
    const detail = await body(put);
    expect(detail).toMatchObject({
      id: "u1",
      role: "editor",
      effectiveRole: "editor",
      permissions: ["billing:refund"],
      record: { id: "u1", role: "editor", name: "Ada" },
    });
    expect(detail.grants).toHaveLength(1);
    const list = await body(await panel.fetch(req("GET", "/api/subjects")));
    expect(list.subjects).toEqual([
      {
        id: "u1",
        role: "editor",
        effectiveRole: "editor",
        roleSource: "stored",
        name: "Ada",
        grantCount: 1,
      },
    ]);
    expect(
      (await body(await panel.fetch(req("GET", "/api/subjects?search=ADA")))).subjects,
    ).toHaveLength(1);
    expect((await body(await panel.fetch(req("GET", "/api/subjects?search=zz")))).subjects).toEqual(
      [],
    );
    const [entry] = (await perms.history({ subject: "u1" })).entries;
    expect(entry).toMatchObject({
      type: "role",
      role: "editor",
      actor: "anonymous",
      reason: "promoted",
    });

    const cleared = await body(await panel.fetch(req("PUT", "/api/subjects/u1", { role: null })));
    expect(cleared).toMatchObject({ role: null, effectiveRole: "member" });
  });

  test("unknown and guest roles are 400 UNKNOWN_ROLE, nothing written", async () => {
    const { panel, perms } = testPanel();
    for (const role of ["root", "guest"]) {
      const res = await panel.fetch(req("PUT", "/api/subjects/u1", { role, name: "X" }));
      expect(res.status).toBe(400);
      expect((await body(res)).code).toBe("UNKNOWN_ROLE");
    }
    expect((await perms.getSubject("u1")).record).toBeNull();
  });

  test("an unknown subject is an empty view, not a 404", async () => {
    const { panel } = testPanel();
    const detail = await body(await panel.fetch(req("GET", "/api/subjects/ghost")));
    expect(detail).toEqual({
      id: "ghost",
      record: null,
      role: null,
      grants: [],
      effectiveRole: "member",
      roleSource: "default",
      permissions: [],
    });
  });
});

describe("history", () => {
  test("paginates newest first with a cursor", async () => {
    const { panel, perms, clock } = testPanel();
    for (const permission of ["post:moderate", "billing:refund"] as const) {
      await perms.grant({ subject: "u1", permission });
      clock.advance(1000);
    }
    const first = await body(await panel.fetch(req("GET", "/api/history?limit=1")));
    expect(first.entries[0].permission).toBe("billing:refund");
    const second = await body(
      await panel.fetch(
        req("GET", `/api/history?limit=1&cursor=${encodeURIComponent(first.nextCursor)}`),
      ),
    );
    expect(second.entries[0].permission).toBe("post:moderate");
    const one = await body(await panel.fetch(req("GET", "/api/history?subject=u2")));
    expect(one).toEqual({ entries: [], nextCursor: null });
  });
});

describe("check playground", () => {
  test("subject, role, both, guest; reasons and explanation", async () => {
    const { panel, perms } = testPanel();
    await perms.grant({ subject: "mod", permission: "post:moderate" });
    const check = async (input: Record<string, unknown>) =>
      body(await panel.fetch(req("POST", "/api/check", input)));
    const post = { id: "p1", authorId: "someone" };

    expect(await check({ subject: "mod", path: "post.publish", data: post })).toMatchObject({
      allowed: true,
      subject: "mod",
      role: "member",
      reason: "role-rule",
      explanation: { decidedBy: "predicate", permissions: ["post:moderate"] },
    });
    expect(await check({ role: "member", path: "post.publish", data: post })).toMatchObject({
      allowed: false,
      subject: null,
      role: "member",
      reason: "denied-by-rule",
    });
    expect(await check({ role: "admin", path: "post.delete" })).toMatchObject({
      allowed: true,
      subject: null,
      role: "admin",
    });
    expect(await check({ subject: "mod", role: "admin", path: "post.delete" })).toMatchObject({
      allowed: true,
      subject: "mod",
      role: "admin",
    });
    expect(await check({ path: "post.read" })).toMatchObject({
      allowed: true,
      subject: null,
      role: "guest",
    });
    expect(await check({ role: "guest", path: "post.publish" })).toMatchObject({
      allowed: false,
      role: "guest",
    });
    expect(await check({ path: "post.nope" })).toMatchObject({
      allowed: false,
      reason: "unknown-path",
    });
    const unknownRole = await panel.fetch(req("POST", "/api/check", { role: "root", path: "x" }));
    expect(unknownRole.status).toBe(400);
  });

  test("a throwing rule: rule-threw with the error message as a string", async () => {
    const { panel } = testPanel();
    // member.publish reads data.authorId: no data → the rule throws.
    const res = await body(
      await panel.fetch(req("POST", "/api/check", { subject: "u1", path: "post.publish" })),
    );
    expect(res).toMatchObject({ allowed: false, reason: "rule-threw" });
    expect(typeof res.explanation.error).toBe("string");
    expect(res.explanation.error.length).toBeGreaterThan(0);
  });

  test("serializeCheck keeps results without errors and stringifies the rest", () => {
    const base = {
      allowed: false,
      path: "a",
      subject: null,
      role: "guest",
      reason: "rule-threw",
      explanation: {
        type: "denied",
        path: "a",
        role: "guest",
        permissions: [],
        decidedBy: "threw",
      },
    } as unknown as CheckResult;
    expect(serializeCheck(base)).toBe(base);
    const withError = (error: unknown) =>
      serializeCheck({ ...base, explanation: { ...base.explanation, error } }).explanation.error;
    expect(withError(new TypeError("boom"))).toBe("boom");
    expect(withError("plain")).toBe("plain");
    expect(withError(42)).toBe("42");
  });
});

describe("readonly", () => {
  test("writes are 423 READONLY; reads and checks work; config drops write actions", async () => {
    const { panel } = testPanel({ readonly: true });
    const res = await panel.fetch(
      req("POST", "/api/grants", { subject: "u1", permission: "post:moderate" }),
    );
    expect(res.status).toBe(423);
    expect((await body(res)).code).toBe("READONLY");
    expect((await panel.fetch(req("PUT", "/api/subjects/u1", { role: "admin" }))).status).toBe(423);
    expect((await panel.fetch(req("DELETE", "/api/grants/u1/post:moderate"))).status).toBe(423);
    expect((await panel.fetch(req("GET", "/api/grants"))).status).toBe(200);
    expect((await panel.fetch(req("POST", "/api/check", { path: "post.read" }))).status).toBe(200);
    const config = await body(await panel.fetch(req("GET", "/config")));
    expect(config.readonly).toBe(true);
    expect(config.allowed).not.toContain("grants:write");
    expect(config.allowed).not.toContain("roles:write");
  });

  test("a readonly engine makes the panel readonly", async () => {
    const { createTestPermissions } = await import("../src/testing.ts");
    const { createFetchHandler } = await import("../src/server/create-fetch-handler.ts");
    const { perms } = createTestPermissions({ catalog, readonly: true });
    const p = createFetchHandler({ permissions: perms, uiDir: "/no/such/ui" });
    expect((await body(await p.fetch(req("GET", "/config")))).readonly).toBe(true);
  });
});

describe("createFetchHandler", () => {
  test("builds an engine from catalog + storage, or throws without one", async () => {
    const { createFetchHandler } = await import("../src/server/create-fetch-handler.ts");
    const { createMemoryStorage } = await import("../src/storage/memory.ts");
    const p = createFetchHandler({ catalog, storage: createMemoryStorage(), uiDir: "/no/such/ui" });
    await p.engine.grant({ subject: "u1", permission: "post:moderate" });
    expect((await body(await p.fetch(req("GET", "/api/grants")))).grants).toHaveLength(1);
    expect(() => createFetchHandler({ catalog } as never)).toThrow(/storage/);
    p.close();
  });

  test("cors: preflight and decorated responses", async () => {
    const { panel } = testPanel({ cors: { origin: "https://app.example.com" } });
    const pre = await panel.fetch(
      new Request("http://localhost/api/me", {
        method: "OPTIONS",
        headers: { origin: "https://app.example.com", "access-control-request-method": "GET" },
      }),
    );
    expect(pre.status).toBe(204);
    const res = await panel.fetch(
      req("GET", "/api/me", undefined, { origin: "https://app.example.com" }),
    );
    expect(res.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
  });

  // A cross-site page can send a text/plain POST without a preflight; the router parses its JSON.
  const forged = (origin: string, extra: Record<string, string> = {}) =>
    new Request("http://localhost/api/grants", {
      method: "POST",
      headers: { "content-type": "text/plain", origin, "sec-fetch-site": "cross-site", ...extra },
      body: JSON.stringify({ subject: "u1", permission: "post:moderate" }),
    });

  test("csrf: on by default, a forged cross-site POST gets 403 CSRF and writes nothing", async () => {
    const { panel, perms } = testPanel();
    const res = await panel.fetch(forged("https://evil.example"));
    expect(res.status).toBe(403);
    expect((await body(res)).code).toBe("CSRF");
    expect(await perms.list({ subject: "u1" })).toHaveLength(0);
    // JSON (preflighted), same-origin, bearer and non-browser requests pass
    expect(
      (
        await panel.fetch(
          req(
            "POST",
            "/api/grants",
            { subject: "u1", permission: "post:moderate" },
            { origin: "https://evil.example" },
          ),
        )
      ).status,
    ).toBe(201);
    expect(
      (await panel.fetch(forged("http://localhost", { "sec-fetch-site": "same-origin" }))).status,
    ).toBe(200);
    expect(
      (await panel.fetch(forged("https://evil.example", { authorization: "Bearer t" }))).status,
    ).toBe(200);
  });

  test("csrf: allowedOrigins, the cors origins, or off", async () => {
    const allowed = testPanel({ csrf: { allowedOrigins: ["https://app.example.com"] } });
    expect((await allowed.panel.fetch(forged("https://app.example.com"))).status).toBe(201);
    expect((await allowed.panel.fetch(forged("https://evil.example"))).status).toBe(403);
    const cors = testPanel({ cors: { origin: "https://app.example.com", credentials: true } });
    expect((await cors.panel.fetch(forged("https://app.example.com"))).status).toBe(201);
    const off = testPanel({ csrf: false });
    expect((await off.panel.fetch(forged("https://evil.example"))).status).toBe(201);
  });
});
