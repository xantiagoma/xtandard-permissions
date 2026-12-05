/**
 * Integration test for the CLI `serve` command and the standalone app. Each boots in a subprocess
 * (the never-resolving `run(["serve"])` would hang the test), then the test probes the
 * healthcheck, basic-auth enforcement and the API. Spawned via Bun, so it runs under `bun test`.
 *
 *   bun test test/cli-serve.bun.test.ts
 */
import { afterAll, expect, test } from "bun:test";

const SERVE_PORT = 4613;
const STANDALONE_PORT = 4614;
const BASE = `http://localhost:${SERVE_PORT}/perms`;

const serveProc = Bun.spawn(
  [
    "bun",
    "-e",
    "import('./src/cli.ts').then((m) => m.run(['serve', '--catalog', 'test/fixtures.ts']))",
  ],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(SERVE_PORT),
      BASE_PATH: "/perms",
      AUTH_MODE: "basic",
      AUTH_USERNAME: "admin",
      AUTH_PASSWORD: "secret",
      STORAGE_DRIVER: "memory",
    },
    stdout: "pipe",
    stderr: "pipe",
  },
);

const standaloneProc = Bun.spawn(["bun", "run", "apps/standalone/src/index.ts"], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(STANDALONE_PORT),
    PERMISSIONS_CATALOG: "",
    STORAGE_DRIVER: "",
    AUTH_MODE: "",
    PERMISSIONS_ROLE_SOURCE: "external",
  },
  stdout: "pipe",
  stderr: "pipe",
});

afterAll(() => {
  serveProc.kill();
  standaloneProc.kill();
});

async function waitForServer(url: string, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(250);
  }
  throw new Error(`${url} did not become ready in time`);
}

const admin = { authorization: `Basic ${btoa("admin:secret")}` };

test("serve boots under BASE_PATH, answers the healthcheck and enforces basic auth", async () => {
  await waitForServer(`${BASE}/healthcheck`);
  expect(await (await fetch(`${BASE}/healthcheck`)).json()).toEqual({ ok: true });
  expect((await fetch(`${BASE}/config`)).status).toBe(200);
  expect((await fetch(`${BASE}/api/grants`)).status).toBe(401);
  const wrong = { authorization: `Basic ${btoa("admin:wrong")}` };
  expect((await fetch(`${BASE}/api/grants`, { headers: wrong })).status).toBe(401);
  expect((await fetch(`${BASE}/api/grants`, { headers: admin })).status).toBe(200);
});

test("serve grants and checks through the API", async () => {
  await waitForServer(`${BASE}/healthcheck`);
  const granted = await fetch(`${BASE}/api/grants`, {
    method: "POST",
    headers: { ...admin, "content-type": "application/json" },
    body: JSON.stringify({ subject: "u1", permission: "billing:refund" }),
  });
  expect(granted.status).toBe(201);
  const check = await fetch(`${BASE}/api/check`, {
    method: "POST",
    headers: { ...admin, "content-type": "application/json" },
    body: JSON.stringify({ subject: "u1", path: "billing.refund" }),
  });
  expect(((await check.json()) as { allowed: boolean }).allowed).toBe(true);
});

test("serve defaults to stored roles", async () => {
  await waitForServer(`${BASE}/healthcheck`);
  const config = (await (await fetch(`${BASE}/config`, { headers: admin })).json()) as {
    roleSource: string;
  };
  expect(config.roleSource).toBe("stored");
});

test("PERMISSIONS_ROLE_SOURCE=external: roles are the provider's, role changes 409", async () => {
  const base = `http://localhost:${STANDALONE_PORT}`;
  await waitForServer(`${base}/healthcheck`);
  const config = (await (await fetch(`${base}/config`)).json()) as { roleSource: string };
  expect(config.roleSource).toBe("external");
  const put = await fetch(`${base}/api/subjects/u1`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ role: "admin" }),
  });
  expect(put.status).toBe(409);
  expect(((await put.json()) as { code: string }).code).toBe("ROLES_EXTERNAL");
});

test("the standalone app serves the example catalog on memory storage", async () => {
  const base = `http://localhost:${STANDALONE_PORT}`;
  await waitForServer(`${base}/healthcheck`);
  const view = (await (await fetch(`${base}/api/catalog`)).json()) as {
    roles: Array<{ key: string }>;
    paths: string[];
  };
  expect(view.roles.map((r) => r.key)).toEqual(["guest", "member", "editor", "admin"]);
  expect(view.paths).toContain("billing.refund");
});
