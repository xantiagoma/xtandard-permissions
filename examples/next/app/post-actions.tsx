"use client";
/**
 * A client component hydrated from the server's snapshot: `<PermissionsProvider>`
 * rebuilds the user's ability from it, and every `<Can>` decides locally (the
 * ownership rule included) — no request per check. Gates are UX; the route
 * handlers enforce.
 */
import type { PermissionOf, RoleOf } from "@xtandard/permissions/catalog";
import { Can, PermissionsProvider, type PermissionsSnapshot } from "@xtandard/permissions/react";
import { catalog, type Catalog, type Post } from "../../shared/catalog.ts";

/** The snapshot of a user of the shared catalog. */
type Snapshot = PermissionsSnapshot<RoleOf<Catalog>, PermissionOf<Catalog>>;

export function PostActions({ snapshot, posts }: { snapshot: Snapshot; posts: Post[] }) {
  return (
    <PermissionsProvider catalog={catalog} snapshot={snapshot}>
      <ul>
        {posts.map((post) => (
          <li key={post.id}>
            {post.title}{" "}
            <Can path="post.publish" data={post} fallback={<em>(read only)</em>}>
              <button type="button">Publish</button>
            </Can>
          </li>
        ))}
      </ul>
      <Can path="billing.refund" fallback={<p>Refunds: ask an admin for billing:refund.</p>}>
        <button type="button">Issue a refund</button>
      </Can>
    </PermissionsProvider>
  );
}
