// AUTHORIZATION: the panel's actions, role policies, delegated decisions, and other panels.
import { delegatedAuthorization } from "@xtandard/permissions/authorization/delegated";
import { permissionsAuthorization } from "@xtandard/permissions/authorization/permissions";
import { DEFAULT_ROLE_POLICY, rolesAuthorization } from "@xtandard/permissions/authorization/roles";
import { createPermissions, definePermissions } from "@xtandard/permissions";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { perms } from "./quickstart.ts";

rolesAuthorization(); // viewer / manager / admin (DEFAULT_ROLE_POLICY)
rolesAuthorization({
  policy: { ...DEFAULT_ROLE_POLICY, support: ["subjects:read", "grants:read", "grants:write"] },
});

// Support staff may read everything but only grant on their own team's subjects.
delegatedAuthorization({
  authorize: ({ principal, action, resource }) =>
    action !== "grants:write" ||
    ("subject" in resource && resource.subject?.startsWith(`${principal?.id}-team-`) === true),
});

// Another xtandard panel (here: webhooks) authorized by a catalog that has the paths.
const catalog = definePermissions<{ webhooks: ["read", "manage"] }>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["webhooks:manage"],
  rules: {
    guest: () => ({ webhooks: { read: false, manage: false } }),
    member: ({ permissions }, { hasPermission }) => ({
      webhooks: { read: true, manage: hasPermission(permissions, "webhooks:manage") },
    }),
    admin: () => ({ webhooks: { read: true, manage: true } }),
  },
});
const appPerms = createPermissions({ catalog, storage: createMemoryStorage() });

type WebhooksAction = "endpoint:read" | "endpoint:write";
export const webhooksAuthorization = permissionsAuthorization<WebhooksAction>(appPerms, {
  "endpoint:read": "webhooks.read",
  "endpoint:write": "webhooks.manage",
});

// AUTHORIZATION "With your auth library": toKitAuth pair, or provider + providerOptions.
import { createFetchHandler, toKitAuth } from "@xtandard/permissions";
import { fromBetterAuth } from "./auth.ts";
const canRead = (subject: { role: string }) =>
  subject.role === "editor" || subject.role === "admin";
const kit = toKitAuth(fromBetterAuth, perms, { canRead });
createFetchHandler({ permissions: perms, auth: kit.auth, authorization: kit.authorization });
createFetchHandler({ permissions: perms, provider: fromBetterAuth, providerOptions: { canRead } });
