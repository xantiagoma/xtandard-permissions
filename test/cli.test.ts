import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { buildStorage, loadCatalog, parseArgs, run } from "../src/cli.ts";

let out = "";
let err = "";
let dir = "";
beforeEach(() => {
  out = "";
  err = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    err += String(chunk);
    return true;
  });
  // A file store per test: every command is a separate engine, like separate invocations.
  dir = mkdtempSync(join(tmpdir(), "xtp-cli-"));
  process.env.STORAGE_DRIVER = "file";
  process.env.STORAGE_FILE_DIR = dir;
  delete process.env.PERMISSIONS_CATALOG;
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.STORAGE_DRIVER;
  delete process.env.STORAGE_FILE_DIR;
});

const CATALOG = "test/fixtures.ts";
const cli = (...argv: string[]) => run([...argv, "--catalog", CATALOG]);
const json = <T = Record<string, any>>() => JSON.parse(out) as T;
const reset = () => {
  out = "";
  err = "";
};

describe("cli basics", () => {
  test("help / version / unknown command", async () => {
    expect(await run(["--help"])).toBe(0);
    expect(out).toContain("xtandard-permissions v");
    expect(out).toContain("revoke --subject <id> --permission <p>");
    reset();
    expect(await run([])).toBe(1);
    expect(out).toContain("Commands:");
    reset();
    expect(await run(["-v"])).toBe(0);
    expect(out.trim()).toMatch(/^\d+\.\d+\.\d+|unknown$/);
    expect(await run(["nope"])).toBe(1);
    expect(err).toContain("Unknown command: nope");
  });

  test("serve rejects an unknown --role-source before listening", async () => {
    expect(await cli("serve", "--role-source", "provider")).toBe(1);
    expect(err).toContain('--role-source must be "stored" or "external"');
    expect(out + err).not.toContain("Listening");
  });

  test("a catalog is required and must export one", async () => {
    expect(await run(["catalog"])).toBe(1);
    expect(err).toContain("Missing --catalog");
    const bad = join(dir, "bad.mjs");
    writeFileSync(bad, "export const nothing = 1;\n");
    expect(await run(["catalog", "--catalog", bad])).toBe(1);
    expect(err).toContain("does not export a catalog");
  });

  test("PERMISSIONS_CATALOG works like --catalog; export names", async () => {
    process.env.PERMISSIONS_CATALOG = CATALOG;
    expect(await run(["catalog"])).toBe(0);
    expect(json().paths).toContain("post.publish");
    // fixtures export both `catalog` and `directCatalog`: `catalog` wins by name.
    expect((await loadCatalog(CATALOG)).roles).toEqual(["guest", "member", "editor", "admin"]);
    const named = join(dir, "named.ts");
    writeFileSync(
      named,
      `import { directCatalog } from "${join(process.cwd(), "test/fixtures.ts")}";\nexport const permissions = directCatalog;\n`,
    );
    expect((await loadCatalog(named)).directGrants).toBe(true);
    const single = join(dir, "single.ts");
    writeFileSync(
      single,
      `import { directCatalog } from "${join(process.cwd(), "test/fixtures.ts")}";\nexport const mine = directCatalog;\n`,
    );
    expect((await loadCatalog(single)).directGrants).toBe(true);
  });

  test("parseArgs: boolean flags never eat a value", () => {
    expect(parseArgs(["list", "--json", "--subject", "u1", "--include-expired"])).toEqual({
      _: ["list"],
      flags: { json: true, subject: "u1", "include-expired": true },
    });
  });

  test("unknown storage driver", async () => {
    expect(await cli("list", "--storage", "nope")).toBe(1);
    expect(err).toContain('Unknown storage driver "nope"');
  });

  test("buildStorage builds the memory driver", async () => {
    const storage = await buildStorage("memory");
    await storage.setItem("k", { a: 1 });
    expect(await storage.getItem("k")).toEqual({ a: 1 });
  });
});

