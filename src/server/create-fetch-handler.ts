/**
 * The web-standard fetch handler behind every framework adapter, the CLI's `serve` and the
 * standalone app (ADR 0008): the kit's `createPanelHandler` (healthcheck, static UI, SPA fallback,
 * CORS, CSRF, OpenAPI) around the permissions API router.
 *
 * Auth plugs in three ways:
 *
 * - `auth` + `authorization`: any kit `AuthProvider` / `AuthorizationProvider` (e.g. `basicAuth` +
 *   `rolesAuthorization`, or the pair `toKitAuth(provider, perms)` returns);
 * - `provider`: a `PermissionsAuthProvider` (better-auth, session, JWT), adapted with `toKitAuth`
 *   (explicit `auth` / `authorization` still win);
 * - nothing: anonymous, allow-all (embedded / local use only).
 *
 * @module
 */

import {
  createPanelHandler,
  normalizeBasePath,
  resolveUiDir,
  type PanelHandler,
} from "@xtandard/kit/server";
import { toKitAuth, type ToKitAuthOptions } from "../auth-provider/kit.ts";
import type { PermissionsAuthProvider } from "../auth-provider/contract.ts";
import type { AuthProvider, Principal } from "../auth/contract.ts";
import type { AuthorizationProvider } from "../authorization/contract.ts";
import type { SubjectIdentity } from "../catalog.ts";
import {
  createPermissions,
  type AnyPermissions,
  type Permissions,
  type PermissionsOptions,
} from "../engine.ts";
import type { Definition } from "../policy.ts";
import type { PermissionsCorsOptions, PermissionsCsrfOptions } from "./cors.ts";
import { buildOpenApiDocument } from "./openapi.ts";
import { createApiRouter, type ApiContext } from "./routes.ts";

/** Options for the panel handler (shared by every framework adapter). */
export interface PermissionsPanelOptions<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
> extends Partial<PermissionsOptions<D, R, P, X>> {
  /**
   * The engine to serve. When omitted, one is built from the engine options on this object
   * (`catalog` and `storage` are then required; `hooks`, `cache`, … as for `createPermissions`).
   */
  permissions?: Permissions<D, R, P, X>;
  /** Mount prefix, e.g. `"/permissions"`. Default `""` (root). */
  basePath?: string;
  /** Authentication. Default: from `provider`, else anonymous. */
  auth?: AuthProvider;
  /** Authorization of the admin routes. Default: from `provider`, else allow all. */
  authorization?: AuthorizationProvider;
  /**
   * A `PermissionsAuthProvider` (`auth/better-auth`, `auth/session`, `auth/jwt`, or your own),
   * adapted with `toKitAuth(provider, engine, providerOptions)`: managers (the catalog's
   * `managerRoles`, or the provider's `canManage`) may use the panel.
   */
  provider?: PermissionsAuthProvider;
  /** Options for the `toKitAuth` adaptation of `provider`. */
  providerOptions?: ToKitAuthOptions;
  /** Block grants and role changes (423). Also passed to a constructed engine. */
  readonly?: boolean;
  /** UI title. Default `"@xtandard/permissions"`. */
  title?: string;
  /** Logo image URL shown in the navbar in place of the title. */
  logoUrl?: string;
  /** Override the directory the bundled UI is served from (default `./ui` beside this module). */
  uiDir?: string;
  /** Answer CORS preflights and decorate every response. */
  cors?: PermissionsCorsOptions;
  /**
   * CSRF check on every mutation (on by default): a cross-site `POST` a browser sends without a
   * preflight (no or a form / `text/plain` `Content-Type`, no bearer) gets `403 { code: "CSRF" }`
   * unless it is same-origin or its `Origin` is in `allowedOrigins` or allowed by `cors`. JSON,
   * `PUT` / `PATCH` / `DELETE`, bearer / API-key and non-browser requests pass. `false` turns it
   * off (only when something else guards mutations). The kit's `CsrfOptions`.
   */
  csrf?: PermissionsCsrfOptions | false;
  /** The rules' `ctx` for the caller's runtime checks (`POST /api/me/check`). */
  checkContext?: (request: Request, subject: SubjectIdentity) => unknown;
  /** The caller's ReBAC subject for `POST /api/me/relation`. Default `user:{principal id}`. */
  relationSubject?: (principal: Principal) => string;
}

