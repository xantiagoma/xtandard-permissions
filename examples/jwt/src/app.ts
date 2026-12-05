/**
 * JWTs from your identity provider protect the permissions panel and a route:
 * `jwtProvider` verifies the Bearer token (or a `token` cookie) and reads
 * `sub` + the `role` claim; `toKitAuth` turns it into the panel's `auth` +
 * `authorization` — managers (`admin`) write, and here editors may also read
 * (`canRead`). A stored role still wins over the token's claim. `index.ts`
 * serves it; `demo.ts` mints tokens and drives it in-process.
 */
import { SignJWT } from "jose";
import { createPermissions, toKitAuth, type PermissionsStorage } from "@xtandard/permissions";
import { jwtProvider } from "@xtandard/permissions/auth/jwt";
import { permissionsPanel, requirePermission } from "@xtandard/permissions/bun";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";
import { catalog } from "../../shared/catalog.ts";
import { granted } from "../../shared/page.ts";
import { DEMO_USERS, postFromUrl, seedDemo } from "../../shared/users.ts";

/** The HS256 secret your identity provider signs with (or pass `jwks` for RS256/ES256). */
export const JWT_SECRET = process.env.JWT_SECRET ?? "dev-jwt-secret-change-me-at-least-32-bytes";
export const ISSUER = "https://id.acme.test";
export const AUDIENCE = "acme-app";

/** Mint a token the way your identity provider would (`sub`, `role`, `name`, `email`). */
export async function mintToken(
  userId: string,
  options: { secret?: string; expiresIn?: string; audience?: string; role?: string } = {},
): Promise<string> {
  const user = DEMO_USERS.find((u) => u.id === userId);
  return new SignJWT({ role: options.role ?? user?.role, name: user?.name, email: user?.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(options.audience ?? AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? "15m")
    .sign(new TextEncoder().encode(options.secret ?? JWT_SECRET));
}

/** Build the app over `storage` (default: in memory) and seed the demo state. */
export async function createApp(options: { storage?: PermissionsStorage } = {}) {
  const perms = createPermissions({ catalog, storage: options.storage ?? createMemoryStorage() });
  await seedDemo(perms);

  // Invalid, expired or wrongly signed tokens are "no session" (401), never a 500.
  const provider = jwtProvider({
    secret: JWT_SECRET,
    issuer: ISSUER,
    audience: AUDIENCE,
    cookie: "token", // also read `Cookie: token=…` when there is no Authorization header
  });

  // The panel's auth + authorization from the provider: managers (the catalog's
  // `managerRoles`: admin) write; `canRead` also lets editors browse it.
  const kit = toKitAuth(provider, perms, {
    canRead: (subject) => subject.role === "editor" || subject.role === "admin",
  });
  const panel = permissionsPanel({
    permissions: perms,
    auth: kit.auth,
    authorization: kit.authorization,
    basePath: "/permissions",
  });

  const canPublish = requirePermission(perms, "post.publish", {
    provider,
    data: (req) => postFromUrl(req.url),
  });
  const canRefund = requirePermission(perms, "billing.refund", { provider });

  async function fetch(req: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(req.url);
    if (pathname === "/permissions" || pathname.startsWith("/permissions/"))
      return panel.fetch(req);
    if (/^\/api\/posts\/[^/]+\/publish$/.test(pathname) && req.method === "POST") {
      return canPublish(async (_req, decision) => Response.json(granted(decision)))(req);
    }
    if (pathname === "/api/refunds" && req.method === "POST") {
      return canRefund(async (_req, decision) => Response.json(granted(decision)))(req);
    }
    // Dev only: a stand-in for your identity provider's login.
    if (pathname === "/dev/token") {
      const user = searchParams.get("user") ?? "";
      if (!DEMO_USERS.some((u) => u.id === user)) {
        return Response.json(
          { error: "?user=usr_ada|usr_bruno|usr_chen|usr_dana|usr_emil" },
          { status: 400 },
        );
      }
      const token = await mintToken(user);
      return new Response(JSON.stringify({ token }), {
        headers: {
          "content-type": "application/json",
          "set-cookie": `token=${token}; Path=/; HttpOnly; SameSite=Lax`,
        },
      });
    }
    return new Response("Not Found", { status: 404 });
  }

  return { fetch, perms, kit };
}
