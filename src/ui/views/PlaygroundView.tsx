import React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "wouter";
import { CircleCheck, CircleX, Play } from "lucide-react";
import {
  Badge,
  Button,
  CreatableCombobox,
  Dropdown,
  Mono,
  Page,
  PageHeader,
  SectionCard,
  Segmented,
  TextArea,
  TextInput,
  cn,
} from "@xtandard/kit/ui";
import type { ShellContext } from "../App.tsx";
import { listSubjects, runCheck } from "../api.ts";
import { Field, RoleChip } from "../components/perm-bits.tsx";
import { keys, useCatalog, type CatalogIndex } from "../lib/queries.ts";
import { errorMessage, type CheckBody, type CheckResult } from "../types.ts";

type Mode = "subject" | "role" | "guest";

/** Parse the data editor: empty → no data; otherwise JSON or an error message. */
export function parseData(
  text: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (!text.trim()) return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

const REASON_TEXT: Record<string, (r: CheckResult, catalog?: CatalogIndex) => string> = {
  grant: () => "A non-expired grant named like the path allowed it (direct grants are on).",
  "role-rule": (r, c) => `The ${c?.roleLabel(r.role) ?? r.role} role's rule allowed it.`,
  "denied-by-rule": (r, c) => `The ${c?.roleLabel(r.role) ?? r.role} role's rule denied it.`,
  "rule-threw": () => "The rule threw, so the check denied it.",
  "unknown-path": (r, c) =>
    `The ${c?.roleLabel(r.role) ?? r.role} role has no rule at this path, so the check denied it.`,
};

const DECIDED_BY: Record<string, string> = {
  constant: "a constant (true / false)",
  predicate: "a predicate (a function of the data)",
  threw: "a predicate that threw",
  missing: "no rule (missing path)",
};

/** A thrown error as the API serialized it (a string, `{ message }` or anything else). */
const describeError = (error: unknown): string =>
  typeof error === "string"
    ? error
    : error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : JSON.stringify(error);

/** Check a subject (or a bare role, or a guest) against a path with data, and see why. */
export function PlaygroundView({ ctx }: { ctx: ShellContext }) {
  const catalog = useCatalog().data;
  const [params] = useSearchParams();
  const subjectsQuery = useQuery({
    queryKey: keys.subjects,
    queryFn: listSubjects,
    staleTime: 10_000,
    enabled: ctx.can("subjects:read"),
  });

  const [mode, setMode] = React.useState<Mode>(
    params.get("role") ? "role" : params.has("guest") ? "guest" : "subject",
  );
  const [subject, setSubject] = React.useState(params.get("subject") ?? "");
  const [role, setRole] = React.useState(params.get("role") ?? "");
  const [path, setPath] = React.useState(params.get("path") ?? "");
  const [data, setData] = React.useState("");
  const parsed = parseData(data);

  const roles = catalog?.view.roles ?? [];
  const effectiveRole = role || (catalog ? catalog.view.defaultRole : "");
  const paths = catalog?.view.paths ?? [];

  const mutation = useMutation({ mutationFn: (body: CheckBody) => runCheck(body) });
  const ready = path.trim() !== "" && parsed.ok && (mode !== "subject" || subject.trim() !== "");

  const run = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ready || !parsed.ok) return;
    mutation.mutate({
      path: path.trim(),
      ...(parsed.value !== undefined ? { data: parsed.value } : {}),
      ...(mode === "subject" ? { subject: subject.trim() } : {}),
      ...(mode === "role" ? { role: effectiveRole } : {}),
      ...(mode === "guest" ? { subject: null } : {}),
    });
  };

  return (
    <Page>
      <PageHeader
        title="Check playground"
        description="Run a check the way the server does — same catalog, same rules — and see what decided it."
      />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <SectionCard title="Check">
          <form onSubmit={run} className="grid gap-4">
            <Field label="As">
              <Segmented<Mode>
                value={mode}
                onValueChange={setMode}
                options={[
                  { value: "subject", label: "Subject" },
                  { value: "role", label: "Role" },
                  { value: "guest", label: "Guest" },
                ]}
              />
            </Field>
            {mode === "subject" ? (
              <Field
                label="Subject id"
                htmlFor="check-subject"
                hint="Its stored role and grants apply; without a stored role, the default role."
              >
                <TextInput
                  id="check-subject"
                  list="check-subjects"
                  placeholder="user_123"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="font-mono"
                />
                <datalist id="check-subjects">
                  {(subjectsQuery.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name ?? s.email ?? ""}
                    </option>
                  ))}
                </datalist>
              </Field>
            ) : mode === "role" ? (
              <Field label="Role" hint="A signed-in subject with this role and no grants.">
                <Dropdown
                  aria-label="Role"
                  value={effectiveRole}
                  onValueChange={setRole}
                  options={roles
                    .filter((r) => r.key !== catalog?.view.guestRole)
                    .map((r) => ({ value: r.key, label: r.label }))}
                />
              </Field>
            ) : (
              <p className="text-[13px] text-muted-foreground">
                No session: the {catalog?.roleLabel(catalog.view.guestRole) ?? "guest"} role, no
                grants.
              </p>
            )}
            <Field label="Path" hint="A permix path, e.g. post.publish.">
              {paths.length > 0 ? (
                <CreatableCombobox
                  aria-label="Path"
                  value={path}
                  options={paths}
                  onSelect={setPath}
                  onCreate={setPath}
                  placeholder="Choose a path"
                  createLabel={(q) => `Check "${q}"`}
                  className="font-mono"
                />
              ) : (
                <TextInput
                  aria-label="Path"
                  placeholder="post.publish"
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  className="font-mono"
                />
              )}
            </Field>
            <Field
              label="Data (JSON)"
              htmlFor="check-data"
              hint={
                parsed.ok ? (
                  "The checked resource, for rules that read it. Leave empty for none."
                ) : (
                  <span className="text-destructive">Invalid JSON: {parsed.error}</span>
                )
              }
            >
              <TextArea
                id="check-data"
                rows={7}
                spellCheck={false}
                placeholder={'{ "authorId": "user_123" }'}
                value={data}
                onChange={(e) => setData(e.target.value)}
                aria-invalid={!parsed.ok}
                className="font-mono text-xs"
              />
            </Field>
            <div>
              <Button
                type="submit"
                icon={<Play className="size-4" />}
                loading={mutation.isPending}
                disabled={!ready}
              >
                Run check
              </Button>
            </div>
          </form>
        </SectionCard>
        <SectionCard title="Result">
          {mutation.isError ? (
            <p className="text-[13px] text-destructive" role="alert">
              {errorMessage(mutation.error)}
            </p>
          ) : mutation.data ? (
            <CheckOutcome result={mutation.data} catalog={catalog} />
          ) : (
            <p className="text-[13px] text-muted-foreground">Run a check to see the decision.</p>
          )}
        </SectionCard>
      </div>
    </Page>
  );
}

