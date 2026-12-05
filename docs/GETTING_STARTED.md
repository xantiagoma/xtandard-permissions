# Getting started

From nothing to a typed catalog, persistent grants and checks with reasons in about ten minutes.
Every snippet on this page compiles: they live in
[`examples/docs-snippets/`](../examples/docs-snippets/) and `bun run typecheck` checks them.

## 1. Install

```sh
bun add @xtandard/permissions   # or npm i / pnpm add
bun add permix                   # the rules engine (a peer dependency)
```

Optional peers are only needed for the subpath that uses them: `redis`, `pg`, `drizzle-orm`,
`mongodb`, `@libsql/client`, `unstorage` for storage drivers; `better-auth` for the better-auth
plugin; `jose` for JWT auth.

## 2. Declare the catalog

The catalog is code: roles, the permissions an admin can assign to one subject, and per-role rules.
Import it on the server, in the browser and in the admin panel — `@xtandard/permissions/catalog`
depends only on the rules engine.

```ts
// permissions.ts
import { definePermissions } from "@xtandard/permissions/catalog";

export interface Post {
  id: string;
  authorId: string;
  status: "draft" | "published";
}

export type Definition = {
  post: [
    "read",
    { name: "publish"; type: Post; required: true },
    { name: "delete"; type: Post; required: true },
  ];
  billing: ["refund"];
};

export const permissions = definePermissions<Definition>()({
  roles: ["guest", "member", "editor", "admin"], // least → most privileged
  guestRole: "guest", // no session
  defaultRole: "member", // signed in, role missing or unknown
  managerRoles: ["admin"], // who may grant, revoke and set roles
  assignable: ["post:moderate", "billing:refund"], // what an admin can grant one subject
  labels: {
    roles: { admin: "Administrator" },
    permissions: {
      "post:moderate": { label: "Moderate posts", description: "Publish anyone's post" },
    },
  },
  rules: {
    guest: () => ({
      post: { read: true, publish: () => false, delete: () => false },
      billing: { refund: false },
    }),
    member: ({ user, permissions }, { or, fieldEquals, hasPermission }) => ({
      post: {
        read: true,
        // Your own posts, or anyone's with the `post:moderate` grant.
        publish: or<Post>(fieldEquals(user!.id, { field: "authorId" }), () =>
          hasPermission(permissions, "post:moderate"),
        ),
        delete: fieldEquals<Post, "authorId">(user!.id, { field: "authorId" }),
      },
      billing: { refund: hasPermission(permissions, "billing:refund") },
    }),
    editor: () => ({
      post: { read: true, publish: () => true, delete: () => false },
      billing: { refund: false },
    }),
    admin: () => ({
      post: { read: true, publish: () => true, delete: () => true },
      billing: { refund: true },
    }),
  },
});
```

Two kinds of names, on purpose:

- **Paths** (`post.publish`) are what code checks. They come from the permix `Definition`.
- **Assignable permissions** (`post:moderate`) are what an admin grants to one subject. A rule reads
  them with `hasPermission(permissions, "post:moderate")`. A grant does nothing until a rule reads it
  — unless you turn on [`directGrants`](./CATALOG.md#direct-grants).

The full reference is in [CATALOG.md](./CATALOG.md).

## 3. Create the engine

```ts
import { createPermissions } from "@xtandard/permissions";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { permissions } from "./permissions";

export const perms = createPermissions({ catalog: permissions, storage: createMemoryStorage() });
```

Memory storage is for tests and demos. In production pick a driver — Postgres, Redis, Drizzle,
MongoDB, SQLite, libSQL, unstorage, Cloudflare KV or files ([STORAGE.md](./STORAGE.md)):

```ts
import { createPostgresStorage } from "@xtandard/permissions/storage/postgres";
import { Pool } from "pg";

const storage = createPostgresStorage({
  client: new Pool({ connectionString: process.env.DATABASE_URL }),
});
```

## 4. Grant and check

```ts
const post: Post = { id: "p1", authorId: "user_2", status: "draft" };

// A member may publish their own posts only…
await perms.can({ id: "user_1", role: "member" }, "post.publish", post); // false

// …until an admin grants them `post:moderate`.
await perms.grant({
  subject: "user_1",
  permission: "post:moderate",
  actor: "admin_1",
  reason: "Weekend moderation",
  expiresAt: "2030-01-01T00:00:00Z", // optional: temporary access
});
await perms.can({ id: "user_1", role: "member" }, "post.publish", post); // true

// Every decision says why.
const decision = await perms.check({ id: "user_1", role: "member" }, "post.publish", post);
decision.allowed; // true
decision.reason; // "role-rule"
decision.explanation.permissions; // ["post:moderate"]

// No session = the guest role.
await perms.can(null, "post.read"); // true
```

- The subject is `{ id, role }` as your auth library reports it — or just the id. A role stored with
  `perms.setRole()` overrides it; several roles resolve to the most privileged known one
  ([AUTH.md](./AUTH.md#the-contract)).
- `grant()` is idempotent: granting twice returns the existing grant with `created: false`.
  `revoke()` returns `removed: false` when there was nothing to revoke.
- `check()` and `can()` load the subject's stored role and grants (cached for 5 s per subject,
  dropped on every write), then evaluate the rule **synchronously**. For many checks at once, build
  the ability once: `const ability = await perms.ability(subject)` and call `ability.can(...)`
  ([CHECKS.md](./CHECKS.md)).

## 5. Connect your auth library

The engine doesn't authenticate anyone. A small provider tells it who is calling and which role their
auth library gives them — better-auth, Auth.js, Clerk, Lucia-style sessions, JWTs or your own:

```ts
import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";

const provider = betterAuthProvider(auth, { mapRole: { user: "member" } });
```

With better-auth you can also mount the whole API on your auth instance and call it from the client:
see [AUTH.md](./AUTH.md#better-auth).

## 6. Record, notify, test

- Veto or react to grants, revokes and role changes with [hooks](./HOOKS.md).
- Send them to `@xtandard/audit` and `@xtandard/webhooks` with the [bridges](./ECOSYSTEM.md).
- Test with a controllable clock: [TESTING.md](./TESTING.md).

## Next

- [Catalog](./CATALOG.md) — roles order, rules, `asyncRule`, `directGrants`, labels.
- [Checks](./CHECKS.md) — reasons, `explain`, ability vs engine checks, `AsyncRuleError`.
- [Storage](./STORAGE.md) — drivers, the key layout, guarantees.
- [Architecture](./ARCHITECTURE.md) — how the pieces fit.
