// AUTH "better-auth": the server plugin.
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { permissions as permissionsPlugin } from "@xtandard/permissions/better-auth";
import { perms } from "./quickstart.ts";

export const auth = betterAuth({
  emailAndPassword: { enabled: true },
  plugins: [
    admin(), // optional: gives users a `role` ("user" by default, "admin", or "admin,user")
    permissionsPlugin({ engine: perms, mapRole: { user: "member" } }),
  ],
});

declare const headers: Headers;
const me = await auth.api.getPermissions({ headers });
me.snapshot.permissions; // ("post:moderate" | "billing:refund")[]
await auth.api.grantPermission({
  headers,
  body: { subject: "user_1", permission: "post:moderate", reason: "on call" },
});
