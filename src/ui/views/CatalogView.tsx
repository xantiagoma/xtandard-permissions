import React from "react";
import {
  Badge,
  EmptyCard,
  LoadingRow,
  Mono,
  Page,
  PageHeader,
  SectionCard,
} from "@xtandard/kit/ui";
import { DataTable } from "../components/perm-bits.tsx";
import { useCatalog } from "../lib/queries.ts";

/** The catalog as code declares it: ordered roles, assignable permissions, manager roles, paths. */
export function CatalogView() {
  const query = useCatalog();
  const catalog = query.data;
  return (
    <Page>
      <PageHeader
        title="Catalog"
        description="Declared in code with definePermissions() and shared by the server, the browser and this panel. Read-only here: change it in code."
      />
      {query.isLoading ? (
        <LoadingRow label="Loading catalog…" />
      ) : !catalog ? (
        <EmptyCard className="mt-6">Failed to load the catalog.</EmptyCard>
      ) : (
        <div className="mt-6 grid gap-6">
          <SectionCard
            title="Roles"
            description="Ordered least → most privileged. A subject with several roles gets the most privileged one."
            flush
          >
            <DataTable label="Roles" head={["#", "Role", "Description", ""]}>
              {catalog.view.roles.map((r, i) => (
                <tr key={r.key} data-role={r.key}>
                  <td className="w-10 px-4 py-3 text-[13px] tabular-nums text-muted-foreground">
                    {i + 1}
                  </td>
                  <td className="px-4 py-3">
                    <span className="block text-[13px] font-medium">{r.label}</span>
                    {r.label !== r.key ? (
                      <Mono className="text-xs text-muted-foreground">{r.key}</Mono>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-[13px] text-muted-foreground">
                    {r.description ?? "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex flex-wrap justify-end gap-1.5">
                      {r.key === catalog.view.guestRole ? <Badge>Guest</Badge> : null}
                      {r.key === catalog.view.defaultRole ? <Badge>Default</Badge> : null}
                      {catalog.view.managerRoles.includes(r.key) ? (
                        <Badge className="border-accent/35 bg-accent/10 text-accent">Manager</Badge>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </DataTable>
          </SectionCard>

          <SectionCard
            title="Assignable permissions"
            description={
              catalog.view.directGrants
                ? "Granted per subject. Direct grants are on: a grant named like a checked path allows it outright."
                : "Granted per subject; the role's rules decide what each one unlocks."
            }
            flush
          >
            {catalog.view.assignable.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-muted-foreground">
                None: this catalog is roles only.
              </p>
            ) : (
              <DataTable label="Assignable permissions" head={["Permission", "Description"]}>
                {catalog.view.assignable.map((p) => (
                  <tr key={p.key} data-permission={p.key}>
                    <td className="px-4 py-3">
                      <span className="block text-[13px] font-medium">{p.label}</span>
                      {p.label !== p.key ? (
                        <Mono className="text-xs text-muted-foreground">{p.key}</Mono>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-[13px] text-muted-foreground">
                      {p.description ?? "—"}
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}
          </SectionCard>

          {catalog.view.paths && catalog.view.paths.length > 0 ? (
            <SectionCard
              title="Rule paths"
              description="Every path the roles' rules define, as checked by can() and the playground."
            >
              <div className="flex flex-wrap gap-1.5">
                {catalog.view.paths.map((p) => (
                  <Mono
                    key={p}
                    className="rounded-md border border-border bg-secondary/50 px-1.5 py-0.5 text-xs"
                  >
                    {p}
                  </Mono>
                ))}
              </div>
            </SectionCard>
          ) : null}
        </div>
      )}
    </Page>
  );
}
