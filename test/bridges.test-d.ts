import { expectTypeOf, test } from "vitest";
import {
  auditHooks,
  PERMISSIONS_AUDIT_ACTIONS,
  permissionsAuditActions,
  type PermissionsAuditAction,
} from "../src/entry-bridges-audit.ts";

// The shape of `@xtandard/audit`'s `defineActions` (0.2): `<const T extends ActionMap>(actions: T) => T`
// with `ActionMap = Record<string, ActionSpec>`. Kept structural: permissions never depends on audit.
interface ActionSpec {
  metadata?: { readonly "~standard": unknown };
  description?: string;
  group?: string;
  targets?: string[];
  schema?: unknown;
  outcome?: "success" | "failure";
  deprecated?: boolean;
}
declare function defineActions<const T extends Record<string, ActionSpec>>(actions: T): T;

test("PERMISSIONS_AUDIT_ACTIONS spreads into defineActions with the app's own actions", () => {
  const actions = defineActions({
    "invoice.paid": { targets: ["invoice"] },
    ...PERMISSIONS_AUDIT_ACTIONS,
  });
  expectTypeOf<keyof typeof actions>().toEqualTypeOf<"invoice.paid" | PermissionsAuditAction>();
  expectTypeOf<PermissionsAuditAction>().toEqualTypeOf<
    | "permissions.granted"
    | "permissions.revoked"
    | "permissions.role_changed"
    | "permissions.relationship_written"
    | "permissions.relationship_deleted"
  >();
});

test("permissionsAuditActions(prefix) keys follow the prefix", () => {
  const actions = defineActions({ ...permissionsAuditActions("acl.") });
  expectTypeOf<keyof typeof actions>().toEqualTypeOf<PermissionsAuditAction<"acl.">>();
  // @ts-expect-error — the default-prefix name is not in a renamed catalog
  void actions["permissions.granted"];
});

test("auditHooks accepts a core typed by its action catalog", () => {
  // `createAuditCore({ actions })`'s `record` only takes the catalog's actions.
  type Input = {
    tenant?: string;
    action: PermissionsAuditAction | "invoice.paid";
    actor: { id: string };
  };
  const typedCore = { record: async (_input: Input) => ({ id: "evt_1" }) };
  auditHooks(typedCore);
  auditHooks({ record: (_input: { action: string }) => undefined });
});

test("auditHooks takes the real @xtandard/audit core and buffered recorder, typed or not, with no cast", async () => {
  // Type-only: permissions never imports @xtandard/audit at runtime (ADR 0011); a devDependency here.
  type Audit = typeof import("@xtandard/audit");
  type Storage = Parameters<Audit["createAuditCore"]>[0]["storage"];
  const { createAuditCore, createRecorder, defineActions } = {} as Audit;
  const storage = {} as Storage;

  const actions = defineActions({
    "invoice.paid": { targets: ["invoice"] },
    ...PERMISSIONS_AUDIT_ACTIONS,
  });
  const typed = createAuditCore({ storage, actions });
  auditHooks(typed); // record(): Promise
  auditHooks(createRecorder(typed)); // record(): void (buffered)
  auditHooks(createAuditCore({ storage }));
  auditHooks(createRecorder(createAuditCore({ storage })));

  expectTypeOf(PERMISSIONS_AUDIT_ACTIONS).toExtend<import("@xtandard/audit").AuditActionSpecs>();
});

test("anything typed as @xtandard/audit's own AuditRecorderLike (0.3.1) passes too", () => {
  const recorder = {} as import("@xtandard/audit").AuditRecorderLike;
  auditHooks(recorder);
  // A test double typed against audit's RecordInput.
  auditHooks({ record: (_input: import("@xtandard/audit").RecordInput) => undefined });
});
