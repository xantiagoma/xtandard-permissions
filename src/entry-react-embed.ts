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
 * `react` and `react-dom` are peers; everything else is bundled. The stylesheet
 * is scoped under `.xtandard-permissions`. For gating your own UI (`useCan`,
 * `<Can>`), use `@xtandard/permissions/react`.
 *
 * @module react/embed
 */

export * from "./react-embed.tsx";
export { default } from "./react-embed.tsx";
