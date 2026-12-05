// AUTH "better-auth": the client plugin.
import { createAuthClient } from "better-auth/client";
import { permissionsClient } from "@xtandard/permissions/better-auth/client";
import type { perms } from "./quickstart.ts";

export const authClient = createAuthClient({ plugins: [permissionsClient<typeof perms>()] });

const { data } = await authClient.permissions.check({ path: "post.publish" });
data?.allowed;
await authClient.permissions.grant({ subject: "user_1", permission: "post:moderate" });
const { data: mine } = await authClient.permissions.list({ query: { subject: "user_1" } });
void mine;

// REACT "Snapshots": the caller's snapshot from the client.
const { data: me } = await authClient.permissions.me();
me?.snapshot.permissions;
