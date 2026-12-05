/**
 * A Bearer / cookie JWT as the permissions auth provider: `jwtProvider({ secret | jwks, issuer?,
 * audience?, cookie?, map? })`, verified with `jose` (optional peer, loaded on first use).
 *
 * Import from `@xtandard/permissions/auth/jwt`.
 *
 * @module auth/jwt
 */

export {
  jwtProvider,
  readToken,
  type JsonWebKeySet,
  type JwtClaims,
  type JwtProviderOptions,
} from "./auth-provider/jwt.ts";
export * from "./auth-provider/contract.ts";
export * from "./auth-provider/kit.ts";
