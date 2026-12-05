import { permissionsFromHeaders } from "@xtandard/permissions/next";
import { DEMO_USERS, POSTS, USER_HEADER } from "../../shared/users.ts";
import { perms, provider, ready } from "../lib/permissions.ts";
import { PostActions } from "./post-actions.tsx";

// Reads live grants on every request.
export const dynamic = "force-dynamic";

/**
 * A server component: the signed-in user's snapshot, computed on the server and
 * handed to a client component (`?user=` stands in for the session here; with
 * real cookies pass `await headers()` from `next/headers`).
 */
export default async function Home({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  await ready;
  const user = (await searchParams).user ?? "usr_chen";
  const server = permissionsFromHeaders(perms, provider, new Headers({ [USER_HEADER]: user }));
  // `server.snapshot()` gives the same, untyped; the engine's is typed by the catalog.
  const snapshot = await perms.snapshot(await server.subject());
  return (
    <main
      style={{ fontFamily: "system-ui", maxWidth: 720, margin: "3rem auto", padding: "0 1rem" }}
    >
      <h1>Acme (Next.js)</h1>
      <p>
        Signed in as{" "}
        {DEMO_USERS.map((u) => (
          <a key={u.id} href={`?user=${u.id}`} style={{ marginRight: 8 }}>
            {u.id === user ? <strong>{u.name}</strong> : u.name}
          </a>
        ))}
      </p>
      <p>
        Role <code>{snapshot.subject.role}</code>, permissions{" "}
        <code>{snapshot.permissions.join(", ") || "none"}</code>.
      </p>
      <PostActions snapshot={snapshot} posts={Object.values(POSTS)} />
      <p>
        Admin panel: <a href="/permissions">/permissions</a> (send <code>x-user-id: usr_ada</code>{" "}
        or set the <code>demo_user</code> cookie) · route handlers:{" "}
        <code>POST /api/posts/:id/publish</code>, <code>POST /api/refunds</code>.
      </p>
    </main>
  );
}
