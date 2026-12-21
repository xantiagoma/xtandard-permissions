// HTTP_API: the panel handler, three ways to plug auth in.
import { createFetchHandler } from "@xtandard/permissions";
import { basicAuth, hashPassword } from "@xtandard/permissions/auth/basic";
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
import { rolesAuthorization } from "@xtandard/permissions/authorization/roles";
import { auth } from "./better-auth.ts";
import { perms } from "./quickstart.ts";

// 1. Your auth library decides who is calling; the catalog's managerRoles decide who manages.
const panel = createFetchHandler({
  permissions: perms,
  provider: betterAuthProvider(auth, { mapRole: { user: "member" } }),
  basePath: "/permissions",
});
Bun.serve({ port: 3000, fetch: panel.fetch });

// 2. Operator accounts (HTTP Basic) with panel roles: viewer, manager, admin.
export const ops = createFetchHandler({
  permissions: perms,
  basePath: "/permissions",
  auth: basicAuth({
    users: [{ username: "ops", passwordHash: await hashPassword("s3cret"), roles: ["manager"] }],
  }),
  authorization: rolesAuthorization(),
});

// 3. Nothing: anonymous and allow-all — local development only.
export const local = createFetchHandler({ permissions: perms });

panel.openapi(); // the OpenAPI 3.1 document (also GET /permissions/api/openapi.json)

// CSRF: on by default. Trust an origin that embeds the panel, or let `cors` trust it.
export const embedded = createFetchHandler({
  permissions: perms,
  basePath: "/permissions",
  csrf: { allowedOrigins: ["https://app.example.com"] }, // or (origin) => boolean
});
export const crossOrigin = createFetchHandler({
  permissions: perms,
  basePath: "/permissions",
  cors: { origin: ["https://app.example.com"], credentials: true }, // also trusted by the check
});
