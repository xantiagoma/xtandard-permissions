import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { jwtProvider, readToken } from "../src/auth-provider/jwt.ts";

const SECRET = "a-test-secret-that-is-long-enough-for-hs256";
const now = () => Math.floor(Date.now() / 1000);

const hs256 = (claims: Record<string, unknown>, secret = SECRET) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(new TextEncoder().encode(secret));

const bearer = (token: string) =>
  new Request("http://x/", { headers: { authorization: `Bearer ${token}` } });

describe("readToken", () => {
  test("Bearer header first, then the cookie; header can be disabled", () => {
    const both = new Request("http://x/", {
      headers: { authorization: "Bearer h.h.h", cookie: "a=1; token=c%2Ec.c" },
    });
    expect(readToken(both, { cookie: "token" })).toBe("h.h.h");
    expect(readToken(both, { cookie: "token", header: false })).toBe("c.c.c");
    expect(readToken(new Request("http://x/"), { cookie: "token" })).toBeNull();
    expect(
      readToken(new Request("http://x/", { headers: { authorization: "Basic abc" } }), {}),
    ).toBeNull();
  });
});

describe("jwtProvider with an HS256 secret", () => {
  const provider = jwtProvider({ secret: SECRET, issuer: "test-app", cookie: "token" });

  test("valid token → subject with default claim mapping", async () => {
    const token = await hs256({
      sub: "u1",
      role: "admin,editor",
      name: "Ada",
      email: "ada@example.com",
      iss: "test-app",
    });
    expect(await provider.getSubject(bearer(token))).toEqual({
      id: "u1",
      role: ["admin", "editor"],
      name: "Ada",
      email: "ada@example.com",
    });
  });

  test("token from the cookie; `roles` array claim", async () => {
    const token = await hs256({ sub: "u2", roles: ["member"], iss: "test-app" });
    const request = new Request("http://x/", { headers: { cookie: `token=${token}` } });
    expect(await provider.getSubject(request)).toEqual({ id: "u2", role: ["member"] });
  });

  test("bad signature, wrong issuer, expired, malformed, no sub → null (never a 500)", async () => {
    const wrongKey = await hs256(
      { sub: "u1", iss: "test-app" },
      "another-secret-another-secret-xx",
    );
    const wrongIss = await hs256({ sub: "u1", iss: "other" });
    const expired = await new SignJWT({ sub: "u1", iss: "test-app" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(now() - 60)
      .sign(new TextEncoder().encode(SECRET));
    const noSub = await hs256({ iss: "test-app" });
    for (const token of [wrongKey, wrongIss, expired, "not.a.jwt", noSub]) {
      expect(await provider.getSubject(bearer(token))).toBeNull();
    }
    expect(await provider.getSubject(new Request("http://x/"))).toBeNull();
  });

  test("alg none and a non-HS256 algorithm are rejected", async () => {
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const payload = btoa(JSON.stringify({ sub: "u1", iss: "test-app" })).replace(/=+$/, "");
    expect(await provider.getSubject(bearer(`${header}.${payload}.`))).toBeNull();
    const hs512 = await new SignJWT({ sub: "u1", iss: "test-app" })
      .setProtectedHeader({ alg: "HS512" })
      .sign(new TextEncoder().encode(SECRET));
    expect(await provider.getSubject(bearer(hs512))).toBeNull();
  });

  test("custom map, roleClaim and mapRole", async () => {
    const custom = jwtProvider({
      secret: SECRET,
      roleClaim: "https://example.com/roles",
      mapRole: { "org:admin": "admin" },
    });
    const token = await hs256({ sub: "u3", "https://example.com/roles": ["org:admin"] });
    expect(await custom.getSubject(bearer(token))).toEqual({ id: "u3", role: ["admin"] });

    const mapped = jwtProvider({
      secret: SECRET,
      map: (claims) => (claims["uid"] ? { id: String(claims["uid"]), role: "editor" } : null),
    });
    expect(await mapped.getSubject(bearer(await hs256({ uid: 7 })))).toEqual({
      id: "7",
      role: ["editor"],
    });
    expect(await mapped.getSubject(bearer(await hs256({ sub: "x" })))).toBeNull();
  });

  test("options are validated", () => {
    expect(() => jwtProvider({} as never)).toThrow(/secret.*jwks/);
    expect(() => jwtProvider({ secret: "x", jwks: "http://x" } as never)).toThrow(/either/);
  });
});

describe("jwtProvider with a JWKS", () => {
  let server: Server;
  let url: string;
  let sign: (claims: Record<string, unknown>) => Promise<string>;
  let jwks: { keys: Record<string, unknown>[] };

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" }] };
    sign = (claims) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
    server = createServer((_, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(jwks));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/.well-known/jwks.json`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  test("remote JWKS URL verifies an RS256 token; audience enforced", async () => {
    const provider = jwtProvider({ jwks: url, audience: "api" });
    expect(await provider.getSubject(bearer(await sign({ sub: "u1", aud: "api" })))).toEqual({
      id: "u1",
      role: null,
    });
    expect(await provider.getSubject(bearer(await sign({ sub: "u1", aud: "web" })))).toBeNull();
  });

  test("inline key set; an HS256 token with the same claims is rejected", async () => {
    const provider = jwtProvider({ jwks });
    expect(await provider.getSubject(bearer(await sign({ sub: "u9", role: "admin" })))).toEqual({
      id: "u9",
      role: ["admin"],
    });
    expect(await provider.getSubject(bearer(await hs256({ sub: "u9" })))).toBeNull();
  });
});
