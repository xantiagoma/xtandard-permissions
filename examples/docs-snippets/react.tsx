// REACT: the provider, hooks, typed hooks, SSR, and the snapshot outside React.
import {
  abilityFromSnapshot,
  Can,
  createPermissionsReact,
  PermissionsProvider,
  useCan,
  type PermissionsSnapshot,
} from "@xtandard/permissions/react";
import type { PermissionOf, RoleOf } from "@xtandard/permissions/catalog";
import { permissions, type Post } from "./permissions.ts";

declare const post: Post;
declare function PublishButton(props: { post: Post }): React.ReactNode;

export function App() {
  return (
    // Loads GET /permissions/api/me (the caller's snapshot) once.
    <PermissionsProvider catalog={permissions} baseUrl="/permissions">
      <PostActions post={post} />
    </PermissionsProvider>
  );
}

function PostActions({ post }: { post: Post }) {
  const canDelete = useCan("post.delete", post);
  return (
    <>
      <Can path="post.publish" data={post} fallback={<span>Waiting for review</span>}>
        <PublishButton post={post} />
      </Can>
      <button disabled={!canDelete}>Delete</button>
    </>
  );
}

// Typed once, used everywhere: paths and data checked against the catalog.
export const typed = createPermissionsReact<typeof permissions>();
export function Typed() {
  const ok = typed.useCan("post.publish", post);
  // @ts-expect-error — not a path of the catalog
  typed.useCan("post.nope");
  return (
    <typed.Can path="billing.refund">
      {(allowed) => <button disabled={!allowed || !ok} />}
    </typed.Can>
  );
}

// SSR: the server passes the snapshot (perms.snapshot(subject)); the client renders no request.
type Snapshot = PermissionsSnapshot<RoleOf<typeof permissions>, PermissionOf<typeof permissions>>;

export function Providers({
  snapshot,
  children,
}: {
  snapshot: Snapshot;
  children: React.ReactNode;
}) {
  return (
    <PermissionsProvider catalog={permissions} snapshot={snapshot} baseUrl="/permissions">
      {children}
    </PermissionsProvider>
  );
}
// Outside React (a worker, a test).
declare const snapshot: PermissionsSnapshot;
abilityFromSnapshot(permissions, snapshot).can("post.read");
