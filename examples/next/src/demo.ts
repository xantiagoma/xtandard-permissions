/**
 * Non-interactive demo: no Next.js server — App Router route handlers are
 * plain `(Request, context) => Response` functions, so this script imports
 * them, routes requests to them like Next would, runs the shared scenario,
 * then renders the server component (and the client component it hydrates)
 * with react-dom/server. Exits 0 when every step holds.
 *
 *   bun run demo     # or, from the repo root: bun run examples:next --demo
 *
 * For the real thing: `bun run dev` (next dev) and open http://localhost:3000.
 */
import { renderToString } from "react-dom/server";
import * as refundsRoute from "../app/api/refunds/route.ts";
import * as publishRoute from "../app/api/posts/[id]/publish/route.ts";
import Home from "../app/page.tsx";
import * as panelRoute from "../app/permissions/[[...path]]/route.ts";
import { equal, ok, runDemo, step } from "../../shared/demo-kit.ts";
import { runAdapterScenario } from "../../shared/scenario.ts";
import { perms } from "../lib/permissions.ts";

/** What Next passes as the second argument of a route handler. */
const context = (params: Record<string, string | string[]> = {}) => ({
  params: Promise.resolve(params),
});

/** A miniature App Router: path + method → the exported handler. */
async function router(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method as "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  if (pathname === "/permissions" || pathname.startsWith("/permissions/")) {
    const path = pathname.split("/").slice(2).filter(Boolean);
    return panelRoute[method](request, context({ path }));
  }
  const post = /^\/api\/posts\/([^/]+)\/publish$/.exec(pathname);
  if (post && method === "POST") return publishRoute.POST(request, context({ id: post[1]! }));
  if (pathname === "/api/refunds" && method === "POST")
    return refundsRoute.POST(request, context());
  return new Response("Not Found", { status: 404 });
}

/** The page's HTML for `?user=…` (React's text separators dropped). */
async function page(user: string): Promise<string> {
  const element = await Home({ searchParams: Promise.resolve({ user }) });
  return renderToString(element).replaceAll("<!-- -->", "");
}

runDemo("Next.js (App Router) × @xtandard/permissions", async () => {
  await runAdapterScenario(router);

  step("A server component hydrates a client component from the snapshot");
  let html = await page("usr_chen");
  ok(html.includes("Role <code>member</code>"), "Chen: role member, from the server snapshot");
  ok(
    /Chen&#x27;s release notes <button[^>]*>Publish<\/button>/.test(html),
    "<Can post.publish data={own post}> renders the button",
  );
  ok(
    /Dana&#x27;s community digest <em>\(read only\)<\/em>/.test(html),
    "<Can post.publish data={Dana's post}> renders the fallback",
  );
  ok(html.includes("ask an admin for billing:refund"), "<Can billing.refund> fallback");
  html = await page("usr_dana");
  equal(
    (html.match(/>Publish<\/button>/g) ?? []).length,
    3,
    "Dana (post:moderate) may publish all three posts",
  );

  await perms.close();
});
