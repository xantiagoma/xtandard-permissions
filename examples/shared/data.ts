/**
 * The demo data every example shares — browser-safe (no server imports), so
 * the React app bundles it too: the users your **auth library** knows (with
 * the role it gives them) and the posts and projects the data rules read.
 * The session stand-in and the seed are in users.ts.
 */
import type { Post, Project } from "./catalog.ts";

/** A user as your auth library stores it. */
export interface DemoUser {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
}

/** Fictional people (example.com addresses). */
export const DEMO_USERS: readonly DemoUser[] = [
  { id: "usr_ada", name: "Ada Quinn", email: "ada@example.com", role: "admin" },
  { id: "usr_bruno", name: "Bruno Silva", email: "bruno@example.com", role: "member" },
  { id: "usr_chen", name: "Chen Wei", email: "chen@example.com", role: "member" },
  { id: "usr_dana", name: "Dana Okafor", email: "dana@example.com", role: "member" },
  { id: "usr_emil", name: "Emil Novak", email: "emil@example.com", role: "member" },
];

/** The posts the `post.*` data rules read (`authorId`). */
export const POSTS: Readonly<Record<string, Post>> = {
  p_chen: { id: "p_chen", title: "Chen's release notes", authorId: "usr_chen" },
  p_dana: { id: "p_dana", title: "Dana's community digest", authorId: "usr_dana" },
  p_bruno: { id: "p_bruno", title: "Bruno's editorial", authorId: "usr_bruno" },
};

/** The projects the `project.*` data rules read (`ownerId`). */
export const PROJECTS: Readonly<Record<string, Project>> = {
  pr_docs: { id: "pr_docs", name: "Docs", ownerId: "usr_chen" },
  pr_site: { id: "pr_site", name: "Website", ownerId: "usr_bruno" },
};

/** The post a `/api/posts/:id/…` URL names (`undefined` when there is none). */
export function postFromUrl(url: string): Post | undefined {
  const id = /\/api\/posts\/([^/]+)/.exec(new URL(url).pathname)?.[1];
  return id === undefined ? undefined : POSTS[decodeURIComponent(id)];
}

/** The header (and cookie) carrying the signed-in user in the examples. */
export const USER_HEADER = "x-user-id";
export const USER_COOKIE = "demo_user";
