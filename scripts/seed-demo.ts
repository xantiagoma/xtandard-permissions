/**
 * The demo dataset (`bun run demo`, the e2e server, the screenshots): an
 * in-memory engine over the demo catalog with a dozen subjects, stored roles,
 * grants (some temporary, one expired) and a few weeks of history. The clock is
 * moved back while seeding so the history reads like real use.
 *
 * @module
 */

import { createPermissions } from "../src/engine.ts";
import { createMemoryStorage } from "../src/storage/memory.ts";
import { demoCatalog } from "./demo-catalog.ts";

const DAY = 86_400_000;
const HOUR = 3_600_000;

interface SeedSubject {
  id: string;
  name: string;
  email: string;
  role?: "member" | "editor" | "admin";
}

/** Fictional people (example.com addresses). */
export const DEMO_SUBJECTS: SeedSubject[] = [
  { id: "usr_ada", name: "Ada Quinn", email: "ada@example.com", role: "admin" },
  { id: "usr_bruno", name: "Bruno Silva", email: "bruno@example.com", role: "editor" },
  { id: "usr_chen", name: "Chen Wei", email: "chen@example.com", role: "editor" },
  { id: "usr_dana", name: "Dana Okafor", email: "dana@example.com" },
  { id: "usr_emil", name: "Emil Novak", email: "emil@example.com" },
  { id: "usr_farah", name: "Farah Haddad", email: "farah@example.com" },
  { id: "usr_gus", name: "Gus Lindqvist", email: "gus@example.com", role: "member" },
  { id: "usr_hana", name: "Hana Sato", email: "hana@example.com" },
  { id: "usr_ivan", name: "Ivan Petrov", email: "ivan@example.com" },
  { id: "usr_jo", name: "Jo Martínez", email: "jo@example.com", role: "editor" },
];

/** Build the seeded demo engine. `now` defaults to the real clock. */
export async function createDemoEngine(options: { now?: () => number } = {}) {
  const realNow = options.now ?? Date.now;
  let offset = 0;
  const perms = createPermissions({
    catalog: demoCatalog,
    storage: createMemoryStorage(),
    now: () => realNow() + offset,
    cache: false,
  });
  /** Run `fn` as if it were `daysAgo` days (and `hours`) in the past. */
  const at = async (daysAgo: number, fn: () => Promise<unknown>, hours = 0) => {
    offset = -(daysAgo * DAY) + hours * HOUR;
    try {
      await fn();
    } finally {
      offset = 0;
    }
  };
  const admin = "usr_ada";

  for (const s of DEMO_SUBJECTS) {
    await at(40, () => perms.upsertSubject({ id: s.id, name: s.name, email: s.email }));
  }
  await at(39, () =>
    perms.setRole({ subject: "usr_ada", role: "admin", actor: null, reason: "Workspace owner" }),
  );
  await at(30, () =>
    perms.setRole({
      subject: "usr_bruno",
      role: "editor",
      actor: admin,
      reason: "Joined the editorial team",
    }),
  );
  await at(28, () =>
    perms.setRole({
      subject: "usr_chen",
      role: "editor",
      actor: admin,
      reason: "Joined the editorial team",
    }),
  );
  await at(21, () =>
    perms.setRole({
      subject: "usr_gus",
      role: "editor",
      actor: admin,
      reason: "Covering the holidays",
    }),
  );
  await at(7, () =>
    perms.setRole({
      subject: "usr_gus",
      role: "member",
      actor: admin,
      reason: "Back to normal duties",
    }),
  );
  await at(5, () =>
    perms.setRole({ subject: "usr_jo", role: "editor", actor: "usr_ada", reason: "Promoted" }),
  );

  await at(26, () =>
    perms.grant({
      subject: "usr_dana",
      permission: "post:moderate",
      actor: admin,
      reason: "Community moderator",
    }),
  );
  await at(25, () =>
    perms.grant({
      subject: "usr_emil",
      permission: "billing:refund",
      actor: admin,
      reason: "Support lead",
    }),
  );
  await at(25, () =>
    perms.grant({
      subject: "usr_emil",
      permission: "reports:export",
      actor: admin,
      reason: "Monthly support report",
    }),
  );
  await at(20, () =>
    perms.grant({
      subject: "usr_farah",
      permission: "beta:access",
      actor: admin,
      reason: "Beta tester",
    }),
  );
  await at(18, () =>
    perms.grant({
      subject: "usr_hana",
      permission: "beta:access",
      actor: admin,
      reason: "Beta tester",
    }),
  );
  await at(14, () =>
    perms.grant({
      subject: "usr_chen",
      permission: "post:moderate",
      actor: admin,
      reason: "Night-shift moderation",
    }),
  );
  await at(12, () =>
    perms.grant({
      subject: "usr_ivan",
      permission: "reports:export",
      actor: "usr_bruno",
      reason: "Quarterly review",
    }),
  );
  await at(10, () =>
    perms.grant({
      subject: "usr_hana",
      permission: "post:moderate",
      actor: admin,
      reason: "Moderation backlog",
    }),
  );
  await at(3, () =>
    perms.revoke({
      subject: "usr_hana",
      permission: "post:moderate",
      actor: admin,
      reason: "Backlog cleared",
    }),
  );
  // Temporary access: one that ran out last week, one that ends in a few days.
  await at(12, () =>
    perms.grant({
      subject: "usr_farah",
      permission: "billing:refund",
      actor: admin,
      reason: "Refund campaign",
      expiresAt: new Date(realNow() - 5 * DAY).toISOString(),
    }),
  );
  await at(2, () =>
    perms.grant({
      subject: "usr_gus",
      permission: "billing:refund",
      actor: "usr_emil",
      reason: "Support escalation #4521",
      expiresAt: new Date(realNow() + 5 * DAY).toISOString(),
    }),
  );
  await at(
    1,
    () =>
      perms.grant({
        subject: "usr_dana",
        permission: "beta:access",
        actor: admin,
        reason: "Asked to try the new editor",
      }),
    3,
  );

  // Relationships (ReBAC): a team, a folder tree, documents, a public link and a block list.
  const relate = (
    daysAgo: number,
    object: string,
    relation: string,
    subject: string,
    reason?: string,
  ) =>
    at(daysAgo, () =>
      perms.writeRelationship({
        object,
        relation,
        subject,
        actor: admin,
        ...(reason ? { reason } : {}),
      }),
    );
  await relate(35, "team:editorial", "member", "user:usr_bruno", "Editorial team");
  await relate(35, "team:editorial", "member", "user:usr_chen", "Editorial team");
  await relate(34, "team:editorial", "member", "team:interns#member", "Interns help the editors");
  await relate(34, "team:interns", "member", "user:usr_jo");
  await relate(33, "folder:handbook", "owner", "user:usr_ada", "Company handbook");
  await relate(33, "folder:handbook", "viewer", "team:editorial#member");
  await relate(32, "folder:policies", "parent", "folder:handbook");
  await relate(32, "doc:travel-policy", "parent", "folder:policies");
  await relate(31, "doc:launch-plan", "editor", "user:usr_dana", "Launch owner");
  await relate(31, "doc:press-kit", "viewer", "user:*", "Public link");
  await relate(9, "doc:travel-policy", "blocked", "user:usr_jo", "Draft under legal review");

  return { perms, catalog: demoCatalog };
}
