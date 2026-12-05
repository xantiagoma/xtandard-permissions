/**
 * Relationship-based access control (ReBAC) in a Hono app: documents in nested folders shared with
 * nested teams. `index.ts` serves it; `demo.ts` drives it in-process through `app.fetch`.
 *
 * - `GET  /api/docs`             → the docs the caller may read (`listObjects`)
 * - `GET  /api/docs/:id`         → `requireRelation(perms, "reader", …)`
 * - `PUT  /api/docs/:id`         → `requireRelation(perms, "editor", …)`
 * - `POST /api/docs/:id/share`   → owners share: `writeRelationship(doc#viewer@user:…)`
 * - `DELETE /api/docs/:id`       → a permix rule reading preloaded relationships
 * - `/permissions`               → the panel (Relationships view, ReBAC playground) + HTTP API
 */
import { Hono } from "hono";
import { createPermissions, type PermissionsStorage } from "@xtandard/permissions";
import { permissionsPanel, requireRelation } from "@xtandard/permissions/hono";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { demoAuth, DEMO_USERS } from "../../shared/users.ts";
import { catalog } from "./catalog.ts";

/** The seeded tuples: `object#relation@subject`. */
export const TUPLES = [
  ["team:writers", "member", "user:usr_bruno"],
  ["team:writers", "member", "user:usr_chen"],
  ["team:writers", "member", "team:interns#member"],
  ["team:interns", "member", "user:usr_emil"],
  ["folder:handbook", "owner", "user:usr_ada"],
  ["folder:handbook", "viewer", "team:writers#member"],
  ["folder:policies", "parent", "folder:handbook"],
  ["doc:travel", "parent", "folder:policies"],
  ["doc:travel", "blocked", "user:usr_emil"],
  ["doc:roadmap", "owner", "user:usr_dana"],
  ["doc:press", "viewer", "user:*"],
] as const;

const docRef = (c: { req: { param(name: string): string | undefined } }) =>
  `doc:${c.req.param("id") ?? ""}`;

/** Build the app over `storage` (default: in memory) and seed the tuples. */
export async function createApp(options: { storage?: PermissionsStorage } = {}) {
  const perms = createPermissions({ catalog, storage: options.storage ?? createMemoryStorage() });
  for (const user of DEMO_USERS) {
    await perms.upsertSubject({ id: user.id, name: user.name, email: user.email });
  }
  for (const [object, relation, subject] of TUPLES) {
    await perms.writeRelationship({ object, relation, subject, actor: "usr_ada" });
  }

  const app = new Hono();
  const caller = async (request: Request) => (await demoAuth.getSubject(request))?.id ?? null;

  app.route(
    "/permissions",
    permissionsPanel({ permissions: perms, provider: demoAuth, basePath: "/permissions" }),
  );

  // Filtering a list: every doc the caller may read, walked from the caller's tuples.
  app.get("/api/docs", async (c) => {
    const id = await caller(c.req.raw);
    if (!id) return c.json({ error: "sign in" }, 401);
    return c.json({
      docs: await perms.listObjects({ subject: `user:${id}`, relation: "reader", type: "doc" }),
    });
  });

  app.get("/api/docs/:id", requireRelation(perms, "reader", docRef, { provider: demoAuth }), (c) =>
    c.json({ doc: c.var.relation.object, path: c.var.relation.path }),
  );

  app.put("/api/docs/:id", requireRelation(perms, "editor", docRef, { provider: demoAuth }), (c) =>
    c.json({ saved: c.var.relation.object }),
  );

  // Owners share: a new viewer tuple, recorded with the owner as actor (history, hooks, bridges).
  app.post(
    "/api/docs/:id/share",
    requireRelation(perms, "owner", docRef, { provider: demoAuth }),
    async (c) => {
      const { user } = await c.req.json<{ user: string }>();
      const result = await perms.writeRelationship({
        object: c.var.relation.object,
        relation: "viewer",
        subject: `user:${user}`,
        actor: c.var.relation.subject!.slice("user:".length),
        reason: "shared by the owner",
      });
      return c.json(result, result.created ? 201 : 200);
    },
  );

  // A permix rule that consults relationships: preload them, then the rule checks synchronously.
  app.delete("/api/docs/:id", async (c) => {
    const subject = await demoAuth.getSubject(c.req.raw);
    const doc = { id: c.req.param("id") };
    const rebac = await perms.loadRelations([`doc:${doc.id}`]);
    const decision = await perms.check(subject, "doc.delete", doc, { ctx: { rebac } });
    return decision.allowed ? c.json({ deleted: doc.id }) : c.json(decision, 403);
  });

  return { app, perms };
}
