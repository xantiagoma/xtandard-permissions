/**
 * The host app's chrome, shared by both pages: who is signed in (the
 * `demo_user` cookie the API's auth stand-in reads — your session in a real
 * app), and the top bar (user picker + links between the two pages).
 */
import React from "react";
import { DEMO_USERS, USER_COOKIE } from "../../shared/data.ts";

/** The signed-in user id, or `null` when signed out. */
export function currentUser(): string | null {
  const match = new RegExp(`(?:^|; )${USER_COOKIE}=([^;]*)`).exec(document.cookie);
  return match ? decodeURIComponent(match[1]!) : null;
}

function signInAs(id: string) {
  document.cookie = id
    ? `${USER_COOKIE}=${encodeURIComponent(id)}; path=/; SameSite=Lax`
    : `${USER_COOKIE}=; path=/; max-age=0`;
  location.reload();
}

/** A top bar: the user picker and links to the two pages. */
export function HostBar({ user, page }: { user: string | null; page: "app" | "admin" }) {
  return (
    <nav className="host-bar">
      <strong>Acme</strong>
      <a href="/" aria-current={page === "app" ? "page" : undefined}>
        Posts
      </a>
      <a href="/admin.html" aria-current={page === "admin" ? "page" : undefined}>
        Permissions
      </a>
      <label className="host-user">
        Signed in as{" "}
        <select value={user ?? ""} onChange={(e) => signInAs(e.target.value)}>
          <option value="">(signed out)</option>
          {DEMO_USERS.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
    </nav>
  );
}
