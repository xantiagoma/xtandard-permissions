/**
 * Small presentational pieces shared by the views: tables, role and permission
 * chips, form fields and the history line.
 *
 * @module
 */

import React from "react";
import { Badge, cn, formatDateTime, Mono, relativeTime } from "@xtandard/kit/ui";
import type { CatalogIndex } from "../lib/queries.ts";
import type { HistoryEntry, RoleSource } from "../types.ts";

/** An edge-to-edge table inside a card. */
export function DataTable({
  head,
  children,
  label,
}: {
  head: (string | { label: string; className?: string })[];
  children: React.ReactNode;
  label?: string;
}): React.ReactElement {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse" aria-label={label}>
        <thead>
          <tr className="border-b border-border">
            {head.map((h, i) => {
              const { label: text, className } = typeof h === "string" ? { label: h } : h;
              return (
                <th
                  key={text || i}
                  className={cn(
                    "whitespace-nowrap px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground",
                    className,
                  )}
                >
                  {text}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}

/** A card holding a {@link DataTable}. */
export function TableCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("overflow-hidden rounded-xl border border-border bg-card", className)}>
      {children}
    </div>
  );
}

/** A role, by label, with its key on hover; `muted` for a role that only applies by default. */
export function RoleChip({
  role,
  catalog,
  muted,
}: {
  role: string;
  catalog?: CatalogIndex;
  muted?: boolean;
}): React.ReactElement {
  const label = catalog?.roleLabel(role) ?? role;
  return (
    <span
      title={role}
      data-role={role}
      className={cn(
        "inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium",
        muted
          ? "border-dashed border-border text-muted-foreground"
          : "border-accent/35 bg-accent/10 text-accent",
      )}
    >
      {label}
    </span>
  );
}

const ROLE_SOURCE_LABEL: Record<RoleSource, string> = {
  stored: "stored",
  provider: "from auth provider",
  default: "default — provider role unknown",
};

/** What decided an effective role, as a short muted label. */
export function RoleSourceLabel({ source }: { source: RoleSource }): React.ReactElement {
  return (
    <span className="text-xs text-muted-foreground" data-role-source={source}>
      {ROLE_SOURCE_LABEL[source]}
    </span>
  );
}

/** A permission: label over its key. */
export function PermissionName({
  permission,
  catalog,
}: {
  permission: string;
  catalog?: CatalogIndex;
}): React.ReactElement {
  const p = catalog?.permission(permission) ?? { key: permission, label: permission };
  return (
    <span className="flex flex-col">
      <span className="text-[13px] font-medium text-foreground">{p.label}</span>
      {p.label !== p.key ? <Mono className="text-xs text-muted-foreground">{p.key}</Mono> : null}
    </span>
  );
}

/** A label + control pair for dialogs and forms. */
export function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  htmlFor?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** A timestamp: relative, with the full date on hover. */
export function When({ at }: { at: string | null | undefined }): React.ReactElement {
  if (!at) return <span className="text-muted-foreground">—</span>;
  return (
    <time dateTime={at} title={formatDateTime(at)} className="whitespace-nowrap tabular-nums">
      {relativeTime(at)}
    </time>
  );
}

/** True when an ISO expiry has passed. */
export const isExpired = (expiresAt: string | null | undefined, now = Date.now()): boolean =>
  !!expiresAt && Date.parse(expiresAt) <= now;

/** A grant's expiry: "never", the date, or an "expired" badge. */
export function Expiry({
  expiresAt,
}: {
  expiresAt: string | null | undefined;
}): React.ReactElement {
  if (!expiresAt) return <span className="text-muted-foreground">never</span>;
  if (isExpired(expiresAt)) {
    return (
      <span className="flex items-center gap-1.5" title={formatDateTime(expiresAt)}>
        <Badge className="border-destructive/30 bg-destructive/10 text-destructive">Expired</Badge>
      </span>
    );
  }
  return (
    <time dateTime={expiresAt} title={formatDateTime(expiresAt)} className="tabular-nums">
      {formatDateTime(expiresAt)}
    </time>
  );
}

const TYPE_TONE: Record<string, string> = {
  grant: "border-success/30 bg-success/10 text-success",
  revoke: "border-destructive/30 bg-destructive/10 text-destructive",
  role: "border-info/30 bg-info/10 text-info",
  relate: "border-success/30 bg-success/10 text-success",
  unrelate: "border-destructive/30 bg-destructive/10 text-destructive",
};

/** A history entry's type badge. */
export function HistoryType({ type }: { type: string }): React.ReactElement {
  return <Badge className={TYPE_TONE[type]}>{type}</Badge>;
}

/** What a history entry did, in words. */
export function HistoryDetail({
  entry,
  catalog,
}: {
  entry: HistoryEntry;
  catalog?: CatalogIndex;
}): React.ReactElement {
  if (entry.type === "relate" || entry.type === "unrelate") {
    return (
      <span className="flex flex-col text-[13px]">
        <Mono className="text-[13px]">
          {entry.object}#{entry.relation}
        </Mono>
      </span>
    );
  }
  if (entry.type === "role") {
    const from = entry.previousRole ?? null;
    const to = entry.role ?? null;
    return (
      <span className="flex flex-wrap items-center gap-1.5 text-[13px]">
        {from ? (
          <RoleChip role={from} catalog={catalog} muted />
        ) : (
          <span className="text-muted-foreground">default</span>
        )}
        <span aria-hidden className="text-muted-foreground">
          →
        </span>
        {to ? (
          <RoleChip role={to} catalog={catalog} />
        ) : (
          <span className="text-muted-foreground">cleared</span>
        )}
      </span>
    );
  }
  const label = entry.permission
    ? (catalog?.permission(entry.permission).label ?? entry.permission)
    : "";
  return (
    <span className="flex flex-col text-[13px]">
      <span className="font-medium">{label}</span>
      {entry.permission && label !== entry.permission ? (
        <Mono className="text-xs text-muted-foreground">{entry.permission}</Mono>
      ) : null}
      {entry.type === "grant" && entry.expiresAt ? (
        <span className="text-xs text-muted-foreground">
          until {formatDateTime(entry.expiresAt)}
        </span>
      ) : null}
    </span>
  );
}

/** An actor id, or "system". */
export function ActorName({ actor }: { actor: string | null | undefined }): React.ReactElement {
  return actor ? (
    <Mono className="text-[13px]">{actor}</Mono>
  ) : (
    <span className="text-muted-foreground">system</span>
  );
}
