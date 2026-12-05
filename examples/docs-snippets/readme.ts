// README "Quick start", "Checks", "Auth providers", "better-auth plugin".
import { betterAuth } from "better-auth";
import { createAuthClient } from "better-auth/client";
import { admin } from "better-auth/plugins";
import { createPermissions } from "@xtandard/permissions";
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
import { jwtProvider } from "@xtandard/permissions/auth/jwt";
import { sessionProvider } from "@xtandard/permissions/auth/session";
import { permissions as permissionsPlugin } from "@xtandard/permissions/better-auth";
import { permissionsClient } from "@xtandard/permissions/better-auth/client";
import { definePermissions } from "@xtandard/permissions/catalog";
import { createPostgresStorage } from "@xtandard/permissions/storage/postgres";
import { Pool } from "pg";

export interface Post {
  id: string;
  authorId: string;
}

export const permissions = definePermissions<{
  post: ["read", { name: "publish"; type: Post; required: true }];
}>()({
  roles: ["guest", "member", "editor", "admin"], // least → most privileged
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["post:moderate"], // what an admin can grant one user
  rules: {
    guest: () => ({ post: { read: true, publish: () => false } }),
    member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => ({
      post: {
        read: true,
        publish: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () =>
          hasPermission(permissions, "post:moderate"),
        ),
      },
    }),
    editor: () => ({ post: { read: true, publish: () => true } }),
    admin: () => ({ post: { read: true, publish: () => true } }),
  },
});

export const perms = createPermissions({
  catalog: permissions,
  storage: createPostgresStorage({
    client: new Pool({ connectionString: process.env.DATABASE_URL }),
  }),
});

await perms.grant({
  subject: "user_1",
  permission: "post:moderate",
  actor: "admin_1",
  reason: "On call",
});

declare const session: { user: { id: string; role: string } };
declare const post: Post;
declare const posts: Post[];

export async function handler(): Promise<Response> {
  const decision = await perms.check(
    { id: session.user.id, role: session.user.role },
    "post.publish",
    post,
  );
  if (!decision.allowed) return Response.json({ reason: decision.reason }, { status: 403 });
  return new Response("ok");
}

// Checks
const subject = { id: session.user.id, role: session.user.role };
await perms.can(subject, "post.publish", post);
await perms.check(subject, "post.publish", post);
const ability = await perms.ability(subject);
const publishable = posts.filter((p) => ability.can("post.publish", p));
void publishable;

// Auth providers
declare const getSession: (
  request: Request,
) => Promise<{ user: { id: string; role: string } } | null>;
export const auth = betterAuth({
  plugins: [admin(), permissionsPlugin({ engine: perms, mapRole: { user: "member" } })],
});
betterAuthProvider(auth, { mapRole: { user: "member" } });
sessionProvider({ getSession, map: (s) => ({ id: s.user.id, role: s.user.role }) });
jwtProvider({ jwks: "https://idp.example.com/.well-known/jwks.json", audience: "my-api" });

// better-auth client
createAuthClient({ plugins: [permissionsClient<typeof perms>()] });
