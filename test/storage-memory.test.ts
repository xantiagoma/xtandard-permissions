import { describe, expect, it, test } from "vitest";
import { createMemoryStorage } from "../src/storage/memory.ts";
import { isCompareAndSwap, isWatchable } from "../src/storage/contract.ts";
import { runGrantContractTests } from "./grant-contract.ts";
import { runRelationshipContractTests } from "./relationship-contract.ts";
import { runStorageContractTests } from "./storage-contract.ts";

runStorageContractTests("memory", () => createMemoryStorage(), {
  t: { describe, test, expect },
  capabilities: { compareAndSwap: true, watch: true },
});

runGrantContractTests("memory", () => createMemoryStorage(), { t: { describe, test, expect } });
runRelationshipContractTests("memory", () => createMemoryStorage(), {
  t: { describe, test, expect },
});

describe("memory storage (permissions entry)", () => {
  it("is watchable and compare-and-swap capable, and takes seed data", async () => {
    const storage = createMemoryStorage({ initial: { "perm/seed": { a: 1 } } });
    expect(isWatchable(storage)).toBe(true);
    expect(isCompareAndSwap(storage)).toBe(true);
    expect(await storage.getItem("perm/seed")).toEqual({ a: 1 });
  });
});
