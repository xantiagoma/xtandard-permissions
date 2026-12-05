/**
 * `xtandard-permissions` CLI. Operates on the same catalog and storage your app / panel uses: the
 * catalog module via `--catalog <path>` (or `PERMISSIONS_CATALOG`), the storage via `--storage`
 * (or `STORAGE_DRIVER` + the driver env vars, like the sibling products and the standalone app).
 *
 * Commands: `serve` (panel + API, no Docker), `check`, `grant`, `revoke`, `list`, `history`,
 * `rel` (relationships: `write`, `delete`, `check`, `list`, `objects`, `subjects`, `repair`) and
 * `catalog` (prints the catalog JSON, no storage).
 *
 * @module
 */

import {
  buildAuthFromEnv,
  describeStorage,
  env,
  isMainModule,
  parseArgs as kitParseArgs,
  pkgVersion as kitPkgVersion,
  serve as kitServe,
  storageFromEnv,
  storageRegistryFrom,
  type StorageRole,
} from "@xtandard/kit/cli";
import type { AnyPermissionsCatalog, SubjectIdentity } from "./catalog.ts";
import type { AnyPermissions } from "./engine.ts";
import type { Actor, CheckResult } from "./schema.ts";
import type { PermissionsStorage } from "./storage/contract.ts";

/** Storage drivers the CLI can build from env. */
export type StorageDriver =
  | "memory"
  | "file"
  | "redis"
  | "postgres"
  | "mongodb"
  | "sqlite"
  | "libsql";

const STORAGE_DRIVERS: readonly StorageDriver[] = [
  "memory",
  "file",
  "redis",
  "postgres",
  "mongodb",
  "sqlite",
  "libsql",
];

/** The actor recorded for CLI-made changes. */
const CLI_ACTOR: Actor = { id: "cli", type: "system", name: "xtandard-permissions CLI" };

/** The storage role: the wrapped drivers' persisted defaults; each `STORAGE_*` env var overrides. */
const STORAGE_ROLE: StorageRole = {
  name: "STORAGE",
  defaults: {
    driver: "file",
    prefix: "xtandard:permissions",
    pgTable: "xtandard_permissions_kv",
    mongoDb: "xtandard_permissions",
    mongoCollection: "permissions_kv",
    sqlitePath: "./.permissions/state.sqlite",
    sqliteTable: "xtandard_permissions_kv",
    libsqlUrl: "file:./.permissions/state.db",
    fileDir: "./.permissions/state",
  },
};

/**
 * This package's wrapped drivers, loaded lazily so optional peers load only when chosen. From
 * TypeScript source (tests, the standalone app) the entries are `./entry-*.ts`; compiled, the
 * sibling `./entry-*.mjs`.
 */
const entry = (name: string) => (): Promise<unknown> => {
  const ext = import.meta.url.endsWith(".ts") ? ".ts" : ".mjs";
  return import(/* @vite-ignore */ new URL(`./entry-${name}${ext}`, import.meta.url).href);
};
const STORAGE_REGISTRY = storageRegistryFrom({
  memory: entry("storage-memory"),
  file: entry("storage-file"),
  redis: entry("storage-redis"),
  postgres: entry("storage-postgres"),
  mongodb: entry("storage-mongodb"),
  sqlite: entry("storage-sqlite"),
  libsql: entry("storage-libsql"),
});

const withDriver = (driver: string) => ({ ...process.env, STORAGE_DRIVER: driver });

/**
 * Build the storage from env (`STORAGE_DRIVER`, default `file`: `./.permissions/state`).
 * Connection-string drivers read `REDIS_URL`, `DATABASE_URL` / `POSTGRES_URL`, `MONGO_URL`,
 * `LIBSQL_URL`, ….
 */
export async function buildStorage(driver: StorageDriver): Promise<PermissionsStorage> {
  return storageFromEnv<PermissionsStorage>({
    role: STORAGE_ROLE,
    drivers: STORAGE_REGISTRY as never,
    env: withDriver(driver),
    allowed: STORAGE_DRIVERS,
  });
}

