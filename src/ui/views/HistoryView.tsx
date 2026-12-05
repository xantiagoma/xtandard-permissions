import React from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useSearchParams } from "wouter";
import { X } from "lucide-react";
import { Button, EmptyCard, LoadingRow, Mono, Page, PageHeader, TextInput } from "@xtandard/kit/ui";
import { subjectPath, type ShellContext } from "../App.tsx";
import { listHistory } from "../api.ts";
import {
  ActorName,
  DataTable,
  HistoryDetail,
  HistoryType,
  TableCard,
  When,
} from "../components/perm-bits.tsx";
import { keys, useCatalog } from "../lib/queries.ts";

const PAGE = 50;

/** The append-only grant / revoke / role log, newest first, filterable by subject. */
export function HistoryView({ ctx }: { ctx: ShellContext }) {
  const catalog = useCatalog().data;
  const [params] = useSearchParams();
  const subject = params.get("subject") ?? "";
  const [draft, setDraft] = React.useState(subject);
  React.useEffect(() => setDraft(subject), [subject]);

  const query = useInfiniteQuery({
    queryKey: [...keys.history, "page", subject],
    queryFn: ({ pageParam }) =>
      listHistory({
        limit: PAGE,
        ...(subject ? { subject } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 5_000,
  });
  const entries = query.data?.pages.flatMap((p) => p.entries) ?? [];
  const apply = (e?: React.FormEvent) => {
    e?.preventDefault();
    ctx.go("/history", { subject: draft.trim() });
  };

  return (
    <Page>
      <PageHeader
        title="History"
        description="Every grant, revoke, role change and relationship, with who did it and why."
      />
      <form onSubmit={apply} className="mt-6 flex items-center gap-2">
        <TextInput
          aria-label="Filter by subject"
          placeholder="Filter by subject id"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="max-w-xs font-mono"
        />
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        {subject ? (
          <Button
            type="button"
            variant="ghost"
            icon={<X className="size-4" />}
            onClick={() => ctx.go("/history", { subject: "" })}
          >
            Clear
          </Button>
        ) : null}
      </form>
      {query.isLoading ? (
        <LoadingRow label="Loading history…" />
      ) : query.isError ? (
        <EmptyCard className="mt-4">Failed to load the history.</EmptyCard>
      ) : entries.length === 0 ? (
        <EmptyCard className="mt-4">
          {subject ? (
            <>
              No history for <Mono>{subject}</Mono>.
            </>
          ) : (
            "No history yet."
          )}
        </EmptyCard>
      ) : (
        <>
          <TableCard className="mt-4">
            <DataTable
              label="History"
              head={["When", "Change", "Subject", "Detail", "By", "Reason"]}
            >
              {entries.map((e) => (
                <tr key={e.id} data-type={e.type}>
                  <td className="px-4 py-3 text-[13px]">
                    <When at={e.at} />
                  </td>
                  <td className="px-4 py-3">
                    <HistoryType type={e.type} />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="font-mono text-[13px] hover:underline"
                      onClick={() =>
                        e.type === "relate" || e.type === "unrelate"
                          ? ctx.go("/relationships", { subject: e.subject })
                          : ctx.go(subjectPath(e.subject))
                      }
                    >
                      {e.subject}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <HistoryDetail entry={e} catalog={catalog} />
                  </td>
                  <td className="px-4 py-3">
                    <ActorName actor={e.actor} />
                  </td>
                  <td className="max-w-64 px-4 py-3 text-[13px] text-muted-foreground">
                    {e.reason ?? "—"}
                  </td>
                </tr>
              ))}
            </DataTable>
          </TableCard>
          {query.hasNextPage ? (
            <div className="mt-4 flex justify-center">
              <Button
                variant="secondary"
                loading={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                Load older
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Page>
  );
}
