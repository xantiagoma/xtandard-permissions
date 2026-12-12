/**
 * An app that also uses `@xtandard/lib` itself (any 0.x from 0.9): its own policy helpers and types
 * inside a permissions catalog. CI runs this against the newest lib too (`lib-latest` job), so a lib
 * release that breaks the catalog types shows up here before an app hits it.
 */

import { asyncRule, type AsyncRule, type RuleHelpers } from "@xtandard/lib/policy/permix";
import { createPermissions, definePermissions } from "@xtandard/permissions";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";

interface Doc {
  id: string;
  ownerId: string;
}
declare const db: { isCollaborator(userId: string, docId: string): Promise<boolean> };

// A rule built with the app's own lib import, outside the catalog.
const collaborator = (userId: string): AsyncRule<Doc> =>
  asyncRule(
    async (doc: Doc) => doc.ownerId === userId || (await db.isCollaborator(userId, doc.id)),
  );

// A helper typed with the app's own RuleHelpers.
const always = <P extends string>(helpers: RuleHelpers<P>) => helpers.or(() => true);

const catalog = definePermissions<{
  doc: ["read", { name: "edit"; type: Doc; required: true }];
}>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["doc:moderate"],
  rules: {
    guest: () => ({ doc: { read: true, edit: () => false } }),
    member: ({ user }) => ({ doc: { read: true, edit: collaborator(user!.id) } }),
    admin: (_ctx, helpers) => ({ doc: { read: true, edit: always(helpers) } }),
  },
});

export const perms = createPermissions({ catalog, storage: createMemoryStorage() });
export const allowed: Promise<boolean> = perms.can("user_1", "doc.edit", {
  id: "d1",
  ownerId: "u",
});
// @ts-expect-error: the catalog's paths survive (a typo is a type error).
void perms.can("user_1", "doc.edt");
