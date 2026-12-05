/**
 * Page 1: the product UI, gated with `@xtandard/permissions/react`.
 * `<PermissionsProvider baseUrl="/permissions">` loads the signed-in user's
 * snapshot (`GET /permissions/api/me`: effective role + granted permissions)
 * once and rebuilds the ability locally — `useCan` / `<Can>` then decide
 * synchronously, the ownership rule included. The buttons call the API,
 * which enforces with the same catalog.
 */
import React from "react";
import { catalog } from "../../shared/catalog.ts";
import { POSTS, PROJECTS } from "../../shared/data.ts";
import { Can, PermissionsProvider, useCan, usePermissions } from "./permissions.ts";

/** Call an API route and show the answer. */
async function post(path: string): Promise<string> {
  const res = await fetch(path, { method: "POST" });
  return `${res.status} ${JSON.stringify(await res.json())}`;
}

/** The gated workspace (inside a provider). */
export function Workspace() {
  const { snapshot, loading, error, refresh } = usePermissions();
  const canCreate = useCan("post.create");
  const [result, setResult] = React.useState<string | null>(null);
  const run = (path: string) => void post(path).then(setResult);

  if (loading) return <p>Loading permissions…</p>;
  const signedIn = snapshot?.subject.id != null;
  return (
    <main className="workspace">
      <p className="who">
        {signedIn ? (
          <>
            Role <code>{snapshot!.subject.role}</code> · permissions{" "}
            <code>{snapshot!.permissions.join(", ") || "none"}</code>
          </>
        ) : (
          <>Signed out: reading as a guest.{error ? " (no session)" : ""}</>
        )}{" "}
        <button type="button" onClick={() => void refresh()}>
          Reload
        </button>
      </p>

      <h2>Posts</h2>
      <ul className="posts">
        {Object.values(POSTS).map((p) => (
          <li key={p.id}>
            <span>{p.title}</span>
            <Can path="post.publish" data={p} fallback={<em className="muted">read only</em>}>
              <button type="button" onClick={() => run(`/api/posts/${p.id}/publish`)}>
                Publish
              </button>
            </Can>
          </li>
        ))}
      </ul>
      {canCreate ? <button type="button">New post</button> : null}

      <h2>Projects</h2>
      <ul className="posts">
        {Object.values(PROJECTS).map((p) => (
          <li key={p.id}>
            <span>{p.name}</span>
            <Can path="project.manage" data={p} fallback={<em className="muted">view only</em>}>
              <button type="button">Settings</button>
            </Can>
          </li>
        ))}
      </ul>

      <h2>Billing</h2>
      <Can
        path="billing.refund"
        fallback={
          <p className="muted">Refunds need the billing:refund permission — ask an admin.</p>
        }
      >
        <button type="button" onClick={() => run("/api/refunds")}>
          Issue a refund
        </button>
      </Can>

      {result ? <pre className="result">{result}</pre> : null}
    </main>
  );
}

/** The page: the provider loads the snapshot from the panel's `/api/me`. */
export function App() {
  return (
    <PermissionsProvider catalog={catalog} baseUrl="/permissions">
      <Workspace />
    </PermissionsProvider>
  );
}
