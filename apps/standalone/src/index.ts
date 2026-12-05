/**
 * Standalone `@xtandard/permissions` server: what the Docker image runs.
 *
 * Delegates to the CLI's `serve` command (panel + HTTP API, configured via environment variables,
 * `/healthcheck` included), overriding only the defaults: containers default to `memory` storage
 * (ephemeral demo mode) where the bare CLI defaults to `file`, and to the bundled example catalog
 * when `PERMISSIONS_CATALOG` is unset. Mount your own catalog module and point
 * `PERMISSIONS_CATALOG` at it for real use.
 */

// In-repo app: imports the library from source (Bun runs TS directly), so the image needs no
// compiled lib, only the UI bundle (dist/ui) when there is one.
process.env.STORAGE_DRIVER ||= "memory";
if (!process.env.PERMISSIONS_CATALOG) {
  process.env.PERMISSIONS_CATALOG = new URL("./permissions.example.ts", import.meta.url).pathname;
  console.warn(
    "[xtandard/permissions] PERMISSIONS_CATALOG is unset: serving the bundled example catalog.",
  );
}

const { run } = await import("../../../src/cli.ts");

run(["serve"]).then(
  (code) => process.exit(code),
  (err) => {
    console.error("[xtandard/permissions] failed to start:", err);
    process.exit(1);
  },
);