const isCatalog = (value: unknown): value is AnyPermissionsCatalog =>
  typeof value === "object" &&
  value !== null &&
  "authorization" in value &&
  "assignable" in value &&
  "roles" in value &&
  typeof (value as { isAssignable?: unknown }).isAssignable === "function";

/**
 * Load the catalog module: `export const permissions = definePermissions(…)`, `export const
 * catalog = …`, a default export, or any single exported catalog. Relative paths resolve from the
 * cwd.
 */
export async function loadCatalog(path: string): Promise<AnyPermissionsCatalog> {
  const { resolve } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const mod = (await import(
    /* @vite-ignore */ pathToFileURL(resolve(process.cwd(), path)).href
  )) as Record<string, unknown>;
  for (const key of ["permissions", "catalog", "default"]) {
    const candidate = mod[key];
    if (isCatalog(candidate)) return candidate;
    // `export default { permissions }` (CJS interop): one more level.
    const nested = candidate as Record<string, unknown> | undefined;
    if (nested && typeof nested === "object") {
      for (const inner of ["permissions", "catalog"]) {
        if (isCatalog(nested[inner])) return nested[inner];
      }
    }
  }
  const found = Object.values(mod).filter(isCatalog);
  if (found.length === 1) return found[0]!;
  throw new Error(
    `${path} does not export a catalog: expected \`export const permissions = definePermissions(…)\` (or \`catalog\`, or a default export).`,
  );
}

/** Minimal flag/value argv parser: `--key value`, `--key=value` and boolean flags. */
export function parseArgs(argv: string[]): {
  _: string[];
  flags: Record<string, string | boolean>;
} {
  const { _, flags } = kitParseArgs(argv, {
    short: { h: "help", v: "version" },
    boolean: ["help", "version", "json", "include-expired"],
  });
  return { _: [..._], flags: { ...flags } };
}

const pkgVersion = (): Promise<string> => kitPkgVersion(import.meta.url);

