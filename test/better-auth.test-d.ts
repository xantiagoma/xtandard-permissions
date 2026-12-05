import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAuthClient } from "better-auth/client";
import { describe, expectTypeOf, it } from "vitest";
import { betterAuthProvider, type BetterAuthLike } from "../src/auth-provider/better-auth.ts";
import { permissionsClient } from "../src/better-auth/client.ts";
import { permissions } from "../src/better-auth/server.ts";
import type { CheckResult, Grant, PermissionsSnapshot } from "../src/schema.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog } from "./fixtures.ts";

const { perms } = createTestPermissions({ catalog });
const auth = betterAuth({
  database: memoryAdapter({}),
  plugins: [permissions({ engine: perms })],
});
const client = createAuthClient({ plugins: [permissionsClient<typeof perms>()] });

type Role = "guest" | "member" | "editor" | "admin";
type Permission = "post:moderate" | "billing:refund";

describe("better-auth plugin types", () => {
  it("a real betterAuth() instance satisfies the provider's structural type", () => {
    expectTypeOf(auth).toExtend<BetterAuthLike>();
    betterAuthProvider(auth);
  });

  it("server API methods are typed from the endpoints", async () => {
    const headers = new Headers();
    const me = await auth.api.getPermissions({ headers });
    expectTypeOf(me).toExtend<{
      canManage: boolean;
      snapshot: PermissionsSnapshot<Role, Permission>;
    }>();
    const check = await auth.api.checkPermission({ headers, body: { path: "post.read" } });
    expectTypeOf(check).toEqualTypeOf<CheckResult<Role, Permission>>();
  });

  it("the client plugin infers the server plugin's routes and catalog types", async () => {
    const me = await client.permissions.me();
    expectTypeOf(me.data).toExtend<{
      canManage: boolean;
      snapshot: PermissionsSnapshot<Role, Permission>;
    } | null>();

    const check = await client.permissions.check({ path: "post.publish" });
    expectTypeOf(check.data).toEqualTypeOf<CheckResult<Role, Permission> | null>();

    const granted = await client.permissions.grant({ subject: "u1", permission: "post:moderate" });
    expectTypeOf(granted.data).toExtend<{ grant: Grant<Permission>; created: boolean } | null>();

    const list = await client.permissions.list({ query: { subject: "u1" } });
    expectTypeOf(list.data).toExtend<{ grants: Grant<Permission>[] } | null>();

    expectTypeOf(client.permissions.revoke).toBeFunction();
    expectTypeOf(client.permissions.history).toBeFunction();
  });

  it("bodies are typed: path and subject are required strings", () => {
    // @ts-expect-error path is required
    void client.permissions.check({});
    // @ts-expect-error permission is required
    void client.permissions.grant({ subject: "u1" });
  });
});
