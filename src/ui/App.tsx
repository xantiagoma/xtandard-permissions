import React from "react";
import { Route, Router, Switch } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import {
  BrandMark,
  ConfigError,
  EmptyCard,
  Page,
  readConfigGlobal,
  ShellFrame,
  useShellConfig,
  useShellNav,
  type ShellAppProps,
} from "@xtandard/kit/ui";
import type { PanelAction, PanelConfig } from "./types.ts";
import { useQuery } from "@tanstack/react-query";
import { getCatalog, getConfig } from "./api.ts";
import { keys } from "./lib/queries.ts";
import { SubjectsView } from "./views/SubjectsView.tsx";
import { SubjectDetailView } from "./views/SubjectDetailView.tsx";
import { CatalogView } from "./views/CatalogView.tsx";
import { PlaygroundView } from "./views/PlaygroundView.tsx";
import { HistoryView } from "./views/HistoryView.tsx";
import { RelationshipsView } from "./views/RelationshipsView.tsx";
import symbol from "./brand/symbol.svg?raw";
import symbolLight from "./brand/symbol-light.svg?raw";

interface NavTab {
  path: string;
  label: string;
  match: (loc: string) => boolean;
  /** Hidden unless `/config.allowed` lists it. */
  requires: PanelAction;
}

// "Subjects" is the index; a subject's detail lives under /subjects/:id.
const NAV_TABS: NavTab[] = [
  {
    path: "/",
    label: "Subjects",
    match: (l) => l === "/" || l.startsWith("/subjects"),
    requires: "subjects:read",
  },
  {
    path: "/catalog",
    label: "Catalog",
    match: (l) => l.startsWith("/catalog"),
    requires: "catalog:read",
  },
  {
    path: "/relationships",
    label: "Relationships",
    match: (l) => l.startsWith("/relationships"),
    requires: "relationships:read",
  },
  { path: "/check", label: "Check", match: (l) => l.startsWith("/check"), requires: "check:run" },
  {
    path: "/history",
    label: "History",
    match: (l) => l.startsWith("/history"),
    requires: "history:read",
  },
];

/** Everything a view needs from the shell. */
export interface ShellContext {
  config: PanelConfig;
  readonly: boolean;
  /** Navigate in-app (consults the nav guard). */
  go: (path: string, params?: Record<string, string>) => void;
  /** The principal may run `action` (always `true` when `/config` lists no actions). */
  can: (action: PanelAction) => boolean;
  /**
   * `can(action)` and the panel is not read-only: show the write UI. `roles:write` is also `false`
   * when the auth provider owns roles (`roleSource: "external"`).
   */
  canWrite: (action: "grants:write" | "roles:write" | "relationships:write") => boolean;
  /** The auth provider owns roles (`roleSource: "external"`): roles are read-only here. */
  externalRoles: boolean;
}

/** The path of a subject's detail view. */
export const subjectPath = (id: string): string => `/subjects/${encodeURIComponent(id)}`;

/**
 * The admin panel, wrapped in a wouter {@link Router}. `locationHook` + `base`
 * make routing pluggable: the bundled SPA uses browser history (clean paths,
 * served by the handler's SPA catch-all), while the embed defaults to hash
 * routing so it never touches the host app's router.
 */
export function App({
  locationHook,
  searchHook,
  base = "",
  logoUrl,
  showThemeToggle,
}: ShellAppProps): React.ReactElement {
  return (
    <Router hook={locationHook ?? useHashLocation} searchHook={searchHook} base={base}>
      <AppShell logoUrl={logoUrl} showThemeToggle={showThemeToggle} />
    </Router>
  );
}

function AppShell({ logoUrl, showThemeToggle }: { logoUrl?: string; showThemeToggle?: boolean }) {
  const shell = useShellConfig<PanelConfig>({
    getConfig,
    bootstrap: readConfigGlobal<PanelConfig>("__PERMISSIONS_CONFIG__"),
  });
  const config = shell.config as PanelConfig;
  const { readonly } = shell;
  const can = (action: PanelAction) => !config.allowed || config.allowed.includes(action);
  const externalRoles = config.roleSource === "external";
  const canWrite = (action: "grants:write" | "roles:write" | "relationships:write") =>
    !readonly && can(action) && !(action === "roles:write" && externalRoles);
  const go = useShellNav();
  // The Relationships tab only for catalogs that declare relations (ReBAC).
  const catalog = useQuery({
    queryKey: keys.catalog,
    queryFn: getCatalog,
    staleTime: 5 * 60_000,
    enabled: shell.ready && config.authenticated !== false && can("catalog:read"),
  }).data;
  const hasRelations = (catalog?.relations?.length ?? 0) > 0;

  const tabs = NAV_TABS.filter(
    (t) => can(t.requires) && (t.path !== "/relationships" || hasRelations),
  ).map(({ path, label, match }) => ({
    path,
    label,
    match,
  }));
  const ctx: ShellContext = { config, readonly, go, can, canWrite, externalRoles };

  const principal = config.principal ? (
    <span
      className={`hidden truncate text-[13px] text-muted-foreground sm:inline ${config.principal.name ? "" : "font-mono"}`}
      title={config.principal.id}
    >
      {config.principal.name ?? config.principal.id}
    </span>
  ) : null;

  return (
    <ShellFrame
      title={config.title || "Permissions"}
      logoUrl={logoUrl ?? config.logoUrl}
      brandMark={<BrandMark light={symbolLight} dark={symbol} className="h-6 w-auto" />}
      onBrandClick={() => go("/")}
      headerExtra={principal}
      readonly={readonly}
      showThemeToggle={showThemeToggle}
      tabs={tabs}
      onNavigate={(path) => go(path)}
      fallback={shell.failed ? <ConfigError /> : null}
    >
      {shell.loading ? null : shell.ready && config.authenticated === false ? (
        <Page>
          <EmptyCard className="mt-6">
            Sign in to manage permissions: this panel needs an authenticated principal.
          </EmptyCard>
        </Page>
      ) : (
        <Switch>
          <Route path="/subjects/:id">
            {(params) => <SubjectDetailView id={decodeURIComponent(params.id)} ctx={ctx} />}
          </Route>
          <Route path="/catalog">
            <CatalogView />
          </Route>
          <Route path="/relationships">
            <RelationshipsView ctx={ctx} />
          </Route>
          <Route path="/check">
            <PlaygroundView ctx={ctx} />
          </Route>
          <Route path="/history">
            <HistoryView ctx={ctx} />
          </Route>
          <Route>
            <SubjectsView ctx={ctx} />
          </Route>
        </Switch>
      )}
    </ShellFrame>
  );
}
