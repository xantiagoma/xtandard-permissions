/**
 * The ecosystem example's catalog: reports whose PDF export needs **both** a
 * plan that pays for it (an `@xtandard/entitlements` decision, passed to the
 * rules as `ctx`) and a role or grant that allows it (this library), plus the
 * paths that authorize another xtandard panel (`integrations.*`).
 */
import { definePermissions } from "@xtandard/permissions/catalog";

/** App facts the rules read, loaded before the (synchronous) check. */
export interface Ctx {
  /** What the subject's organization's plan includes (from entitlements). */
  plan: { pdfExport: boolean };
}

export const catalog = definePermissions<
  { report: ["view", "exportPdf"]; integrations: ["view", "manage"] },
  Ctx
>()({
  roles: ["guest", "member", "admin"],
  guestRole: "guest",
  defaultRole: "member",
  assignable: ["report:export"],
  labels: { permissions: { "report:export": "Export reports" } },
  rules: {
    guest: () => ({
      report: { view: false, exportPdf: false },
      integrations: { view: false, manage: false },
    }),
    member: ({ permissions, ctx }, { hasPermission }) => ({
      report: {
        view: true,
        // The plan pays for it AND this member was granted it.
        exportPdf: ctx.plan.pdfExport && hasPermission(permissions, "report:export"),
      },
      integrations: { view: true, manage: false },
    }),
    admin: ({ ctx }) => ({
      report: { view: true, exportPdf: ctx.plan.pdfExport },
      integrations: { view: true, manage: true },
    }),
  },
});