function helpText(version: string): string {
  return `xtandard-permissions v${version} — roles, grants and permission checks

Usage:
  xtandard-permissions <command> --catalog <path> [options]
  npx @xtandard/permissions <command> …     # or: bunx @xtandard/permissions …

Commands:
  serve [--port <n>] [--role-source stored|external]
                                    Run the admin panel + HTTP API (no Docker). external: the
                                    auth provider owns roles (role changes refused, 409).
  check --path <path> [--subject <id>] [--role <role>] [--data '<json>']
                                    Print the decision with reasons (exit 2 when denied).
                                    No --subject: a guest (or --role alone: the bare role).
  grant --subject <id> --permission <p> [--reason <text>] [--expires-at <iso>]
                                    Grant an assignable permission (idempotent).
  revoke --subject <id> --permission <p> [--reason <text>]
                                    Revoke it (idempotent).
  list [--subject <id>] [--permission <p>] [--include-expired] [--json]
                                    List grants.
  history [--subject <id>] [--limit <n>] [--cursor <c>] [--json]
                                    Grant / revoke / role history, newest first.
  catalog                           Print the catalog JSON (roles, permissions, paths; no storage).

Relationships (ReBAC; the catalog needs \`relations\`):
  rel write --object <type:id> --relation <r> --subject <ref> [--reason <text>]
                                    Store a relationship (idempotent). <ref>: user:ana,
                                    group:eng#member or user:*.
  rel delete --object <type:id> --relation <r> --subject <ref> [--reason <text>]
                                    Delete it (idempotent).
  rel check --subject <ref> --relation <r> --object <type:id>
                                    Print { allowed, path } (exit 2 when denied).
  rel list [--object <type:id|type>] [--relation <r>] [--subject <ref>] [--limit <n>] [--cursor <c>] [--json]
                                    Stored relationships.
  rel objects --subject <ref> --relation <r> --type <type>
                                    Objects of <type> on which <ref> has <r>.
  rel subjects --object <type:id> --relation <r> [--type <type>]
                                    Subjects with <r> on <object> (usersets expanded).
  rel repair                        Restore lost reverse-index keys.

Global options:
  --catalog <path>                  Module exporting \`permissions\` (or \`catalog\`, or default).
                                    Env: PERMISSIONS_CATALOG.
  --storage <driver>                ${STORAGE_DRIVERS.join(" | ")}  (env STORAGE_DRIVER, default file)
  --json                            Machine-readable output (check / grant / revoke print JSON anyway).
  -h, --help                        Show this help.
  -v, --version                     Print the version.

Environment variables
  Storage:
    STORAGE_DRIVER                   see above (Docker default: memory)
    REDIS_URL, STORAGE_PREFIX        redis://localhost:6379, key namespace     (redis)
    DATABASE_URL | POSTGRES_URL      postgres://…                              (postgres)
    STORAGE_PG_TABLE                 default xtandard_permissions_kv           (postgres)
    MONGO_URL, MONGO_DB, STORAGE_MONGO_COLLECTION                              (mongodb)
    STORAGE_FILE_DIR                 default ./.permissions/state              (file)
    STORAGE_SQLITE_PATH              default ./.permissions/state.sqlite       (sqlite, Bun only)
    LIBSQL_URL, LIBSQL_AUTH_TOKEN                                              (libsql)

  Server (\`serve\` / standalone):
    PORT            3000        Port to listen on (or --port).
    BASE_PATH       ""          URL prefix, e.g. "/permissions".
    TITLE                       Navbar wordmark.
    LOGO_URL                    Logo image URL.
    READONLY        1|true      Block grants and role changes (423).
    PERMISSIONS_ROLE_SOURCE     stored|external (or --role-source; default stored).
    AUTH_MODE       none|basic  Authentication mode (default none).
    AUTH_USERNAME   admin       Username for basic auth.
    AUTH_ROLE       admin       Panel role of that user (viewer | manager | admin).
    AUTH_PASSWORD_HASH          scrypt hash (preferred).
    AUTH_PASSWORD               Plaintext password (dev only).

Examples:
  # Quick local panel (file storage, no auth):
  npx @xtandard/permissions serve --catalog ./src/permissions.ts --port 3006

  # Support: temporary refund rights for one user:
  xtandard-permissions grant --catalog ./permissions.ts --subject user_42 \\
    --permission billing:refund --expires-at 2026-12-31T00:00:00Z --reason "ticket #123"

  # CI smoke test against production state (exit 2 when denied):
  STORAGE_DRIVER=redis REDIS_URL=redis://… \\
    xtandard-permissions check --catalog ./permissions.ts --subject user_42 --path billing.refund

Docs: https://github.com/xantiagoma/xtandard-permissions
`;
}

const str = (v: string | boolean | undefined): string | undefined =>
  typeof v === "string" ? v : undefined;

function int(flags: Record<string, string | boolean>, key: string): number | undefined {
  const raw = str(flags[key]);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new UsageError(`--${key} must be an integer, got "${raw}"`);
  return n;
}

function jsonFlag(flags: Record<string, string | boolean>, key: string): unknown {
  const raw = str(flags[key]);
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new UsageError(`Invalid --${key}: expected JSON (e.g. '{"authorId":"u1"}').`);
  }
}

function required(flags: Record<string, string | boolean>, keys: string[], usage: string): void {
  const missing = keys.filter((k) => typeof flags[k] !== "string");
  if (missing.length) {
    throw new UsageError(`Missing ${missing.map((k) => `--${k}`).join(", ")}\nUsage: ${usage}`);
  }
}

/** A usage problem: printed without the "Error:" prefix, exit code 1. */
class UsageError extends Error {}

const print = (value: unknown): void => {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
};

const COMMANDS = ["serve", "check", "grant", "revoke", "list", "history", "rel", "catalog"];
const REL_COMMANDS = ["write", "delete", "check", "list", "objects", "subjects", "repair"];

