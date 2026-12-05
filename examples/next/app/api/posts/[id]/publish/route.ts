// A data rule: members publish their own posts (any post with `post:moderate`).
// Denied → 403 JSON with the decision; no session → 401.
import { withPermission } from "@xtandard/permissions/next";
import { granted } from "../../../../../../shared/page.ts";
import { postFromUrl } from "../../../../../../shared/users.ts";
import { perms, provider } from "../../../../../lib/permissions.ts";

export const POST = withPermission(
  async (_request, { permission }) => Response.json(granted(permission)),
  {
    engine: perms,
    path: "post.publish",
    provider,
    data: (request) => postFromUrl(request.url),
  },
);
