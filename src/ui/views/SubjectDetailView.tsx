import React from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, FlaskConical, KeyRound, Plus } from "lucide-react";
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
  TextInput,
} from "@xtandard/kit/ui";
import type { ShellContext } from "../App.tsx";
import { getSubject, grant, listHistory, revoke, updateSubject } from "../api.ts";
import {
  ActorName,
  DataTable,
  Expiry,
  Field,
  HistoryDetail,
  HistoryType,
  PermissionName,
  RoleChip,
  RoleSourceLabel,
  When,
} from "../components/perm-bits.tsx";
import { keys, useCatalog, useWrite, type CatalogIndex } from "../lib/queries.ts";
import type { Grant, RoleSource, SubjectDetail } from "../types.ts";

/** One subject: role, grants (who, when, why, until when), grant / revoke / set role, recent history. */
export function SubjectDetailView({ id, ctx }: { id: string; ctx: ShellContext }) {
  const catalog = useCatalog().data;
  const query = useQuery({
    queryKey: keys.subject(id),
    queryFn: () => getSubject(id),
    staleTime: 5_000,
  });
  const [granting, setGranting] = React.useState(false);
  const [settingRole, setSettingRole] = React.useState(false);
  const [revoking, setRevoking] = React.useState<Grant | null>(null);

  const subject = query.data;
  const name = subject?.record?.name;
  const email = subject?.record?.email;

  return (
    <Page>
      <button
        type="button"
        onClick={() => ctx.go("/")}
        className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Subjects
      </button>
      <PageHeader
        title={<Mono className="text-xl">{id}</Mono>}
        description={name || email ? [name, email].filter(Boolean).join(" · ") : undefined}
        actions={
          ctx.can("check:run") ? (
            <Button
              variant="secondary"
              icon={<FlaskConical className="size-4" />}
              onClick={() => ctx.go("/check", { subject: id })}
            >
              Check as subject
            </Button>
          ) : null
        }
      />
      {query.isLoading ? (
        <LoadingRow label="Loading subject…" />
      ) : query.isError || !subject ? (
        <EmptyCard className="mt-6">Failed to load this subject.</EmptyCard>
      ) : (
        <div className="mt-6 grid gap-6">
          <RoleCard
            subject={subject}
            catalog={catalog}
            canWrite={ctx.canWrite("roles:write")}
            external={ctx.externalRoles}
            onChange={() => setSettingRole(true)}
          />
          <SectionCard
            title="Grants"
            description="Assignable permissions granted to this subject. The role's rules decide what each one unlocks."
            flush
            actions={
              ctx.canWrite("grants:write") ? (
                <Button
                  size="sm"
                  icon={<Plus className="size-4" />}
                  onClick={() => setGranting(true)}
                >
                  Grant permission
                </Button>
              ) : null
            }
          >
            {subject.grants.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-muted-foreground">No grants.</p>
            ) : (
              <DataTable
                label="Grants"
                head={["Permission", "Granted by", "Granted", "Reason", "Expires", ""]}
              >
                {subject.grants.map((g) => (
                  <tr key={g.permission} data-permission={g.permission}>
                    <td className="px-4 py-3">
                      <PermissionName permission={g.permission} catalog={catalog} />
                    </td>
                    <td className="px-4 py-3">
                      <ActorName actor={g.grantedBy} />
                    </td>
                    <td className="px-4 py-3 text-[13px]">
                      <When at={g.grantedAt} />
                    </td>
                    <td className="max-w-64 px-4 py-3 text-[13px] text-muted-foreground">
                      {g.reason ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-[13px]">
                      <Expiry expiresAt={g.expiresAt} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {ctx.canWrite("grants:write") ? (
                        <Button size="sm" variant="ghost" onClick={() => setRevoking(g)}>
                          Revoke
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}
          </SectionCard>
          {ctx.can("history:read") ? <RecentHistory id={id} ctx={ctx} catalog={catalog} /> : null}
        </div>
      )}
      {subject && catalog ? (
        <>
          <GrantDialog
            open={granting}
            onClose={() => setGranting(false)}
            subject={subject}
            catalog={catalog}
          />
          <RoleDialog
            open={settingRole}
            onClose={() => setSettingRole(false)}
            subject={subject}
            catalog={catalog}
          />
        </>
      ) : null}
      <RevokeDialog grant={revoking} catalog={catalog} onClose={() => setRevoking(null)} />
    </Page>
  );
}

/** Why the role is what it is, per source (and who owns roles). */
function roleNote(source: RoleSource, external: boolean): string {
  if (external) {
    return source === "provider"
      ? "Managed by the auth provider: change it there."
      : "Managed by the auth provider, which reports no known role for this subject: the catalog's default role applies.";
  }
  if (source === "stored") return "Stored assignment: it overrides the auth provider's role.";
  if (source === "provider") return "No stored role: the auth provider's role applies.";
  return "No stored role and no known provider role: the catalog's default role applies.";
}

function RoleCard({
  subject,
  catalog,
  canWrite,
  external,
  onChange,
}: {
  subject: SubjectDetail;
  catalog: CatalogIndex | undefined;
  canWrite: boolean;
  external: boolean;
  onChange: () => void;
}) {
  // An older server sends no roleSource: a stored role, else the default.
  const source: RoleSource = subject.roleSource ?? (subject.role !== null ? "stored" : "default");
  const eff = { role: subject.effectiveRole, source };
  return (
    <SectionCard
      title="Role"
      actions={
        canWrite ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<KeyRound className="size-4" />}
            onClick={onChange}
          >
            Change role
          </Button>
        ) : null
      }
    >
      <div className="flex flex-wrap items-center gap-3" data-testid="subject-role">
        {eff.role ? (
          <RoleChip role={eff.role} catalog={catalog} muted={eff.source === "default"} />
        ) : null}
        <RoleSourceLabel source={eff.source} />
        <span className="text-[13px] text-muted-foreground">{roleNote(eff.source, external)}</span>
      </div>
    </SectionCard>
  );
}

/** `YYYY-MM-DDTHH:mm` (a `datetime-local` value) → ISO, or `null` when empty / invalid. */
const localToIso = (value: string): string | null => {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
};

function GrantDialog({
  open,
  onClose,
  subject,
  catalog,
}: {
  open: boolean;
  onClose: () => void;
  subject: SubjectDetail;
  catalog: CatalogIndex;
}) {
  const held = new Set(subject.grants.map((g) => g.permission));
  const options = catalog.view.assignable
    .filter((p) => !held.has(p.key))
    .map((p) => ({
      value: p.key,
      label: p.label,
      ...(p.description ? { description: p.description } : {}),
    }));
  const [permission, setPermission] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [expires, setExpires] = React.useState("");
  const reset = () => {
    setPermission("");
    setReason("");
    setExpires("");
  };
  const close = () => {
    reset();
    onClose();
  };
  const mutation = useWrite(grant, {
    success: (vars, result) =>
      result.created
        ? `Granted ${catalog.permission(vars.permission).label} to ${vars.subject}`
        : `${vars.subject} already had ${catalog.permission(vars.permission).label}`,
    error: "Could not grant the permission",
    onSuccess: close,
  });
  const expiresAt = localToIso(expires);
  const pastExpiry = expiresAt !== null && Date.parse(expiresAt) <= Date.now();
  const submit = () =>
    mutation.mutate({
      subject: subject.id,
      permission,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      ...(expiresAt ? { expiresAt } : {}),
    });

  return (
    <ModalDialog
      open={open}
      onClose={close}
      title="Grant permission"
      description={
        <>
          To <Mono>{subject.id}</Mono>. Granting is idempotent: granting a held permission changes
          nothing.
        </>
      }
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            loading={mutation.isPending}
            disabled={!permission || pastExpiry}
          >
            Grant
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Permission">
          {options.length === 0 ? (
            <span className="text-[13px] text-muted-foreground">
              Every assignable permission is already granted.
            </span>
          ) : (
            <Dropdown
              aria-label="Permission"
              value={permission}
              onValueChange={setPermission}
              options={options}
              placeholder="Choose a permission"
            />
          )}
        </Field>
        <Field
          label="Reason"
          htmlFor="grant-reason"
          hint="Recorded with the grant and in the history."
        >
          <TextInput
            id="grant-reason"
            placeholder="e.g. Support escalation #4521"
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <Field
          label="Expires"
          htmlFor="grant-expires"
          hint={
            pastExpiry
              ? "Must be in the future."
              : "Optional: leave empty for a grant that never expires."
          }
        >
          <TextInput
            id="grant-expires"
            type="datetime-local"
            value={expires}
            onChange={(e) => setExpires(e.target.value)}
          />
        </Field>
      </div>
    </ModalDialog>
  );
}

function RevokeDialog({
  grant: target,
  catalog,
  onClose,
}: {
  grant: Grant | null;
  catalog: CatalogIndex | undefined;
  onClose: () => void;
}) {
  const [reason, setReason] = React.useState("");
  const close = () => {
    setReason("");
    onClose();
  };
  const label = target ? (catalog?.permission(target.permission).label ?? target.permission) : "";
  const mutation = useWrite(
    (vars: { subject: string; permission: string; reason?: string }) =>
      revoke(vars.subject, vars.permission, vars.reason),
    {
      success: (vars) => `Revoked ${label} from ${vars.subject}`,
      error: "Could not revoke the permission",
      onSuccess: close,
    },
  );
  return (
    <ConfirmDialog
      open={target !== null}
      onClose={close}
      onConfirm={() =>
        target &&
        mutation.mutate({
          subject: target.subject,
          permission: target.permission,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        })
      }
      title="Revoke permission"
      confirmLabel="Revoke"
      danger
      loading={mutation.isPending}
    >
      <div className="grid gap-4">
        <p className="text-[13px] text-muted-foreground">
          Revoke <strong className="text-foreground">{label}</strong> from{" "}
          <Mono>{target?.subject}</Mono>? Checks stop counting it right away.
        </p>
        <Field label="Reason" htmlFor="revoke-reason" hint="Recorded in the history.">
          <TextInput
            id="revoke-reason"
            placeholder="e.g. Escalation closed"
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
    </ConfirmDialog>
  );
}

const CLEAR = "__default__";

function RoleDialog({
  open,
  onClose,
  subject,
  catalog,
}: {
  open: boolean;
  onClose: () => void;
  subject: SubjectDetail;
  catalog: CatalogIndex;
}) {
  const [role, setRole] = React.useState<string>(subject.role ?? CLEAR);
  const [reason, setReason] = React.useState("");
  React.useEffect(() => {
    if (open) setRole(subject.role ?? CLEAR);
  }, [open, subject.role]);
  const close = () => {
    setReason("");
    onClose();
  };
  const mutation = useWrite(
    (vars: { role: string | null; reason?: string }) =>
      updateSubject(subject.id, {
        role: vars.role,
        ...(vars.reason ? { reason: vars.reason } : {}),
      }),
    {
      success: (vars) =>
        vars.role
          ? `${subject.id} is now ${catalog.roleLabel(vars.role)}`
          : `Cleared the stored role of ${subject.id}`,
      error: "Could not change the role",
      onSuccess: close,
    },
  );
  const options = [
    {
      value: CLEAR,
      label: "No stored role",
      description: `The auth provider's role, else ${catalog.roleLabel(catalog.view.defaultRole)}`,
    },
    ...catalog.view.roles
      .filter((r) => r.key !== catalog.view.guestRole)
      .map((r) => ({
        value: r.key,
        label: r.label,
        ...(r.description ? { description: r.description } : {}),
      })),
  ];
  const next = role === CLEAR ? null : role;
  return (
    <ModalDialog
      open={open}
      onClose={close}
      title="Change role"
      description={
        <>
          The stored role of <Mono>{subject.id}</Mono> overrides the role the auth provider reports.
        </>
      }
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              mutation.mutate({ role: next, ...(reason.trim() ? { reason: reason.trim() } : {}) })
            }
            loading={mutation.isPending}
            disabled={next === (subject.role ?? null)}
          >
            Save role
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Role">
          <Dropdown aria-label="Role" value={role} onValueChange={setRole} options={options} />
        </Field>
        <Field label="Reason" htmlFor="role-reason" hint="Recorded in the history.">
          <TextInput
            id="role-reason"
            placeholder="e.g. Promoted to editor"
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
    </ModalDialog>
  );
}

function RecentHistory({
  id,
  ctx,
  catalog,
}: {
  id: string;
  ctx: ShellContext;
  catalog: CatalogIndex | undefined;
}) {
  const query = useQuery({
    queryKey: [...keys.history, id, "recent"],
    queryFn: () => listHistory({ subject: id, limit: 10 }),
    staleTime: 5_000,
  });
  const entries = query.data?.entries ?? [];
  return (
    <SectionCard
      title="Recent history"
      flush
      actions={
        <Button size="sm" variant="ghost" onClick={() => ctx.go("/history", { subject: id })}>
          All history
        </Button>
      }
    >
      {query.isLoading ? (
        <p className="px-5 py-6 text-[13px] text-muted-foreground">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="px-5 py-6 text-[13px] text-muted-foreground">No history yet.</p>
      ) : (
        <DataTable label="Recent history" head={["When", "Change", "Detail", "By", "Reason"]}>
          {entries.map((e) => (
            <tr key={e.id}>
              <td className="px-4 py-3 text-[13px]">
                <When at={e.at} />
              </td>
              <td className="px-4 py-3">
                <HistoryType type={e.type} />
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
      )}
    </SectionCard>
  );
}
