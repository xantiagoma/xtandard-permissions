// CATALOG "asyncRule": the escape hatch for a rule that must do I/O.
import { createPermissions, definePermissions } from "@xtandard/permissions";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";

interface Doc {
  id: string;
  ownerId: string;
}
declare const db: { isCollaborator(userId: string, docId: string): Promise<boolean> };

const catalog = definePermissions<{ doc: [{ name: "edit"; type: Doc; required: true }] }>()({
  roles: ["guest", "member"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: [],
  rules: {
    guest: () => ({ doc: { edit: () => false } }),
    member: ({ user }, { asyncRule }) => ({
      doc: {
        // Evaluated by the engine's check() / can() / ability.checkAsync() only.
        edit: asyncRule(
          async (doc: Doc) =>
            doc.ownerId === user!.id || (await db.isCollaborator(user!.id, doc.id)),
        ),
      },
    }),
  },
});

const perms = createPermissions({ catalog, storage: createMemoryStorage() });
const doc: Doc = { id: "d1", ownerId: "user_2" };

await perms.can("user_1", "doc.edit", doc); // awaits the rule
const ability = await perms.ability("user_1");
await ability.checkAsync("doc.edit", doc); // awaits the rule too
ability.can("doc.edit", doc); // throws AsyncRuleError: the synchronous ability never awaits
