/**
 * A Bearer / cookie JWT as a {@link PermissionsAuthProvider} (ADR 0006), verified with `jose` (an
 * optional peer, imported on first use): an HS256 shared secret, or a JWKS (remote URL or inline
 * key set) for asymmetric tokens from an identity provider.
 *
 * An invalid, expired or wrongly-signed token is "no session" (`null` → guest / 401), never a 500.
 * A JWKS endpoint that times out is an error (500): it says nothing about the caller.
 *
 * @module
 */

import { importPeer } from "@xtandard/kit/storage";
import {
  identity,
  mappedLookup,
  normalizeRoles,
  stringField,
  type PermissionsAuthProvider,
  type ProviderRoleOptions,
  type SubjectIdentity,
  type SubjectLookupFn,
} from "./contract.ts";

/** Verified JWT claims. */
export type JwtClaims = Record<string, unknown> & {
  sub?: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  iat?: number;
};

/** A JSON Web Key Set (`{ keys: [...] }`). */
export interface JsonWebKeySet {
  keys: Record<string, unknown>[];
}

interface JwtProviderBase extends ProviderRoleOptions {
  /** Expected `iss`. */
  issuer?: string | string[];
  /** Expected `aud`. */
  audience?: string | string[];
  /** Accepted algorithms. Default: `["HS256"]` with `secret`; the key set's with `jwks`. */
  algorithms?: string[];
  /** Clock skew tolerance, seconds or a `jose` duration string (`"30s"`). */
  clockTolerance?: number | string;
  /** Read the token from this cookie when there is no `Authorization: Bearer` header. */
  cookie?: string;
  /** Read `Authorization: Bearer <token>`. Default `true`. */
  header?: boolean;
  /** Claim holding the role(s). Default: `role`, then `roles`. */
  roleClaim?: string;
  /**
   * Map verified claims to a subject. Default: `sub` → id, the role claim, `name`, `email`.
   * Return `null` to treat a valid token as no session (e.g. a machine token without `sub`).
   */
  map?(claims: JwtClaims, request: Request): SubjectIdentity | null | undefined;
  /**
   * Look a subject up by id without a token (a token only describes its bearer): your user table
   * or identity provider's admin API. Becomes the provider's `lookupSubject`; `role` is split and
   * mapped like the claims'. ADR 0014.
   */
  lookup?: SubjectLookupFn;
}

/** Options for {@link jwtProvider}: exactly one of `secret` or `jwks`. */
export type JwtProviderOptions =
  | (JwtProviderBase & { secret: string | Uint8Array; jwks?: never })
  | (JwtProviderBase & { jwks: string | URL | JsonWebKeySet; secret?: never });

type Jose = typeof import("jose");
type VerifyKey = Parameters<Jose["jwtVerify"]>[1];

const SUBPATH = "@xtandard/permissions/auth/jwt";

/** The token of a request: the Bearer header first, then the cookie. */
export function readToken(
  request: Request,
  options: { cookie?: string | undefined; header?: boolean | undefined },
): string | null {
  if (options.header !== false) {
    const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") ?? "");
    if (match) return match[1]!;
  }
  if (options.cookie) {
    for (const part of (request.headers.get("cookie") ?? "").split(";")) {
      const eq = part.indexOf("=");
      if (eq === -1 || part.slice(0, eq).trim() !== options.cookie) continue;
      const value = part.slice(eq + 1).trim();
      if (!value) return null;
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

/** The default claims → identity mapping. */
function defaultMap(claims: JwtClaims, roleClaim: string | undefined): SubjectIdentity | null {
  const id = stringField(claims, "sub");
  if (!id) return null;
  const role = roleClaim ? claims[roleClaim] : (claims.role ?? claims.roles);
  return identity({
    id,
    role: role as string | string[] | undefined,
    name: stringField(claims, "name"),
    email: stringField(claims, "email"),
  });
}

/** True for a `jose` error that means "this token is not valid" (not an infrastructure failure). */
function isInvalidToken(jose: Jose, error: unknown): boolean {
  return error instanceof jose.errors.JOSEError && !(error instanceof jose.errors.JWKSTimeout);
}

/**
 * A {@link PermissionsAuthProvider} that verifies a JWT from the request.
 *
 * @example
 * ```ts
 * import { jwtProvider } from "@xtandard/permissions/auth/jwt";
 *
 * jwtProvider({ secret: process.env.JWT_SECRET!, issuer: "my-app", cookie: "token" });
 * jwtProvider({ jwks: "https://idp.example.com/.well-known/jwks.json", audience: "api" });
 * ```
 */
export function jwtProvider(options: JwtProviderOptions): PermissionsAuthProvider {
  if (!options.secret && !options.jwks) {
    throw new TypeError("jwtProvider: pass `secret` (HS256) or `jwks`");
  }
  if (options.secret && options.jwks) {
    throw new TypeError("jwtProvider: pass either `secret` or `jwks`, not both");
  }
  let ready: Promise<{ jose: Jose; key: VerifyKey }> | undefined;
  const load = () =>
    (ready ??= importPeer("jose", SUBPATH, () => import("jose")).then((jose) => {
      let key: VerifyKey;
      if (options.secret !== undefined) {
        key =
          typeof options.secret === "string"
            ? new TextEncoder().encode(options.secret)
            : options.secret;
      } else if (typeof options.jwks === "string" || options.jwks instanceof URL) {
        key = jose.createRemoteJWKSet(new URL(options.jwks));
      } else {
        key = jose.createLocalJWKSet(options.jwks as Parameters<Jose["createLocalJWKSet"]>[0]);
      }
      return { jose, key };
    })).catch((error: unknown) => {
      ready = undefined; // a missing peer may be installed later; don't cache the failure
      throw error;
    });

  const algorithms = options.algorithms ?? (options.secret !== undefined ? ["HS256"] : undefined);
  const verifyOptions: Record<string, unknown> = {};
  if (algorithms) verifyOptions.algorithms = algorithms;
  if (options.issuer !== undefined) verifyOptions.issuer = options.issuer;
  if (options.audience !== undefined) verifyOptions.audience = options.audience;
  if (options.clockTolerance !== undefined) verifyOptions.clockTolerance = options.clockTolerance;

  const provider: PermissionsAuthProvider = {
    async getSubject(request) {
      const token = readToken(request, options);
      if (!token) return null;
      const { jose, key } = await load();
      let claims: JwtClaims;
      try {
        claims = (await jose.jwtVerify(token, key, verifyOptions)).payload as JwtClaims;
      } catch (error) {
        if (isInvalidToken(jose, error)) return null;
        throw error;
      }
      const mapped = options.map
        ? options.map(claims, request)
        : defaultMap(claims, options.roleClaim);
      if (!mapped) return null;
      return identity({ ...mapped, role: normalizeRoles(mapped.role, options.mapRole) });
    },
  };
  if (options.canManage) provider.canManage = options.canManage;
  if (options.lookup) provider.lookupSubject = mappedLookup(options.lookup, options.mapRole);
  return provider;
}
