/**
 * Shared TanStack Query hooks, cache keys and the write mutation (toasts +
 * invalidation) for the views.
 *
 * @module
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@xtandard/kit/ui";
import { getCatalog } from "../api.ts";
import {
  errorMessage,
  type CatalogView,
  type LabeledKey,
  type RelationTypeView,
} from "../types.ts";

/** Cache keys (invalidate by prefix after mutations). */
export const keys = {
  config: ["config"] as const,
  catalog: ["catalog"] as const,
  subjects: ["subjects"] as const,
  subject: (id: string) => ["subject", id] as const,
  history: ["history"] as const,
  relationships: ["relationships"] as const,
};

/** The catalog, indexed for lookups. */
export interface CatalogIndex {
  view: CatalogView;
  /** A role's label (the key when unknown). */
  roleLabel: (key: string | null | undefined) => string;
  /** A permission's label and description (the key when unknown). */
  permission: (key: string) => LabeledKey;
  /** The role a subject without a stored role resolves to in the panel. */
  effectiveRole: (stored: string | null | undefined) => { role: string; stored: boolean };
  /** The relation schema (ReBAC), `[]` when the catalog declares none. */
  relations: RelationTypeView[];
}

/** Build a {@link CatalogIndex} from the catalog view. */
export function indexCatalog(view: CatalogView): CatalogIndex {
  const roles = new Map(view.roles.map((r) => [r.key, r]));
  const perms = new Map(view.assignable.map((p) => [p.key, p]));
  return {
    view,
    roleLabel: (key) => (key ? (roles.get(key)?.label ?? key) : ""),
    permission: (key) => perms.get(key) ?? { key, label: key },
    effectiveRole: (stored) =>
      stored && roles.has(stored)
        ? { role: stored, stored: true }
        : { role: view.defaultRole, stored: false },
    relations: view.relations ?? [],
  };
}

/** The catalog (`GET /api/catalog`), indexed. Cached for the session. */
export function useCatalog() {
  return useQuery({
    queryKey: keys.catalog,
    queryFn: getCatalog,
    staleTime: 5 * 60_000,
    select: indexCatalog,
  });
}

/** Options for {@link useWrite}. */
export interface WriteOptions<V, R> {
  /** Toast on success (string, or built from the variables / result). */
  success: string | ((vars: V, result: R) => string);
  /** Toast title on failure; the server's message is the detail. */
  error: string;
  /** Runs after the caches are invalidated (close a dialog…). */
  onSuccess?: (result: R, vars: V) => void;
}

/** A write (grant, revoke, role) with toasts and invalidation of subjects and history. */
export function useWrite<V, R = unknown>(fn: (vars: V) => Promise<R>, options: WriteOptions<V, R>) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result, vars) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["subject"] }),
        qc.invalidateQueries({ queryKey: keys.subjects }),
        qc.invalidateQueries({ queryKey: keys.history }),
        qc.invalidateQueries({ queryKey: keys.relationships }),
      ]);
      toast.add(
        "success",
        typeof options.success === "function" ? options.success(vars, result) : options.success,
      );
      options.onSuccess?.(result, vars);
    },
    onError: (error) => toast.add("error", options.error, errorMessage(error)),
  });
}