/** Return shape of {@link createFetchHandler}. */
export interface CreateFetchHandlerResult<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
> {
  /** Web-standard request handler. */
  fetch(request: Request): Promise<Response>;
  /** The engine (given or constructed): use it in-process for checks. */
  engine: Permissions<D, R, P, X>;
  /** The HTTP API as an OpenAPI 3.1 document (also served at `{basePath}/api/openapi.json`). */
  openapi(): Record<string, unknown>;
  /** Stop the panel's background work (the engine is the caller's to `close()`). */
  close(): void;
}

const defaultAuth: AuthProvider = { authenticate: async () => ({ id: "anonymous" }) };
const defaultAuthorization: AuthorizationProvider = { authorize: async () => true };

/** Keys of {@link PermissionsPanelOptions} that are not engine options. */
const PANEL_KEYS = new Set([
  "permissions",
  "basePath",
  "auth",
  "authorization",
  "provider",
  "providerOptions",
  "title",
  "logoUrl",
  "uiDir",
  "cors",
  "csrf",
  "checkContext",
  "relationSubject",
]);

function buildEngine<D extends Definition, R extends string, P extends string, X>(
  options: PermissionsPanelOptions<D, R, P, X>,
): Permissions<D, R, P, X> {
  if (options.permissions) return options.permissions;
  if (!options.catalog || !options.storage) {
    throw new TypeError(
      "createFetchHandler requires either `permissions` (an engine) or `catalog` and `storage` to build one.",
    );
  }
  const engineOptions: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(options)) {
    if (!PANEL_KEYS.has(key) && value !== undefined) engineOptions[key] = value;
  }
  return createPermissions(engineOptions as unknown as PermissionsOptions<D, R, P, X>);
}

/**
 * Build the panel fetch handler.
 *
 * @example
 * ```ts
 * import { createFetchHandler } from "@xtandard/permissions";
 * import { betterAuthProvider } from "@xtandard/permissions/auth/better-auth";
 *
 * const { fetch } = createFetchHandler({
 *   permissions: perms,
 *   provider: betterAuthProvider(auth, { mapRole: { user: "member" } }),
 *   basePath: "/permissions",
 * });
 * Bun.serve({ port: 3000, fetch });
 * ```
 */
export function createFetchHandler<
  D extends Definition = Definition,
  R extends string = string,
  P extends string = string,
  X = undefined,
>(options: PermissionsPanelOptions<D, R, P, X>): CreateFetchHandlerResult<D, R, P, X> {
  const basePath = normalizeBasePath(options.basePath);
  const engine = buildEngine(options);
  const readonly = options.readonly ?? engine.readonly;
  const title = options.title ?? "@xtandard/permissions";
  const uiDir = options.uiDir ?? resolveUiDir(import.meta.url);
  const openapi = () => buildOpenApiDocument({ basePath, title });

  const fromProvider = options.provider
    ? toKitAuth(options.provider, engine, options.providerOptions)
    : undefined;

  const apiCtx: ApiContext = {
    engine: engine as unknown as AnyPermissions,
    auth: options.auth ?? fromProvider?.auth ?? defaultAuth,
    authorization: options.authorization ?? fromProvider?.authorization ?? defaultAuthorization,
    title,
    readonly,
    basePath,
    openapi,
    ...(options.logoUrl !== undefined ? { logoUrl: options.logoUrl } : {}),
    ...(options.checkContext ? { checkContext: options.checkContext } : {}),
    ...(options.relationSubject ? { relationSubject: options.relationSubject } : {}),
  };
  const router = createApiRouter(apiCtx);

  const panel: PanelHandler = createPanelHandler({
    basePath,
    title,
    ...(options.logoUrl !== undefined ? { logoUrl: options.logoUrl } : {}),
    readonly,
    globalName: "__PERMISSIONS_CONFIG__",
    uiDir,
    ...(options.cors ? { cors: options.cors } : {}),
    ...(options.csrf !== undefined ? { csrf: options.csrf } : {}),
    api: router.handle,
    openapi,
  });

  return {
    fetch: panel.fetch,
    engine,
    openapi,
    close() {
      void panel.close();
    },
  };
}
