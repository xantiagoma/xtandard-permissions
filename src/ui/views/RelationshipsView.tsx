import React from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "wouter";
import { Link2, Search, Trash2 } from "lucide-react";
import {
  Button,
  ConfirmDialog,
  Dropdown,
  EmptyCard,
  LoadingRow,
  ModalDialog,
  Mono,
  Page,
  PageHeader,
  SectionCard,
  Segmented,
  TextInput,
} from "@xtandard/kit/ui";
import type { ShellContext } from "../App.tsx";
import {
  deleteRelationship,
  listObjects,
  listRelationSubjects,
  readRelationships,
  writeRelationship,
} from "../api.ts";
import { ActorName, DataTable, Field, TableCard, When } from "../components/perm-bits.tsx";
import { keys, useCatalog, useWrite } from "../lib/queries.ts";
import type { Relationship, RelationshipBody, RelationTypeView } from "../types.ts";

type Mode = "object" | "subject";

const PAGE = 100;
const ANY = "__any__";

/** `type:id` → `{ type, id }` (first colon). */
const splitRef = (ref: string): { type: string; id: string } => {
  const colon = ref.indexOf(":");
  return colon === -1
    ? { type: ref, id: "" }
    : { type: ref.slice(0, colon), id: ref.slice(colon + 1) };
};

