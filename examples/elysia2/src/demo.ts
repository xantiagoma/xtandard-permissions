/**
 * Non-interactive demo: build the Elysia 2 app in memory, run the shared
 * scenario through `app.handle`, then call the panel's API with a typed Eden
 * treaty client — no port, no network. Exits 0 when every step holds.
 *
 *   bun run demo     # or, from the repo root: bun run examples:elysia2 --demo
 */
import { treaty } from "@elysia/eden";
import type { CheckResult } from "@xtandard/permissions";
import { equal, runDemo, step } from "../../shared/demo-kit.ts";
import { runAdapterScenario } from "../../shared/scenario.ts";
import { as } from "../../shared/users.ts";
import { createApp } from "./app.ts";

runDemo("Elysia 2 × @xtandard/permissions", async () => {
  const { app, perms } = await createApp();
  await runAdapterScenario((request) => app.handle(request));

  step("Eden treaty: the panel's routes are typed end to end");
  // Paths, params and bodies are inferred from the plugin's route declarations.
  const api = treaty(app, as("usr_ada")).permissions!.api;
  const granted = await api.grants.post({ subject: "usr_chen", permission: "post:moderate" });
  equal(granted.response.status, 201, "grant post:moderate to Chen through the typed client");
  const checked = await api.check.post({
    subject: "usr_chen",
    path: "post.delete",
    data: { id: "p_dana", title: "Dana's community digest", authorId: "usr_dana" },
  });
  // Handlers delegate to the panel's web Response, so `data` is typed loosely.
  equal((checked.data as unknown as CheckResult).allowed, true, "Chen may now delete Dana's post");
  equal(
    await perms.can("usr_chen", "post.delete", { id: "x", title: "x", authorId: "y" }),
    true,
    "the engine agrees",
  );

  await perms.close();
});
