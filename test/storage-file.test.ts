import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, test } from "vitest";
import { isCompareAndSwap, isWatchable } from "../src/storage/contract.ts";
import { clearFileStorage, createFileStorage } from "../src/storage/file.ts";
import { runGrantContractTests } from "./grant-contract.ts";
import { runRelationshipContractTests } from "./relationship-contract.ts";
import { runStorageContractTests } from "./storage-contract.ts";

const roots: string[] = [];

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "xtandard-permissions-file-"));
  roots.push(dir);
  return join(dir, "store");
}

afterAll(async () => {
  await Promise.all(roots.map((dir) => clearFileStorage({ dir })));
});

runStorageContractTests("file", () => createFileStorage({ dir: freshDir() }), {
  t: { describe, test, expect },
  capabilities: { compareAndSwap: true, watch: { settleMs: 150 } },
});

runGrantContractTests("file", () => createFileStorage({ dir: freshDir() }), {
  t: { describe, test, expect },
});
runRelationshipContractTests("file", () => createFileStorage({ dir: freshDir() }), {
  t: { describe, test, expect },
});

describe("file storage (permissions entry)", () => {
  it("is watchable and compare-and-swap capable", () => {
    const storage = createFileStorage({ dir: freshDir() });
    expect(isWatchable(storage)).toBe(true);
    expect(isCompareAndSwap(storage)).toBe(true);
  });

  it("clearFileStorage removes everything", async () => {
    const dir = freshDir();
    const storage = createFileStorage({ dir });
    await storage.setItem("perm/subjects/a", { v: 1 });
    await clearFileStorage({ dir });
    expect(await storage.getKeys("perm/")).toEqual([]);
  });

  it("maps keys to encoded, case-distinct files", async () => {
    const dir = freshDir();
    await createFileStorage({ dir }).setItem("perm/subjects/Ann", { v: 7 });
    const { readdir } = await import("node:fs/promises");
    expect(await readdir(join(dir, "perm", "subjects"))).toEqual(["^ann.json"]);
    expect(await createFileStorage({ dir }).getItem("perm/subjects/Ann")).toEqual({ v: 7 });
  });
});
