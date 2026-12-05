// AUTH "Who owns roles" / CATALOG "Role resolution": roleSource and lookupSubject (ADR 0014).
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { createPermissions, externalRoles } from "@xtandard/permissions";
import { permissions as permissionsPlugin } from "@xtandard/permissions/better-auth";
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
import { jwtProvider } from "@xtandard/permissions/auth/jwt";
import { sessionProvider } from "@xtandard/permissions/auth/session";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { permissions } from "./permissions.ts";

// better-auth owns roles (admin plugin): the engine reads them, the panel can't change them.
// The engine comes first (the server plugin takes it), so the lookup is wired lazily.
export const perms = createPermissions({
  catalog: permissions,
  storage: createMemoryStorage(),
  roleSource: "external",
  lookupSubject: (id) => provider.lookupSubject(id),
});
export const auth = betterAuth({
  emailAndPassword: { enabled: true },
  plugins: [admin(), permissionsPlugin({ engine: perms, mapRole: { user: "member" } })],
});
export const provider = betterAuthProvider(auth, { mapRole: { user: "member" } });

// A check by id sees the provider's role, and says where it came from.
const decision = await perms.check("user_1", "billing.refund");
decision.role; // "admin" when better-auth's user.role is "admin"
decision.roleSource; // "provider" | "default"

// When the provider exists first, one line does it:
createPermissions({
  catalog: permissions,
  storage: createMemoryStorage(),
  ...externalRoles(provider),
});

// Session and JWT providers can't look users up by themselves: pass `lookup`.
declare const db: {
  user: { find(id: string): Promise<{ id: string; role: string; email: string } | null> };
};
declare const getSession: (
  request: Request,
) => Promise<{ user: { id: string; role: string } } | null>;
export const fromSession = sessionProvider({
  getSession,
  map: ({ user }) => ({ id: user.id, role: user.role }),
  lookup: (id) => db.user.find(id),
});
export const fromJwt = jwtProvider({
  secret: process.env.JWT_SECRET!,
  lookup: (id) => db.user.find(id),
});

// Stored mode (the default) uses the lookup too: a stored role still wins over it.
export const storedFirst = createPermissions({
  catalog: permissions,
  storage: createMemoryStorage(),
  lookupSubject: fromSession.lookupSubject,
});
const view = await storedFirst.getSubject("user_1");
view.effectiveRole; // the stored role, else the provider's, else "member"
view.roleSource; // "stored" | "provider" | "default"
