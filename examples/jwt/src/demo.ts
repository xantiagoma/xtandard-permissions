/**
 * Non-interactive demo: mint JWTs, then call the panel and the guarded routes
 * with them in-process — who may read, who may write, what a bad token gets,
 * and a grant made with the admin's token. Exits 0 when every step holds.
 *
 *   bun run demo     # or, from the repo root: bun run examples:jwt --demo
 */
import { call, equal, runDemo, step } from "../../shared/demo-kit.ts";
import { createApp, mintToken } from "./app.ts";

runDemo("JWT × @xtandard/permissions", async () => {
  const { fetch, perms, kit } = await createApp();
  const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });
  const ada = await mintToken("usr_ada");
  const bruno = await mintToken("usr_bruno");
  const chen = await mintToken("usr_chen");

  step("The panel: admins write, editors read, members are refused");
  equal((await call(fetch, "GET", "/permissions/api/subjects")).status, 401, "no token → 401");
  equal(
    (await call(fetch, "GET", "/permissions/api/subjects", bearer(chen))).status,
    403,
    "Chen (member) → 403",
  );
  equal(
    (await call(fetch, "GET", "/permissions/api/subjects", bearer(ada))).status,
    200,
    "Ada (admin) → 200",
  );
  equal(
    (await call(fetch, "GET", "/permissions/api/subjects", bearer(bruno))).status,
    200,
    "Bruno → 200: the token says member, the stored role editor wins (canRead)",
  );
  const write = { subject: "usr_chen", permission: "billing:refund" };
  equal(
    (await call(fetch, "POST", "/permissions/api/grants", { ...bearer(bruno), body: write }))
      .status,
    403,
    "…but editors cannot grant",
  );
  const subject = await kit.subject(new Request("http://x/", bearer(bruno)));
  equal(
    [subject?.id, subject?.role],
    ["usr_bruno", "editor"],
    "toKitAuth().subject(): the effective role",
  );

  step("Bad tokens are no session (401), never a 500");
  const expired = await mintToken("usr_ada", { expiresIn: "-1m" });
  const forged = await mintToken("usr_ada", { secret: "not-the-identity-providers-secret!!" });
  const otherApp = await mintToken("usr_ada", { audience: "another-app" });
  for (const [token, label] of [
    [expired, "expired"],
    [forged, "wrong signature"],
    [otherApp, "wrong audience"],
  ] as const) {
    equal(
      (await call(fetch, "GET", "/permissions/api/subjects", bearer(token))).status,
      401,
      label,
    );
  }

  step("The cookie works too (GET /dev/token sets it)");
  const login = await fetch(new Request("http://localhost/dev/token?user=usr_ada"));
  const cookie = login.headers.getSetCookie()[0]!.split(";")[0]!;
  equal(
    (await call(fetch, "GET", "/permissions/api/catalog", { headers: { cookie } })).status,
    200,
    "Cookie: token=…",
  );

  step("Guarded routes read the same token");
  const own = await call<{ reason: string }>(
    fetch,
    "POST",
    "/api/posts/p_chen/publish",
    bearer(chen),
  );
  equal([own.status, own.body.reason], [200, "role-rule"], "Chen publishes p_chen");
  equal(
    (await call(fetch, "POST", "/api/refunds", bearer(chen))).status,
    403,
    "Chen refunds → 403",
  );
  const grant = await call<{ grant: { grantedBy: string } }>(
    fetch,
    "POST",
    "/permissions/api/grants",
    {
      ...bearer(ada),
      body: write,
    },
  );
  equal(
    [grant.status, grant.body.grant.grantedBy],
    [201, "usr_ada"],
    "Ada grants Chen billing:refund",
  );
  equal(
    (await call(fetch, "POST", "/api/refunds", bearer(chen))).status,
    200,
    "Chen refunds → 200",
  );

  await perms.close();
});
