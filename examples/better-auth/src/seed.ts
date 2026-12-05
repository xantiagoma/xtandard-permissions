/**
 * Two accounts to sign in with: Ada (made a better-auth admin) and Chen (a
 * member — better-auth's default `user` role), plus a post each.
 */
import type { App } from "./app.ts";

/** The seeded accounts' password. */
export const PASSWORD = "correct-horse-battery";

/** Sign a user up through better-auth's HTTP API; returns the new user id. */
export async function signUp(app: App, baseURL: string, email: string, name: string) {
  const response = await app.fetch(
    new Request(`${baseURL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseURL },
      body: JSON.stringify({ email, password: PASSWORD, name }),
    }),
  );
  if (!response.ok) throw new Error(`sign-up ${email} → HTTP ${response.status}`);
  return ((await response.json()) as { user: { id: string } }).user.id;
}

/** Seed Ada (admin) and Chen (member) and one post each. */
export async function seed(app: App, baseURL: string) {
  const ada = await signUp(app, baseURL, "ada@example.com", "Ada Quinn");
  const chen = await signUp(app, baseURL, "chen@example.com", "Chen Wei");
  await app.promoteToAdmin(ada);
  app.posts.set("p_ada", { id: "p_ada", title: "Ada's roadmap", authorId: ada });
  app.posts.set("p_chen", { id: "p_chen", title: "Chen's release notes", authorId: chen });
  return { ada, chen };
}
