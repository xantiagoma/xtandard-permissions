import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, UserPlus } from "lucide-react";
import {
  Button,
  EmptyCard,
  formatCount,
  LoadingRow,
  ModalDialog,
  Mono,
  Page,
  PageHeader,
  TextInput,
} from "@xtandard/kit/ui";
import { subjectPath, type ShellContext } from "../App.tsx";
import { listSubjects } from "../api.ts";
import {
  DataTable,
  Field,
  RoleChip,
  RoleSourceLabel,
  TableCard,
} from "../components/perm-bits.tsx";
import { keys, useCatalog } from "../lib/queries.ts";
import type { CatalogIndex } from "../lib/queries.ts";
import type { RoleSource, SubjectSummary } from "../types.ts";

/** The effective role and its source (the server's; derived from the stored role on an older one). */
function roleOf(
  s: SubjectSummary,
  catalog: CatalogIndex | undefined,
): { role: string; source: RoleSource } {
  if (s.effectiveRole) return { role: s.effectiveRole, source: s.roleSource ?? "default" };
  const eff = catalog?.effectiveRole(s.role) ?? { role: s.role ?? "", stored: !!s.role };
  return { role: eff.role, source: eff.stored ? "stored" : "default" };
}

const matches = (s: SubjectSummary, q: string): boolean =>
  !q ||
  [s.id, s.name, s.email, s.role, s.effectiveRole].some(
    (v) => typeof v === "string" && v.toLowerCase().includes(q),
  );

/** Known subjects (a record or a grant): effective role, grant count, and a way to open one. */
export function SubjectsView({ ctx }: { ctx: ShellContext }) {
  const catalog = useCatalog().data;
  const query = useQuery({ queryKey: keys.subjects, queryFn: listSubjects, staleTime: 10_000 });
  const [search, setSearch] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const q = search.trim().toLowerCase();
  const subjects = (query.data ?? []).filter((s) => matches(s, q));

  return (
    <Page>
      <PageHeader
        title="Subjects"
        description={
          ctx.externalRoles
            ? "Everyone with a grant or a stored record. Roles come from the auth provider, else the catalog's default role."
            : "Everyone with a stored role or a grant. A subject without a stored role gets the auth provider's role, else the catalog's default role."
        }
        actions={
          ctx.canWrite("grants:write") || ctx.canWrite("roles:write") ? (
            <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>
              Add subject
            </Button>
          ) : null
        }
      />
      <div className="mt-6 flex items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput
            aria-label="Search subjects"
            placeholder="Search by id, name, email or role"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>
        {query.data ? (
          <span className="text-[13px] text-muted-foreground">
            {formatCount(subjects.length)} of {formatCount(query.data.length)}
          </span>
        ) : null}
      </div>
      {query.isLoading ? (
        <LoadingRow label="Loading subjects…" />
      ) : query.isError ? (
        <EmptyCard className="mt-4">Failed to load subjects.</EmptyCard>
      ) : subjects.length === 0 ? (
        <EmptyCard className="mt-4">
          {q
            ? "No subject matches."
            : "No subjects yet. Grant a permission or assign a role to add one."}
        </EmptyCard>
      ) : (
        <TableCard className="mt-4">
          <DataTable
            label="Subjects"
            head={["Subject", "Role", { label: "Grants", className: "text-right" }, ""]}
          >
            {subjects.map((s) => {
              const eff = roleOf(s, catalog);
              return (
                <tr
                  key={s.id}
                  className="cursor-pointer hover:bg-secondary/40"
                  onClick={() => ctx.go(subjectPath(s.id))}
                >
                  <td className="px-4 py-3">
                    <Mono className="text-[13px] font-medium">{s.id}</Mono>
                    {s.name || s.email ? (
                      <span className="block text-xs text-muted-foreground">
                        {[s.name, s.email].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    {eff.role ? (
                      <span className="flex items-center gap-1.5">
                        <RoleChip
                          role={eff.role}
                          catalog={catalog}
                          muted={eff.source === "default"}
                        />
                        <RoleSourceLabel source={eff.source} />
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right text-[13px] tabular-nums">
                    {formatCount(s.grantCount)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={(e) => {
                        e.stopPropagation();
                        ctx.go(subjectPath(s.id));
                      }}
                    >
                      Open
                    </Button>
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </TableCard>
      )}
      <AddSubjectDialog
        open={adding}
        onClose={() => setAdding(false)}
        onOpen={(id) => ctx.go(subjectPath(id))}
      />
    </Page>
  );
}

/** Open a subject by id (it appears in the list after its first grant or role). */
function AddSubjectDialog({
  open,
  onClose,
  onOpen,
}: {
  open: boolean;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const [id, setId] = React.useState("");
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const value = id.trim();
    if (!value) return;
    setId("");
    onClose();
    onOpen(value);
  };
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Add subject"
      description="Subjects are your users' ids. Open one to grant a permission or assign a role."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => submit()} disabled={!id.trim()}>
            Open subject
          </Button>
        </>
      }
    >
      <form onSubmit={submit}>
        <Field label="Subject id" htmlFor="new-subject-id">
          <TextInput
            id="new-subject-id"
            autoFocus
            placeholder="user_123"
            value={id}
            onChange={(e) => setId(e.target.value)}
            className="font-mono"
          />
        </Field>
      </form>
    </ModalDialog>
  );
}
