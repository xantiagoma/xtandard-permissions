// An assignable permission: members refund only once an admin grants `billing:refund`.
import { withPermission } from "@xtandard/permissions/next";
import { granted } from "../../../../shared/page.ts";
import { perms, provider } from "../../../lib/permissions.ts";

export const POST = withPermission(
  async (_request, { permission }) => Response.json(granted(permission)),
  {
    engine: perms,
    path: "billing.refund",
    provider,
  },
);
