/**
 * The React bindings, typed by the shared catalog: `useCan("post.publish", post)`
 * and `<Can path="billing.refund">` only accept the catalog's paths (and the
 * data their rules read).
 */
import { createPermissionsReact } from "@xtandard/permissions/react";
import type { Catalog } from "../../shared/catalog.ts";

export const { PermissionsProvider, usePermissions, useCan, useExplain, Can } =
  createPermissionsReact<Catalog>();
