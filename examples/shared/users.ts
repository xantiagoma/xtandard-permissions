/**
 * The demo world on the server side: a stand-in session provider and the seed
 * (subject records, one stored role, two grants) over the shared data
 * (data.ts, re-exported here).
 *
 * | User        | Auth-library role | Stored here     | Grants           |
 * | ----------- | ----------------- | --------------- | ---------------- |
 * | `usr_ada`   | admin             | —               | —                |
 * | `usr_bruno` | member            | role **editor** | —                |
 * | `usr_chen`  | member            | —               | —                |
 * | `usr_dana`  | member            | —               | `post:moderate`  |
 * | `usr_emil`  | member            | —               | `billing:refund` |
 *
 * A stored role (set in the panel or with `perms.setRole`) wins over the auth
 * library's, so Bruno checks as an editor.
 */
import type { CtxOf, DefinitionOf, PermissionOf, Permissions, RoleOf } from "@xtandard/permissions";
import { sessionProvider } from "@xtandard/permissions/auth/session";
import type { Catalog } from "./catalog.ts";
import { DEMO_USERS, USER_COOKIE, USER_HEADER, type DemoUser } from "./data.ts";

export * from "./data.ts";

/** Who is signed in: the `x-user-id` header, else the `demo_user` cookie. */
function signedInUser(request: Request): DemoUser | null {
  let id = request.headers.get(USER_HEADER);
  if (!id) {
    for (const part of (request.headers.get("cookie") ?? "").split(";")) {
      const [name, value] = part.trim().split("=");
      if (name === USER_COOKIE && value) id = decodeURIComponent(value);
    }
  }
  return DEMO_USERS.find((u) => u.id === id) ?? null;
}

/**
 * The examples' **auth provider**: a stand-in for your session library that
 * reads the signed-in user from a header (or a cookie, for the demo pages).
 * Swap it for `betterAuthProvider`, `jwtProvider` or your own `sessionProvider`
 * — see the `better-auth/` and `jwt/` examples.
 */
export const demoAuth = sessionProvider<DemoUser>({
  getSession: signedInUser,
  map: (user) => ({ id: user.id, role: user.role, name: user.name, email: user.email }),
});

/** Request headers signing in as `userId` (for the demos). */
export const as = (userId: string) => ({ headers: { [USER_HEADER]: userId } });

/** An engine over the shared catalog (what `createPermissions({ catalog, … })` returns). */
export type DemoPermissions = Permissions<
  DefinitionOf<Catalog>,
  RoleOf<Catalog>,
  PermissionOf<Catalog>,
  CtxOf<Catalog>
>;

/**
 * Seed the demo state: subject records (names in the panel), Bruno's stored
 * role and the two grants. Idempotent — `grant()` returns the existing grant
 * and `setRole()` reports `changed: false` the second time.
 */
export async function seedDemo(perms: DemoPermissions): Promise<void> {
  for (const user of DEMO_USERS) {
    await perms.upsertSubject({ id: user.id, name: user.name, email: user.email });
  }
  await perms.setRole({
    subject: "usr_bruno",
    role: "editor",
    actor: "usr_ada",
    reason: "Joined the editorial team",
  });
  await perms.grant({
    subject: "usr_dana",
    permission: "post:moderate",
    actor: "usr_ada",
    reason: "Community moderator",
  });
  await perms.grant({
    subject: "usr_emil",
    permission: "billing:refund",
    actor: "usr_ada",
    reason: "Support lead",
  });
}
