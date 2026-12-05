// The panel as a catch-all route: /permissions (admin UI) and /permissions/api/* (JSON API).
import { toNextHandler } from "@xtandard/permissions/next";
import { panel, ready } from "../../../lib/permissions.ts";

// toNextHandler takes anything with a web `fetch`; waiting for the seed is demo-only.
export const { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } = toNextHandler({
  fetch: async (request: Request) => {
    await ready;
    return panel.fetch(request);
  },
});
