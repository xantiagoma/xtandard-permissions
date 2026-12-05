/**
 * Non-interactive demo: build the routes in memory, run the shared scenario
 * in-process, then once more through a real `Bun.serve` on a free port.
 * Exits 0 when every step holds.
 *
 *   bun run demo     # or, from the repo root: bun run examples:bun --demo
 */
import { call, equal, runDemo, step } from "../../shared/demo-kit.ts";
import { runAdapterScenario } from "../../shared/scenario.ts";
import { as } from "../../shared/users.ts";
import { createApp } from "./app.ts";

runDemo("Bun.serve × @xtandard/permissions", async () => {
  const { fetch, perms } = await createApp();
  await runAdapterScenario(fetch);

  step("The same routes behind Bun.serve (port 0 = any free port)");
  const fresh = await createApp();
  const server = Bun.serve({
    port: 0,
    routes: fresh.routes,
    fetch: () => new Response(null, { status: 404 }),
  });
  try {
    const remote = (req: Request) => {
      const url = new URL(req.url);
      return globalThis.fetch(new Request(new URL(url.pathname + url.search, server.url), req));
    };
    const own = await call<{ reason: string }>(
      remote,
      "POST",
      "/api/posts/p_chen/publish",
      as("usr_chen"),
    );
    equal([own.status, own.body.reason], [200, "role-rule"], "Chen publishes p_chen over HTTP");
    equal(
      (await call(remote, "POST", "/api/posts/p_bruno/publish", as("usr_chen"))).status,
      403,
      "Chen publishes p_bruno → 403",
    );
    equal((await call(remote, "GET", "/permissions/healthcheck")).status, 200, "panel route");
  } finally {
    await server.stop(true);
    await fresh.perms.close();
    await perms.close();
  }
});