/** Entry point. Returns the process exit code (0 ok, 1 error, 2 denied). */
export async function run(argv: string[]): Promise<number> {
  const { _, flags } = parseArgs(argv);
  const command = _[0];

  if (flags.version === true || command === "version") {
    process.stdout.write(`${await pkgVersion()}\n`);
    return 0;
  }
  const wantsHelp = flags.help === true || command === "help";
  if (!command || wantsHelp) {
    process.stdout.write(helpText(await pkgVersion()));
    return wantsHelp ? 0 : 1;
  }
  if (!COMMANDS.includes(command)) {
    process.stderr.write(`Unknown command: ${command}\n\n${helpText(await pkgVersion())}`);
    return 1;
  }

  let engine: AnyPermissions | undefined;
  try {
    const catalogPath = str(flags.catalog) ?? env("PERMISSIONS_CATALOG");
    if (!catalogPath) {
      throw new UsageError(
        "Missing --catalog <path> (or PERMISSIONS_CATALOG): a module exporting your catalog.",
      );
    }
    const catalog = await loadCatalog(catalogPath);

    if (command === "catalog") {
      const { catalogView } = await import("./server/routes.ts");
      print(catalogView(catalog));
      return 0;
    }

    const raw = str(flags.storage) ?? env("STORAGE_DRIVER");
    if (raw && !(STORAGE_DRIVERS as readonly string[]).includes(raw)) {
      throw new Error(
        `Unknown storage driver "${raw}" (expected one of: ${STORAGE_DRIVERS.join(", ")})`,
      );
    }
    const storageDriver = (raw || "file") as StorageDriver;
    const storage = await buildStorage(storageDriver);

    if (command === "serve") return await serve({ catalog, storage, storageDriver, flags });

    const { createPermissions } = await import("./engine.ts");
    engine = createPermissions({ catalog, storage, cache: false }) as AnyPermissions;

    switch (command) {
      case "check": {
        required(flags, ["path"], "check --path <path> [--subject <id>] [--role <role>]");
        const { serializeCheck } = await import("./server/routes.ts");
        const subjectId = str(flags.subject);
        const role = str(flags.role);
        if (role !== undefined && !catalog.isRole(role)) {
          throw new Error(`Unknown role "${role}" (expected one of: ${catalog.roles.join(", ")})`);
        }
        let subject: SubjectIdentity | null = null;
        if (subjectId) subject = { id: subjectId, ...(role !== undefined ? { role } : {}) };
        else if (role !== undefined && role !== catalog.guestRole) {
          subject = { id: "\u0000role-preview", role };
        }
        const ability = await engine.ability(subject);
        let result = (await ability.checkAsync(
          str(flags.path)!,
          jsonFlag(flags, "data"),
        )) as CheckResult;
        if (subject && !subjectId) result = { ...result, subject: null };
        print(serializeCheck(result));
        return result.allowed ? 0 : 2;
      }
      case "grant": {
        required(flags, ["subject", "permission"], "grant --subject <id> --permission <p>");
        const reason = str(flags.reason);
        const expiresAt = str(flags["expires-at"]);
        print(
          await engine.grant({
            subject: str(flags.subject)!,
            permission: str(flags.permission)!,
            actor: CLI_ACTOR,
            ...(reason !== undefined ? { reason } : {}),
            ...(expiresAt !== undefined ? { expiresAt } : {}),
          }),
        );
        return 0;
      }
      case "revoke": {
        required(flags, ["subject", "permission"], "revoke --subject <id> --permission <p>");
        const reason = str(flags.reason);
        print(
          await engine.revoke({
            subject: str(flags.subject)!,
            permission: str(flags.permission)!,
            actor: CLI_ACTOR,
            ...(reason !== undefined ? { reason } : {}),
          }),
        );
        return 0;
      }
      case "list": {
        const subject = str(flags.subject);
        const permission = str(flags.permission);
        const grants = await engine.list({
          ...(subject !== undefined ? { subject } : {}),
          ...(permission !== undefined ? { permission } : {}),
          ...(flags["include-expired"] === true ? { includeExpired: true } : {}),
        });
        if (flags.json === true) {
          print(grants);
          return 0;
        }
        if (grants.length === 0) process.stdout.write("No grants.\n");
        for (const g of grants) {
          const extra = [
            g.grantedBy ? `by ${g.grantedBy}` : "",
            g.expiresAt ? `until ${g.expiresAt}` : "",
            g.reason ? `"${g.reason}"` : "",
          ].filter(Boolean);
          process.stdout.write(
            `${g.subject}  ${g.permission}${extra.length ? `  (${extra.join(", ")})` : ""}\n`,
          );
        }
        return 0;
      }
      case "history": {
        const subject = str(flags.subject);
        const cursor = str(flags.cursor);
        const limit = int(flags, "limit");
        const page = await engine.history({
          ...(subject !== undefined ? { subject } : {}),
          ...(limit !== undefined ? { limit } : {}),
          ...(cursor !== undefined ? { cursor } : {}),
        });
        if (flags.json === true) {
          print(page);
          return 0;
        }
        if (page.entries.length === 0) process.stdout.write("No history.\n");
        for (const e of page.entries) {
          const what =
            e.type === "role"
              ? `role ${e.previousRole ?? "—"} → ${e.role ?? "—"}`
              : e.type === "relate" || e.type === "unrelate"
                ? `${e.type} ${e.object}#${e.relation}`
                : `${e.type} ${e.permission}`;
          process.stdout.write(
            `${e.at}  ${e.subject}  ${what}  by ${e.actor ?? "system"}${e.reason ? `  "${e.reason}"` : ""}\n`,
          );
        }
        if (page.nextCursor) process.stdout.write(`… more (--cursor ${page.nextCursor})\n`);
        return 0;
      }
      case "rel":
        return await rel(engine, _[1], flags);
    }
    return 1;
  } catch (err) {
    if (err instanceof UsageError) {
      process.stderr.write(`${err.message}\n`);
      return 1;
    }
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  } finally {
    await engine?.close().catch(() => {});
  }
}