/** Browse, write and delete relationship tuples (ReBAC) by object or by subject. */
export function RelationshipsView({ ctx }: { ctx: ShellContext }) {
  const catalog = useCatalog().data;
  const types = catalog?.relations ?? [];
  const [params] = useSearchParams();
  const urlSubject = params.get("subject") ?? "";
  const urlObject = params.get("object") ?? "";
  const urlRelation = params.get("relation") ?? "";
  const mode: Mode = urlSubject ? "subject" : "object";

  const [draftMode, setDraftMode] = React.useState<Mode>(mode);
  const [draftObject, setDraftObject] = React.useState(urlObject);
  const [draftSubject, setDraftSubject] = React.useState(urlSubject);
  const [draftRelation, setDraftRelation] = React.useState(urlRelation);
  React.useEffect(() => {
    setDraftMode(mode);
    setDraftObject(urlObject);
    setDraftSubject(urlSubject);
    setDraftRelation(urlRelation);
  }, [mode, urlObject, urlSubject, urlRelation]);

  const [writing, setWriting] = React.useState(false);
  const [deleting, setDeleting] = React.useState<Relationship | null>(null);
  const canWrite = ctx.canWrite("relationships:write");

  const filter = {
    ...(urlObject ? { object: urlObject } : {}),
    ...(urlSubject ? { subject: urlSubject } : {}),
    ...(urlRelation ? { relation: urlRelation } : {}),
  };
  const query = useInfiniteQuery({
    queryKey: [...keys.relationships, "page", filter],
    queryFn: ({ pageParam }) =>
      readRelationships({ ...filter, limit: PAGE, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 5_000,
  });
  const rows = query.data?.pages.flatMap((p) => p.relationships) ?? [];

  const apply = (e?: React.FormEvent) => {
    e?.preventDefault();
    ctx.go(
      "/relationships",
      draftMode === "object"
        ? { object: draftObject.trim(), relation: draftRelation, subject: "" }
        : { subject: draftSubject.trim(), relation: draftRelation, object: "" },
    );
  };

  const objectType = splitRef(draftObject).type;
  const relationOptions = (
    draftMode === "object"
      ? (types.find((t) => t.type === objectType)?.relations ?? [])
      : types.flatMap((t) => t.relations)
  )
    .map((r) => r.name)
    .filter((name, i, all) => all.indexOf(name) === i);

  if (catalog && types.length === 0) {
    return (
      <Page>
        <PageHeader title="Relationships" />
        <EmptyCard className="mt-6">
          This catalog declares no relations. Pass <Mono>relations</Mono> (a{" "}
          <Mono>defineRelations</Mono> schema) to <Mono>definePermissions</Mono> to use
          relationship-based access control.
        </EmptyCard>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        title="Relationships"
        description="Relationship tuples (ReBAC): who has which relation on which object, directly. Checks follow groups, parents and the schema's rules from here."
        actions={
          canWrite ? (
            <Button icon={<Link2 className="size-4" />} onClick={() => setWriting(true)}>
              Write relationship
            </Button>
          ) : null
        }
      />
      <form onSubmit={apply} className="mt-6 flex flex-wrap items-end gap-2">
        <Segmented<Mode>
          value={draftMode}
          onValueChange={setDraftMode}
          options={[
            { value: "object", label: "By object" },
            { value: "subject", label: "By subject" },
          ]}
        />
        {draftMode === "object" ? (
          <TextInput
            aria-label="Object"
            placeholder="doc:1, or a type: doc"
            value={draftObject}
            onChange={(e) => setDraftObject(e.target.value)}
            className="max-w-xs font-mono"
          />
        ) : (
          <TextInput
            aria-label="Subject"
            placeholder="user:ana, group:eng#member"
            value={draftSubject}
            onChange={(e) => setDraftSubject(e.target.value)}
            className="max-w-xs font-mono"
          />
        )}
        <Dropdown
          aria-label="Relation"
          value={draftRelation || ANY}
          onValueChange={(v) => setDraftRelation(v === ANY ? "" : v)}
          options={[
            { value: ANY, label: "Any relation" },
            ...relationOptions.map((r) => ({ value: r, label: r })),
          ]}
        />
        <Button type="submit" variant="secondary" icon={<Search className="size-4" />}>
          Show
        </Button>
      </form>

      {query.isLoading ? (
        <LoadingRow label="Loading relationships…" />
      ) : query.isError ? (
        <EmptyCard className="mt-4">Failed to load relationships.</EmptyCard>
      ) : rows.length === 0 ? (
        <EmptyCard className="mt-4">No relationships match.</EmptyCard>
      ) : (
        <>
          <TableCard className="mt-4">
            <DataTable
              label="Relationships"
              head={["Object", "Relation", "Subject", "By", "When", "Reason", ""]}
            >
              {rows.map((r) => (
                <tr key={`${r.object}#${r.relation}@${r.subject}`} data-testid="relationship-row">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="font-mono text-[13px] hover:underline"
                      onClick={() => ctx.go("/relationships", { object: r.object, subject: "" })}
                    >
                      {r.object}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <Mono className="text-[13px]">{r.relation}</Mono>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="font-mono text-[13px] hover:underline"
                      onClick={() => ctx.go("/relationships", { subject: r.subject, object: "" })}
                    >
                      {r.subject}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <ActorName actor={r.createdBy} />
                  </td>
                  <td className="px-4 py-3 text-[13px]">
                    <When at={r.createdAt} />
                  </td>
                  <td className="max-w-64 px-4 py-3 text-[13px] text-muted-foreground">
                    {r.reason ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canWrite ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${r.object}#${r.relation}@${r.subject}`}
                        icon={<Trash2 className="size-4" />}
                        onClick={() => setDeleting(r)}
                      />
                    ) : null}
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
                Load more
              </Button>
            </div>
          ) : null}
        </>
      )}

      {urlRelation && urlObject.includes(":") ? (
        <EffectiveSubjects object={urlObject} relation={urlRelation} />
      ) : null}
      {urlRelation && urlSubject ? (
        <EffectiveObjects subject={urlSubject} relation={urlRelation} types={types} />
      ) : null}

      <WriteDialog open={writing} onClose={() => setWriting(false)} types={types} />
      <DeleteDialog relationship={deleting} onClose={() => setDeleting(null)} />
    </Page>
  );
}

/** Everyone who has the relation on the object, through groups, parents and rules. */
function EffectiveSubjects({ object, relation }: { object: string; relation: string }) {
  const query = useQuery({
    queryKey: [...keys.relationships, "subjects", object, relation],
    queryFn: () => listRelationSubjects({ object, relation }),
    staleTime: 5_000,
  });
  return (
    <div data-testid="effective-subjects">
      <SectionCard title={`Effective: who is ${relation} of ${object}`} className="mt-6">
        <RefList query={query} empty="Nobody." />
      </SectionCard>
    </div>
  );
}

/** Every object of each type on which the subject has the relation. */
function EffectiveObjects({
  subject,
  relation,
  types,
}: {
  subject: string;
  relation: string;
  types: RelationTypeView[];
}) {
  const withRelation = types.filter((t) => t.relations.some((r) => r.name === relation));
  const query = useQuery({
    queryKey: [
      ...keys.relationships,
      "objects",
      subject,
      relation,
      withRelation.map((t) => t.type),
    ],
    // The catalog (the types to walk) loads first.
    enabled: withRelation.length > 0,
    queryFn: async () =>
      (
        await Promise.all(withRelation.map((t) => listObjects({ subject, relation, type: t.type })))
      ).flat(),
    staleTime: 5_000,
  });
  return (
    <div data-testid="effective-objects">
      <SectionCard title={`Effective: where ${subject} is ${relation}`} className="mt-6">
        <RefList query={{ ...query, isLoading: query.isPending }} empty="Nowhere." />
      </SectionCard>
    </div>
  );
}

function RefList({
  query,
  empty,
}: {
  query: { isLoading: boolean; isError: boolean; error: unknown; data?: string[] };
  empty: string;
}) {
  if (query.isLoading) return <LoadingRow label="Expanding…" />;
  if (query.isError)
    return (
      <p className="text-[13px] text-destructive">{String((query.error as Error)?.message)}</p>
    );
  const refs = query.data ?? [];
  if (refs.length === 0) return <p className="text-[13px] text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {refs.map((ref) => (
        <li key={ref}>
          <Mono className="rounded-md border border-border bg-secondary/50 px-1.5 py-0.5 text-xs">
            {ref}
          </Mono>
        </li>
      ))}
    </ul>
  );
}

