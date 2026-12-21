// AUTH: reuse the principal your framework already resolved (kit adapters pass its context).
import type { Principal } from "@xtandard/permissions";
import { delegatedAuth } from "@xtandard/permissions/auth/delegated";
import { rolesAuthorization } from "@xtandard/permissions/authorization/roles";
import * as elysia from "@xtandard/permissions/elysia";
import * as express from "@xtandard/permissions/express";
import * as hono from "@xtandard/permissions/hono";
import { Elysia } from "elysia";
import type { Request as ExpressRequest } from "express";
import { Hono, type Context } from "hono";
import { perms } from "./quickstart.ts";

declare function sessionUser(cookie: string | undefined): Promise<Principal | null>;
const authorization = rolesAuthorization(); // principal.roles: viewer / manager / admin

// Elysia: derive the user once, on the app, before the permissions plugin.
new Elysia()
  .derive(async ({ headers }) => ({ user: await sessionUser(headers.cookie) }))
  .use(
    elysia.permissionsElysia({
      permissions: perms,
      prefix: "/permissions",
      auth: delegatedAuth<{ user: Principal | null }>({
        authenticate: (_request, ctx) => ctx?.user ?? null,
      }),
      authorization,
    }),
  );

// Hono: a middleware sets it; the panel reads `c.get("user")`.
type Env = { Variables: { user: Principal | null } };
const honoApp = new Hono<Env>();
honoApp.use(async (c, next) => {
  c.set("user", await sessionUser(c.req.header("cookie")));
  await next();
});
honoApp.route(
  "/permissions",
  hono.permissionsPanel({
    permissions: perms,
    basePath: "/permissions",
    auth: delegatedAuth<Context<Env>>({ authenticate: (_request, c) => c?.get("user") ?? null }),
    authorization,
  }),
);

// Express: passport's `req.user`, or `res.locals`.
export const expressPanel = express.permissionsPanel({
  permissions: perms,
  basePath: "/permissions",
  auth: delegatedAuth<ExpressRequest & { user?: Principal }>({
    authenticate: (_request, req) => req?.user ?? req?.res?.locals.user ?? null,
  }),
  authorization,
});
