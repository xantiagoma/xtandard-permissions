/** Shared helpers for the server / adapter / CLI tests. */
import type { PermissionsAuthProvider } from "../src/auth-provider/contract.ts";
import {
  createFetchHandler,
  type CreateFetchHandlerResult,
  type PermissionsPanelOptions,
} from "../src/server/create-fetch-handler.ts";
import { createTestPermissions } from "../src/testing.ts";
import { catalog, type Definition } from "./fixtures.ts";

export const NOW = "2026-12-01T00:00:00.000Z";

type Role = (typeof catalog.roles)[number];
type Permission = (typeof catalog.assignable)[number];
type Panel = CreateFetchHandlerResult<Definition, Role, Permission>;

/** A panel over an in-memory test engine with a controllable clock (no UI directory). */
export function testPanel(
  options: Partial<PermissionsPanelOptions<Definition, Role, Permission>> = {},
) {
  const t = createTestPermissions({ catalog, now: NOW });
  const panel: Panel = createFetchHandler({
    permissions: t.perms,
    uiDir: "/no/such/ui",
    ...options,
  });
  return { ...t, panel };
}

/** Build a request, with a JSON body when given. */
export const req = (
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Request =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

export const basic = (username: string, password: string): Record<string, string> => ({
  authorization: "Basic " + btoa(`${username}:${password}`),
});

/** `x-user: id[:role]` identifies the caller to {@link headerProvider}. */
export const as = (user: string): Record<string, string> => ({ "x-user": user });

/** A header-driven `PermissionsAuthProvider`: `x-user: id[:role]`. */
export const headerProvider = (
  extra: Partial<PermissionsAuthProvider> = {},
): PermissionsAuthProvider => ({
  getSubject(request) {
    const raw = request.headers.get("x-user");
    if (raw === null) return null;
    const [id = "", role] = raw.split(":");
    return { id, role: role ?? null, name: `User ${id}` };
  },
  ...extra,
});

/** Read a JSON body with a cast. */
export const body = async <T = Record<string, any>>(res: Response): Promise<T> =>
  (await res.json()) as T;
