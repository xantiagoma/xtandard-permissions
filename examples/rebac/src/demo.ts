/**
 * Non-interactive demo: build the app in memory and drive it through `app.fetch`. Exits 0 when
 * every step holds.
 *
 *   bun run demo     # or, from the repo root: bun run examples:rebac --demo
 */
import { call, equal, info, ok, runDemo, step } from "../../shared/demo-kit.ts";
import { as } from "../../shared/users.ts";
import { createApp } from "./app.ts";

runDemo("ReBAC (Drive-like) × @xtandard/permissions", async () => {
  const { app, perms } = await createApp();
  const f = app.fetch;

  step("checkRelation explains how access was reached");
  const why = await perms.checkRelation({
    subject: "user:usr_emil",
    relation: "viewer",
    object: "doc:travel",
  });
  info("path", why.path);
  equal(why.allowed, true, "Emil views doc:travel (interns ⊂ writers, who view the handbook)");
  equal(why.path.at(-1), "user:usr_emil", "the path ends at Emil");
  equal(
    (
      await perms.checkRelation({
        subject: "user:usr_emil",
        relation: "reader",
        object: "doc:travel",
      })
    ).allowed,
    false,
    "but he is blocked on it, so he is no reader",
  );

  step("listObjects filters a list: GET /api/docs");
  equal(
    (await call(f, "GET", "/api/docs", as("usr_bruno"))).body,
    { docs: ["doc:press", "doc:travel"] },
    "Bruno",
  );
  equal(
    (await call(f, "GET", "/api/docs", as("usr_emil"))).body,
    { docs: ["doc:press"] },
    "Emil (blocked on travel)",
  );
  equal(
    (await call(f, "GET", "/api/docs", as("usr_dana"))).body,
    { docs: ["doc:press", "doc:roadmap"] },
    "Dana",
  );

  step("requireRelation guards routes");
  equal(
    (await call(f, "GET", "/api/docs/travel", as("usr_chen"))).status,
    200,
    "Chen reads travel",
  );
  equal((await call(f, "GET", "/api/docs/travel", as("usr_emil"))).status, 403, "Emil is blocked");
  equal((await call(f, "GET", "/api/docs/travel")).status, 401, "no session");
  equal(
    (await call(f, "PUT", "/api/docs/travel", as("usr_ada"))).status,
    200,
    "Ada edits (owns the handbook)",
  );

  step("owners share; the share shows up everywhere");
  const shared = await call(f, "POST", "/api/docs/roadmap/share", {
    ...as("usr_dana"),
    body: { user: "usr_chen" },
  });
  equal(shared.status, 201, "Dana shares the roadmap with Chen");
  equal(
    (
      await call(f, "POST", "/api/docs/roadmap/share", {
        ...as("usr_chen"),
        body: { user: "usr_bruno" },
      })
    ).status,
    403,
    "Chen (a viewer) can't share it",
  );
  equal(
    (await call(f, "GET", "/api/docs/roadmap", as("usr_chen"))).status,
    200,
    "Chen reads it now",
  );
  equal(
    (await call(f, "PUT", "/api/docs/roadmap", as("usr_chen"))).status,
    403,
    "but can't edit it",
  );

  step("a permix rule reads preloaded relationships (synchronous rules, ADR 0005)");
  equal(
    (await call(f, "DELETE", "/api/docs/roadmap", as("usr_chen"))).status,
    403,
    "Chen can't delete",
  );
  equal(
    (await call(f, "DELETE", "/api/docs/roadmap", as("usr_dana"))).status,
    200,
    "Dana (the owner) can",
  );

  step("the panel API: who reads travel, and the history of the share");
  const readers = await call<{ subjects: string[] }>(
    f,
    "GET",
    "/permissions/api/relationships/subjects?object=doc:travel&relation=reader",
    as("usr_ada"),
  );
  equal(
    readers.body.subjects,
    ["user:usr_ada", "user:usr_bruno", "user:usr_chen"],
    "readers of travel",
  );
  const history = await perms.history({ subject: "user:usr_chen" });
  ok(
    history.entries.some(
      (e) => e.type === "relate" && e.object === "doc:roadmap" && e.actor === "usr_dana",
    ),
    "the share is in the history with Dana as actor",
  );

  await perms.close();
});
