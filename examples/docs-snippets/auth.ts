// AUTH: the provider contract and the bundled providers.
import { toKitAuth, type PermissionsAuthProvider } from "@xtandard/permissions";
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
import { jwtProvider } from "@xtandard/permissions/auth/jwt";
import { sessionProvider } from "@xtandard/permissions/auth/session";
import { perms } from "./quickstart.ts";
import { auth } from "./better-auth.ts";

// better-auth: the admin plugin's `user.role` ("user" renamed to the catalog's "member").
export const fromBetterAuth = betterAuthProvider(auth, { mapRole: { user: "member" } });

// better-auth organizations: the caller's role in the active organization.
export const fromOrganization = betterAuthProvider(auth, {
  roleSource: "organization",
  mapRole: { owner: "admin" },
});

// Any session library: load the session, map it to a subject.
declare const getSession: (
  request: Request,
) => Promise<{ user: { id: string; role: string; email: string } } | null>;
export const fromSession = sessionProvider({
  getSession,
  map: ({ user }) => ({ id: user.id, role: user.role, email: user.email }),
});

// JWTs: your own HS256 tokens, or an identity provider's key set.
export const fromOwnJwt = jwtProvider({
  secret: process.env.JWT_SECRET!,
  issuer: "my-app",
  cookie: "token",
});
export const fromIdp = jwtProvider({
  jwks: "https://idp.example.com/.well-known/jwks.json",
  issuer: "https://idp.example.com/",
  audience: "my-api",
  roleClaim: "https://my-app.example.com/roles",
});

// Your own.
declare const myAuth: {
  userFromRequest(request: Request): Promise<{ id: string; roles: string[]; email: string } | null>;
};
export const custom: PermissionsAuthProvider = {
  async getSubject(request) {
    const user = await myAuth.userFromRequest(request);
    return user ? { id: user.id, role: user.roles, email: user.email } : null;
  },
  canManage: (subject) => subject.role === "admin" || subject.attributes?.["staff"] === true,
};

// The kit's auth + authorization pair, for panels and routers built on @xtandard/kit.
export const kit = toKitAuth(fromBetterAuth, perms, {
  canRead: (subject) => subject.role === "editor" || subject.role === "admin",
});
const subject = await kit.subject(new Request("https://app.example.com/"));
subject?.role; // the effective role