describe("cli commands", () => {
  test("grant → list → check → revoke → history, persisted across invocations", async () => {
    expect(
      await cli("grant", "--subject", "u1", "--permission", "billing:refund", "--reason", "ticket"),
    ).toBe(0);
    expect(json()).toMatchObject({ created: true, grant: { grantedBy: "cli", reason: "ticket" } });
    reset();
    expect(await cli("list")).toBe(0);
    expect(out).toContain("u1  billing:refund  (by cli");
    reset();
    expect(await cli("list", "--subject", "u1", "--json")).toBe(0);
    expect(json<unknown[]>()).toHaveLength(1);
    reset();
    expect(await cli("check", "--subject", "u1", "--path", "billing.refund")).toBe(0);
    expect(json()).toMatchObject({ allowed: true, reason: "role-rule" });
    reset();
    expect(await cli("revoke", "--subject", "u1", "--permission", "billing:refund")).toBe(0);
    expect(json().removed).toBe(true);
    reset();
    expect(await cli("check", "--subject", "u1", "--path", "billing.refund")).toBe(2);
    expect(json().allowed).toBe(false);
    reset();
    expect(await cli("history", "--subject", "u1")).toBe(0);
    expect(out).toMatch(/u1 {2}revoke billing:refund {2}by cli/);
    expect(out).toMatch(/u1 {2}grant billing:refund {2}by cli {2}"ticket"/);
    reset();
    expect(await cli("history", "--limit", "1", "--json")).toBe(0);
    expect(json().entries).toHaveLength(1);
    expect(json().nextCursor).toEqual(expect.any(String));
    reset();
    expect(await cli("list")).toBe(0);
    expect(out).toBe("No grants.\n");
  });

  test("check: guest, bare role, data, rule errors as strings, bad input", async () => {
    expect(await cli("check", "--path", "post.read")).toBe(0);
    expect(json()).toMatchObject({ subject: null, role: "guest" });
    reset();
    expect(await cli("check", "--role", "admin", "--path", "post.delete")).toBe(0);
    expect(json()).toMatchObject({ subject: null, role: "admin", allowed: true });
    reset();
    const data = JSON.stringify({ id: "p", authorId: "u1" });
    expect(await cli("check", "--subject", "u1", "--path", "post.publish", "--data", data)).toBe(0);
    reset();
    expect(await cli("check", "--subject", "u1", "--path", "post.publish")).toBe(2);
    expect(json()).toMatchObject({ reason: "rule-threw" });
    expect(typeof json().explanation.error).toBe("string");
    reset();
    expect(await cli("check", "--path", "post.read", "--data", "{nope")).toBe(1);
    expect(err).toContain("Invalid --data");
    expect(await cli("check", "--role", "root", "--path", "post.read")).toBe(1);
    expect(err).toContain('Unknown role "root"');
    expect(await cli("check")).toBe(1);
    expect(err).toContain("Missing --path");
  });

  test("domain errors exit 1 with a message", async () => {
    expect(await cli("grant", "--subject", "u1", "--permission", "nope")).toBe(1);
    expect(err).toContain("Unknown permission");
    expect(await cli("grant", "--subject", "u1")).toBe(1);
    expect(err).toContain("Missing --permission");
    expect(await cli("history", "--limit", "x")).toBe(1);
    expect(err).toContain("--limit must be an integer");
  });

  test("expiring grants: --expires-at and --include-expired", async () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    expect(
      await cli("grant", "--subject", "u2", "--permission", "post:moderate", "--expires-at", soon),
    ).toBe(0);
    expect(json().grant.expiresAt).toBe(soon);
    reset();
    expect(await cli("list", "--include-expired", "--json")).toBe(0);
    expect(json<unknown[]>()).toHaveLength(1);
  });
});

describe("cli rel", () => {
  const rel = (...argv: string[]) => run(["rel", ...argv, "--catalog", "test/rebac-catalog.ts"]);

  test("write / list / check / objects / subjects / delete / repair", async () => {
    expect(
      await rel("write", "--object", "group:eng", "--relation", "member", "--subject", "user:ana"),
    ).toBe(0);
    expect(json().created).toBe(true);
    reset();
    expect(
      await rel(
        "write",
        "--object",
        "doc:1",
        "--relation",
        "editor",
        "--subject",
        "group:eng#member",
        "--reason",
        "team",
      ),
    ).toBe(0);
    expect(json().relationship).toMatchObject({ createdBy: "cli", reason: "team" });
    reset();
    expect(await rel("list", "--object", "doc:1")).toBe(0);
    expect(out).toContain('doc:1#editor  group:eng#member  (by cli, "team")');
    reset();
    expect(
      await rel("check", "--subject", "user:ana", "--relation", "viewer", "--object", "doc:1"),
    ).toBe(0);
    expect(json().path.at(-1)).toBe("user:ana");
    reset();
    expect(
      await rel("check", "--subject", "user:bob", "--relation", "viewer", "--object", "doc:1"),
    ).toBe(2);
    reset();
    expect(
      await rel("objects", "--subject", "user:ana", "--relation", "viewer", "--type", "doc"),
    ).toBe(0);
    expect(out).toBe("doc:1\n");
    reset();
    expect(await rel("subjects", "--object", "doc:1", "--relation", "editor", "--json")).toBe(0);
    expect(json()).toEqual({ subjects: ["user:ana"] });
    reset();
    expect(await rel("repair")).toBe(0);
    expect(json()).toEqual({ scanned: 2, restored: 0, removed: 0 });
    reset();
    expect(
      await rel(
        "delete",
        "--object",
        "doc:1",
        "--relation",
        "editor",
        "--subject",
        "group:eng#member",
      ),
    ).toBe(0);
    expect(json().removed).toBe(true);
    reset();
    expect(await run(["history", "--catalog", "test/rebac-catalog.ts"])).toBe(0);
    expect(out).toContain("unrelate doc:1#editor");
  });

  test("usage errors and schema errors", async () => {
    expect(await rel("nope")).toBe(1);
    expect(err).toContain("Unknown: rel nope");
    reset();
    expect(await rel("write", "--object", "doc:1")).toBe(1);
    expect(err).toContain("Missing --relation, --subject");
    reset();
    expect(
      await rel("write", "--object", "doc:1", "--relation", "viewer", "--subject", "folder:x"),
    ).toBe(1);
    expect(err).toContain("doesn't allow");
  });
});