/** The `rel` subcommands (relationships, ADR 0013). Returns the exit code. */
async function rel(
  engine: AnyPermissions,
  sub: string | undefined,
  flags: Record<string, string | boolean>,
): Promise<number> {
  if (!sub || !REL_COMMANDS.includes(sub)) {
    throw new UsageError(
      `Usage: rel <${REL_COMMANDS.join(" | ")}> … (see --help)${sub ? `\nUnknown: rel ${sub}` : ""}`,
    );
  }
  const tuple = (usage: string) => {
    required(flags, ["object", "relation", "subject"], usage);
    const reason = str(flags.reason);
    return {
      object: str(flags.object)!,
      relation: str(flags.relation)!,
      subject: str(flags.subject)!,
      actor: CLI_ACTOR,
      ...(reason !== undefined ? { reason } : {}),
    };
  };
  switch (sub) {
    case "write":
      print(
        await engine.writeRelationship(
          tuple("rel write --object <o> --relation <r> --subject <s>"),
        ),
      );
      return 0;
    case "delete":
      print(
        await engine.deleteRelationship(
          tuple("rel delete --object <o> --relation <r> --subject <s>"),
        ),
      );
      return 0;
    case "check": {
      required(
        flags,
        ["subject", "relation", "object"],
        "rel check --subject <s> --relation <r> --object <o>",
      );
      const result = await engine.checkRelation({
        subject: str(flags.subject)!,
        relation: str(flags.relation)!,
        object: str(flags.object)!,
      } as never);
      print(result);
      return result.allowed ? 0 : 2;
    }
    case "list": {
      const query: Record<string, unknown> = {};
      for (const key of ["object", "relation", "subject", "cursor"]) {
        const value = str(flags[key]);
        if (value !== undefined) query[key] = value;
      }
      const limit = int(flags, "limit");
      if (limit !== undefined) query.limit = limit;
      const page = await engine.readRelationships(query);
      if (flags.json === true) {
        print(page);
        return 0;
      }
      if (page.relationships.length === 0) process.stdout.write("No relationships.\n");
      for (const r of page.relationships) {
        const extra = [
          r.createdBy ? `by ${r.createdBy}` : "",
          r.reason ? `"${r.reason}"` : "",
        ].filter(Boolean);
        process.stdout.write(
          `${r.object}#${r.relation}  ${r.subject}${extra.length ? `  (${extra.join(", ")})` : ""}\n`,
        );
      }
      if (page.nextCursor) process.stdout.write(`… more (--cursor ${page.nextCursor})\n`);
      return 0;
    }
    case "objects": {
      required(
        flags,
        ["subject", "relation", "type"],
        "rel objects --subject <s> --relation <r> --type <t>",
      );
      const objects = await engine.listObjects({
        subject: str(flags.subject)!,
        relation: str(flags.relation)!,
        type: str(flags.type)!,
      } as never);
      if (flags.json === true) print({ objects });
      else process.stdout.write(objects.length ? `${objects.join("\n")}\n` : "None.\n");
      return 0;
    }
    case "subjects": {
      required(
        flags,
        ["object", "relation"],
        "rel subjects --object <o> --relation <r> [--type <t>]",
      );
      const type = str(flags.type);
      const subjects = await engine.listRelationSubjects({
        object: str(flags.object)!,
        relation: str(flags.relation)!,
        ...(type !== undefined ? { type } : {}),
      } as never);
      if (flags.json === true) print({ subjects });
      else process.stdout.write(subjects.length ? `${subjects.join("\n")}\n` : "None.\n");
      return 0;
    }
    case "repair":
      print(await engine.repairRelationships());
      return 0;
  }
  return 1;
}