/** Write one tuple with schema-aware pickers: type → relation → allowed subject kind → id. */
function WriteDialog({
  open,
  onClose,
  types,
}: {
  open: boolean;
  onClose: () => void;
  types: RelationTypeView[];
}) {
  const writableTypes = types.filter((t) => t.relations.some((r) => r.subjects.length > 0));
  const [type, setType] = React.useState("");
  const [id, setId] = React.useState("");
  const [relation, setRelation] = React.useState("");
  const [subjectKind, setSubjectKind] = React.useState("");
  const [subjectId, setSubjectId] = React.useState("");
  const [reason, setReason] = React.useState("");
  const objectType = type || writableTypes[0]?.type || "";
  const relations = (types.find((t) => t.type === objectType)?.relations ?? []).filter(
    (r) => r.subjects.length > 0,
  );
  const rel = relations.find((r) => r.name === relation) ?? relations[0];
  const kind = (rel?.subjects.includes(subjectKind) ? subjectKind : rel?.subjects[0]) ?? "";
  const wildcard = kind.endsWith(":*");
  const subject = wildcard
    ? kind
    : kind.includes("#")
      ? `${kind.slice(0, kind.indexOf("#"))}:${subjectId.trim()}${kind.slice(kind.indexOf("#"))}`
      : `${kind}:${subjectId.trim()}`;

  const close = () => {
    setType("");
    setId("");
    setRelation("");
    setSubjectKind("");
    setSubjectId("");
    setReason("");
    onClose();
  };
  const mutation = useWrite((body: RelationshipBody) => writeRelationship(body), {
    success: (body, result) =>
      result.created
        ? `Wrote ${body.object}#${body.relation}@${body.subject}`
        : "Already stored: nothing changed",
    error: "Could not write the relationship",
    onSuccess: close,
  });
  const ready = !!rel && id.trim() !== "" && (wildcard || subjectId.trim() !== "");
  const submit = () =>
    ready &&
    mutation.mutate({
      object: `${objectType}:${id.trim()}`,
      relation: rel!.name,
      subject,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    });

  return (
    <ModalDialog
      open={open}
      onClose={close}
      title="Write relationship"
      description="Stores one tuple. Writing a stored tuple changes nothing."
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} loading={mutation.isPending} disabled={!ready}>
            Write
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-2">
          <Field label="Object type">
            <Dropdown
              aria-label="Object type"
              value={objectType}
              onValueChange={(v) => {
                setType(v);
                setRelation("");
                setSubjectKind("");
              }}
              options={writableTypes.map((t) => ({ value: t.type, label: t.type }))}
            />
          </Field>
          <Field label="Object id" htmlFor="rel-object-id">
            <TextInput
              id="rel-object-id"
              placeholder="1"
              value={id}
              onChange={(e) => setId(e.target.value)}
              className="font-mono"
            />
          </Field>
        </div>
        <Field
          label="Relation"
          hint={rel ? <Mono className="text-xs">{rel.rule}</Mono> : undefined}
        >
          <Dropdown
            aria-label="Relation"
            value={rel?.name ?? ""}
            onValueChange={(v) => {
              setRelation(v);
              setSubjectKind("");
            }}
            options={relations.map((r) => ({ value: r.name, label: r.name }))}
          />
        </Field>
        <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-2">
          <Field label="Subject kind">
            <Dropdown
              aria-label="Subject kind"
              value={kind}
              onValueChange={setSubjectKind}
              options={(rel?.subjects ?? []).map((s) => ({
                value: s,
                label: s.endsWith(":*") ? `every ${s.slice(0, -2)}` : s,
              }))}
            />
          </Field>
          {wildcard ? (
            <Field label="Subject">
              <Mono className="py-2 text-[13px]">{kind}</Mono>
            </Field>
          ) : (
            <Field label="Subject id" htmlFor="rel-subject-id">
              <TextInput
                id="rel-subject-id"
                placeholder="ana"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="font-mono"
              />
            </Field>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Tuple: <Mono>{`${objectType}:${id.trim() || "…"}#${rel?.name ?? "…"}@${subject}`}</Mono>
        </p>
        <Field
          label="Reason"
          htmlFor="rel-reason"
          hint="Recorded with the tuple and in the history."
        >
          <TextInput
            id="rel-reason"
            placeholder="e.g. Shared with the design team"
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
    </ModalDialog>
  );
}

function DeleteDialog({
  relationship,
  onClose,
}: {
  relationship: Relationship | null;
  onClose: () => void;
}) {
  const [reason, setReason] = React.useState("");
  const close = () => {
    setReason("");
    onClose();
  };
  const mutation = useWrite((body: RelationshipBody) => deleteRelationship(body), {
    success: (body) => `Deleted ${body.object}#${body.relation}@${body.subject}`,
    error: "Could not delete the relationship",
    onSuccess: close,
  });
  return (
    <ConfirmDialog
      open={relationship !== null}
      onClose={close}
      onConfirm={() =>
        relationship &&
        mutation.mutate({
          object: relationship.object,
          relation: relationship.relation,
          subject: relationship.subject,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        })
      }
      title="Delete relationship"
      confirmLabel="Delete"
      danger
      loading={mutation.isPending}
    >
      <div className="grid gap-4">
        <p className="text-[13px] text-muted-foreground">
          Delete{" "}
          <Mono>
            {relationship?.object}#{relationship?.relation}@{relationship?.subject}
          </Mono>
          ? Checks stop following it right away.
        </p>
        <Field label="Reason" htmlFor="unrelate-reason" hint="Recorded in the history.">
          <TextInput
            id="unrelate-reason"
            placeholder="e.g. Left the project"
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
    </ConfirmDialog>
  );
}
