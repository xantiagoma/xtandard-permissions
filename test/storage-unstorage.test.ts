import { createStorage } from "unstorage";
import { describe, expect, test } from "vitest";
import { createUnstorageStorage } from "../src/storage/unstorage.ts";
import { runGrantContractTests } from "./grant-contract.ts";
import { runRelationshipContractTests } from "./relationship-contract.ts";
import { runStorageContractTests } from "./storage-contract.ts";

runStorageContractTests(
  "unstorage (memory driver)",
  () => createUnstorageStorage({ storage: createStorage() }),
  { t: { describe, test, expect }, capabilities: { compareAndSwap: false, watch: false } },
);

runGrantContractTests(
  "unstorage (memory driver)",
  () => createUnstorageStorage({ storage: createStorage() }),
  { t: { describe, test, expect } },
);
runRelationshipContractTests(
  "unstorage (memory driver)",
  () => createUnstorageStorage({ storage: createStorage() }),
  { t: { describe, test, expect } },
);