/** The `serve` command: panel + API on `PORT`; never resolves while serving. */
async function serve(input: {
  catalog: AnyPermissionsCatalog;
  storage: PermissionsStorage;
  storageDriver: StorageDriver;
  flags: Record<string, string | boolean>;
}): Promise<number> {
  const portFlag = str(input.flags.port);
  const roleSource = str(input.flags["role-source"]) || env("PERMISSIONS_ROLE_SOURCE") || "stored";
  if (roleSource !== "stored" && roleSource !== "external") {
    throw new UsageError(`--role-source must be "stored" or "external", got "${roleSource}"`);
  }
  const { createFetchHandler } = await import("./server/create-fetch-handler.ts");
  const { DEFAULT_ROLE_POLICY } = await import("./authorization/roles.ts");
  const { isMutatingAction } = await import("./authorization/contract.ts");
  const { auth, authorization } = await buildAuthFromEnv({
    realm: "xtandard-permissions",
    roles: { policy: DEFAULT_ROLE_POLICY, actions: { isMutatingAction } },
    name: "xtandard/permissions",
  });

  return await kitServe({
    name: "xtandard/permissions",
    ...(portFlag ? { port: Number(portFlag) } : {}),
    buildPanel: async ({ basePath, title, logoUrl, readonly }) =>
      createFetchHandler({
        catalog: input.catalog,
        storage: input.storage,
        basePath,
        title: title ?? "@xtandard/permissions",
        ...(logoUrl ? { logoUrl } : {}),
        readonly,
        roleSource,
        auth,
        authorization,
      }),
    banner: async () => [
      `storage: ${await describeStorage(STORAGE_ROLE, {
        env: withDriver(input.storageDriver),
        allowed: STORAGE_DRIVERS,
      })}`,
      `roles: ${roleSource === "external" ? "external (owned by the auth provider)" : "stored"}`,
    ],
  });
}

// Run when executed directly (`bun src/cli.ts`, `node dist/cli.mjs`); the bin wrapper, the
// standalone app and tests import `run` instead.
if (isMainModule({ url: import.meta.url })) {
  run(process.argv.slice(2)).then((code) => process.exit(code));
}
