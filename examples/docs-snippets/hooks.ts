// HOOKS: veto writes before they commit, react after.
import { createPermissions, HookDeniedError, type PermissionsHooks } from "@xtandard/permissions";
import { createLogHook } from "@xtandard/permissions/hooks/log";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { permissions } from "./permissions.ts";

declare const notify: (subject: string, message: string) => Promise<void>;

const policy: PermissionsHooks = {
  before(event) {
    // Nobody grants themselves anything.
    if (event.type === "grant.create" && event.actor?.id === event.subject) {
      throw new HookDeniedError("You can't grant yourself a permission.");
    }
    // Refunds are granted temporarily only.
    if (
      event.type === "grant.create" &&
      event.grant.permission === "billing:refund" &&
      !event.grant.expiresAt
    ) {
      throw new HookDeniedError("billing:refund needs an expiry.", { status: 422 });
    }
  },
  async after(event) {
    if (event.type === "grant.created") {
      await notify(event.subject, `You can now ${event.grant.permission}.`);
    }
  },
};

export const perms = createPermissions({
  catalog: permissions,
  storage: createMemoryStorage(),
  hooks: [policy, createLogHook({ json: true })],
  onHookError: (error, event) => console.error("after hook failed", event.type, error),
});
