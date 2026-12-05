// ECOSYSTEM: combine an entitlement (what the plan pays for) with a permission (who you are) by
// loading the entitlement first and passing it to the synchronous rules as `ctx`.
import { createPermissions, definePermissions } from "@xtandard/permissions";
import { createMemoryStorage } from "@xtandard/permissions/storage/memory";

// The part of an `@xtandard/entitlements` engine this uses (`createEntitlements(...)`).
declare const ent: { check(customer: string, feature: string): Promise<{ allowed: boolean }> };
declare const org: { id: string };

interface Ctx {
  plan: { pdfExport: boolean };
}

const catalog = definePermissions<{ report: ["view", "exportPdf"] }, Ctx>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["report:export"],
  rules: {
    guest: () => ({ report: { view: false, exportPdf: false } }),
    member: ({ permissions, ctx }, { hasPermission }) => ({
      report: {
        view: true,
        exportPdf: ctx.plan.pdfExport && hasPermission(permissions, "report:export"),
      },
    }),
    admin: ({ ctx }) => ({ report: { view: true, exportPdf: ctx.plan.pdfExport } }),
  },
});

const perms = createPermissions({ catalog, storage: createMemoryStorage() });

const pdfExport = (await ent.check(org.id, "export_pdf")).allowed;
const ability = await perms.ability(
  { id: "user_1", role: "admin" },
  { ctx: { plan: { pdfExport } } },
);
ability.can("report.exportPdf"); // the plan pays for it AND the role allows it

// `ctx` is required on every check when the catalog declares one:
await perms.can("user_1", "report.view", undefined, { ctx: { plan: { pdfExport } } });
