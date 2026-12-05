/**
 * `@xtandard/permissions/react/embed` — the admin panel as a React component,
 * for hosts that want it inside their own React tree instead of the bundled
 * SPA the adapters serve.
 *
 * ```tsx
 * import { PermissionsDashboard } from "@xtandard/permissions/react/embed";
 * import "@xtandard/permissions/react/styles.css";
 *
 * <PermissionsDashboard apiBaseUrl="/permissions" />
 * ```
 *
 * `react` and `react-dom` are peers; everything else (TanStack Query, Base UI,
 * styles) is bundled. The stylesheet is scoped under `.xtandard-permissions`, so
 * it cannot leak into the host. For gating your own UI (`useCan`, `<Can>`), use
 * the much smaller `@xtandard/permissions/react` instead.
 *
 * @module
 */

import type { FetchLike } from "@xtandard/kit/ui";
import { createEmbed, type EmbedBaseProps } from "@xtandard/kit/ui/embed";
import { App } from "./ui/App.tsx";
import * as api from "./ui/api.ts";
import { themeStore } from "./ui/theme.ts";
import "./ui/styles.css";

export type { EmbedRouting, EmbedTheme } from "@xtandard/kit/ui/embed";

/**
 * Props for {@link PermissionsDashboard}: `apiBaseUrl` (where the panel is mounted), `credentials`
 * (`"include"` for a cross-origin cookie embed, with `cors` on the panel), a custom `fetch`, a
 * `queryClient`, `theme` (`"auto"` | `"inherit"` | `"light"` | `"dark"`), `routing` (`"hash"` by
 * default, `"browser"` under `routerBase`, `"memory"`, or a wouter hook), `logoUrl` and `className`.
 */
export interface PermissionsDashboardProps extends EmbedBaseProps {}

/**
 * The shared embed plumbing (`@xtandard/kit/ui/embed`): one theme per embed on
 * the `.xtandard-permissions` wrapper, toasts and Base UI portals inside it,
 * and hash / browser / memory routing.
 */
const embed = createEmbed({
  App,
  scopeClass: "xtandard-permissions",
  api,
  themeKey: themeStore,
  displayNames: { dashboard: "PermissionsDashboard" },
});

/** The admin panel (Subjects, Catalog, Check, History) as a React component. */
export const PermissionsDashboard: React.FC<PermissionsDashboardProps> = embed.Dashboard;

export { setApiBase, setApiToken } from "./ui/api.ts";
export type { FetchLike };
export {
  setThemePref,
  getThemePref,
  detectHostTheme,
  type ThemePref,
  type ResolvedTheme,
} from "./ui/theme.ts";
export default PermissionsDashboard;
