/**
 * In-memory stand-ins for the sibling packages, shaped like the parts the
 * bridges and the rules use — so the example needs no extra installs. Swap
 * them for the real engines:
 *
 * - `createEntitlements(...)` from `@xtandard/entitlements` (`check(customer, feature)`);
 * - `createAuditCore(...)` from `@xtandard/audit` (`record(input)`);
 * - `createWebhooksCore(...)` from `@xtandard/webhooks` (`upsertEventType`, `publish`).
 */
import type { AuditRecordInputLike, AuditRecorderLike } from "@xtandard/permissions/bridges/audit";
import type {
  WebhooksPublishInputLike,
  WebhooksPublisherLike,
} from "@xtandard/permissions/bridges/webhooks";

/** A plan check, as `@xtandard/entitlements` answers it (the fields used here). */
export interface EntitlementDecision {
  allowed: boolean;
  reason: string;
  unlockedBy: string[];
}

/** Entitlements: which organization is on which plan, and what each plan includes. */
export function fakeEntitlements(plans: Record<string, "free" | "pro">) {
  const features: Record<"free" | "pro", string[]> = { free: [], pro: ["export_pdf"] };
  return {
    async check(org: string, feature: string): Promise<EntitlementDecision> {
      const allowed = features[plans[org] ?? "free"].includes(feature);
      return {
        allowed,
        reason: allowed ? "plan" : "not_in_plan",
        unlockedBy: allowed ? [] : ["pro"],
      };
    },
  };
}

/** An audit log that keeps what it records. `fail` makes the next `record` throw. */
export function fakeAudit(): AuditRecorderLike & { events: AuditRecordInputLike[]; fail: boolean } {
  const log = {
    events: [] as AuditRecordInputLike[],
    fail: false,
    record(input: AuditRecordInputLike) {
      if (log.fail) {
        log.fail = false;
        throw new Error("audit log unavailable");
      }
      log.events.push(input);
    },
  };
  return log;
}

/**
 * A webhooks core: it rejects unknown event types (like `@xtandard/webhooks`
 * by default) and dedupes by idempotency key.
 */
export function fakeWebhooks(): WebhooksPublisherLike & {
  messages: Array<WebhooksPublishInputLike & { application: string }>;
  upsertEventType(type: { name: string }): Promise<void>;
} {
  const types = new Set<string>();
  const seen = new Set<string>();
  const messages: Array<WebhooksPublishInputLike & { application: string }> = [];
  return {
    messages,
    async upsertEventType(type) {
      types.add(type.name);
    },
    async publish(application, input) {
      if (!types.has(input.eventType)) throw new Error(`unknown event type ${input.eventType}`);
      if (input.idempotencyKey && seen.has(input.idempotencyKey)) return { duplicate: true };
      if (input.idempotencyKey) seen.add(input.idempotencyKey);
      messages.push({ application, ...input });
      return { duplicate: false };
    },
  };
}