function CheckOutcome({ result, catalog }: { result: CheckResult; catalog?: CatalogIndex }) {
  const { explanation } = result;
  const seen = explanation?.permissions ?? [];
  return (
    <div className="grid gap-4" data-testid="check-result" data-allowed={String(result.allowed)}>
      <div
        className={cn(
          "flex items-center gap-3 rounded-lg border px-4 py-3",
          result.allowed
            ? "border-success/30 bg-success/10 text-success"
            : "border-destructive/30 bg-destructive/10 text-destructive",
        )}
      >
        {result.allowed ? <CircleCheck className="size-6" /> : <CircleX className="size-6" />}
        <div className="flex flex-col">
          <span className="text-lg font-semibold">{result.allowed ? "Allowed" : "Denied"}</span>
          <Mono className="text-xs opacity-80">{result.path}</Mono>
        </div>
        <Badge className="ml-auto">{result.reason}</Badge>
      </div>
      <p className="text-[13px] text-foreground">
        {(REASON_TEXT[result.reason] ?? (() => result.reason))(result, catalog)}
      </p>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2.5 text-[13px]">
        <dt className="text-muted-foreground">Subject</dt>
        <dd>
          {result.subject ? (
            <Mono>{result.subject}</Mono>
          ) : (
            <span className="text-muted-foreground">guest / none</span>
          )}
        </dd>
        <dt className="text-muted-foreground">Role</dt>
        <dd>
          <RoleChip role={result.role} catalog={catalog} />
        </dd>
        <dt className="text-muted-foreground">Decided by</dt>
        <dd>{DECIDED_BY[explanation?.decidedBy] ?? explanation?.decidedBy ?? "—"}</dd>
        <dt className="text-muted-foreground">Permissions seen</dt>
        <dd className="flex flex-wrap gap-1.5">
          {seen.length === 0 ? (
            <span className="text-muted-foreground">none</span>
          ) : (
            seen.map((p) => (
              <Mono
                key={p}
                className="rounded-md border border-border bg-secondary/50 px-1.5 py-0.5 text-xs"
              >
                {p}
              </Mono>
            ))
          )}
        </dd>
        {explanation?.decidedBy === "threw" && explanation.error !== undefined ? (
          <>
            <dt className="text-muted-foreground">Error</dt>
            <dd className="font-mono text-xs text-destructive">
              {describeError(explanation.error)}
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}
