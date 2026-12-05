/**
 * Relationships (ReBAC, ADR 0013): the tuple store, the tuple reader the lib's checker plugs into,
 * `checkRelation`, `listObjects`, `listRelationSubjects` and the synchronous preload for rules.
 * **The lib evaluates** (`@xtandard/lib/policy/rebac`: schema, `check`, `explain`, reverse edges);
 * this module stores, indexes and lists. The engine (`createPermissions`) mixes these methods in.
 *
 * Storage: one forward key per tuple, `perm/rel/{objectType}/{objectId}/{relation}/{subject}`
 * (unique on every driver, so writes are idempotent), plus a reverse key per tuple under
 * `perm/relrev/{subjectType}/{subjectId}/{_ | #relation}/…` for listing. A write sets the forward
 * key, then the reverse key; a delete removes the reverse key, then the forward key. So a crash
 * between the two leaves a forward key without its reverse (listing misses the tuple; checks still
 * see it), never the other way round; `repairRelationships()` restores the invariant.
 *
 * @module
 */

import { parseInput } from "@xtandard/kit/util";
import type { Actor } from "@xtandard/kit/util";
import {
  runAfter,
  runBefore,
  type HookErrorReporter,
  type PermissionsHooks,
} from "./hooks/contract.ts";
import {
  objectRelationshipsPrefix,
  parseRelationshipKey,
  parseReverseRelationshipKey,
  relationshipKey,
  relationshipsPrefix,
  relationshipTypePrefix,
  relationSubjectsPrefix,
  reverseRelationshipKey,
  reverseRelationshipsPrefix,
  subjectReversePrefix,
} from "./keys.ts";
import {
  createMemoryTuples,
  createRelationChecker,
  hasRelation,
  isAllowedTuple,
  relationEdges,
  RelationSchemaError,
  type ObjectRef,
  type RelationEdge,
  type RelationExplanation,
  type RelationExpr,
  type RelationSchema,
  type RelationTuple,
  type SubjectRef,
  type TupleReadContext,
} from "./policy.ts";
import {
  listObjectsQuerySchema,
  listRelationSubjectsQuerySchema,
  relationCheckSchema,
  relationshipInputSchema,
  relationshipQuerySchema,
  type HistoryEntry,
  type Relationship,
  type RelationshipInput,
  type RelationshipPage,
  type RelationshipQuery,
} from "./schema.ts";
import { isCompareAndSwap, type PermissionsStorage } from "./storage/contract.ts";

// ─── Public types ───────────────────────────────────────────────────────────────────────────

/** A relationship check: does `subject` have `relation` on `object`? */
export interface RelationCheckQuery<S extends RelationSchema = RelationSchema> {
  /** `"user:ana"`, or a userset such as `"group:eng#member"`. */
  subject: SubjectRef<S>;
  /** A relation of the object's type. */
  relation: string;
  /** `"doc:1"`. */
  object: ObjectRef<S>;
}

/** What `checkRelation()` returns: the lib's explanation (the chain of relations that granted it). */
export type RelationCheckResult = RelationExplanation;

/** Query of `listObjects()`: the objects of `type` on which `subject` has `relation`. */
export interface ListObjectsQuery<S extends RelationSchema = RelationSchema> {
  subject: SubjectRef<S>;
  relation: string;
  type: keyof S & string;
}

/** Query of `listRelationSubjects()`: who has `relation` on `object`. */
export interface ListRelationSubjectsQuery<S extends RelationSchema = RelationSchema> {
  object: ObjectRef<S>;
  relation: string;
  /** Only subjects of this type (`"user"`). */
  type?: keyof S & string;
}

/** What `writeRelationship()` returns. */
export interface WriteRelationshipResult {
  relationship: Relationship;
  /** `false` when the tuple was already stored (no history, no hooks). */
  created: boolean;
}

/** What `deleteRelationship()` returns. */
export interface DeleteRelationshipResult {
  /** `false` when there was nothing to delete. */
  removed: boolean;
  relationship: Relationship | null;
}

/** What `repairRelationships()` found and fixed. */
export interface RepairReport {
  /** Forward keys scanned. */
  scanned: number;
  /** Reverse keys written for forward keys that had none. */
  restored: number;
  /** Reverse keys removed because their forward key is gone. */
  removed: number;
}

/**
 * Relationships preloaded for synchronous checks (inside permix rules, which stay synchronous,
 * ADR 0005). Built by `loadRelations(objects)`: every tuple of those objects and of every object
 * reachable from them (usersets, `from` parents) is in memory, so checks against those objects
 * need no I/O. A check against an object that was not loaded sees no tuples (denied).
 */
export interface RelationFacts<S extends RelationSchema = RelationSchema> {
  /** `true` when `subject` has `relation` on `object` (synchronous). */
  check(query: RelationCheckQuery<S>): boolean;
  /** `check` with the chain of relations that granted it. */
  explain(query: RelationCheckQuery<S>): RelationExplanation;
  /** Shorthand for rules: `relation("user:ana", "editor", "doc:1")`. */
  relation(subject: SubjectRef<S>, relation: string, object: ObjectRef<S>): boolean;
  /** The loaded tuples. */
  tuples(): RelationTuple[];
}

/** Options of `loadRelations()`. */
export interface LoadRelationsOptions {
  /** Stop after loading this many objects (default 1 000). */
  maxObjects?: number;
}

/** ReBAC options of the engine. */
export interface RelationsOptions {
  /** Maximum relation hops per check and per listing walk (the lib's `maxDepth`). Default 25. */
  maxDepth?: number;
}

/** The relationship methods of the engine. */
export interface RelationshipsApi<S extends RelationSchema = RelationSchema> {
  /**
   * Store a relationship. Validated against the catalog's relation schema (`isAllowedTuple`).
   * Idempotent: a stored tuple comes back with `created: false` (no history, no hooks).
   *
   * @throws {RelationSchemaError} no `relations` in the catalog, or a tuple the schema doesn't
   * allow. `ValidationError` malformed input. `ReadonlyError`.
   */
  writeRelationship(input: RelationshipInput): Promise<WriteRelationshipResult>;
  /** Delete a relationship. Idempotent (`removed: false` when absent). */
  deleteRelationship(input: RelationshipInput): Promise<DeleteRelationshipResult>;
  /**
   * Stored relationships by object (`doc:1`, or a bare type `doc`), relation and/or subject,
   * sorted by key (object type, id, relation, subject), paginated by `cursor`.
   */
  readRelationships(query?: RelationshipQuery): Promise<RelationshipPage>;
  /** Does `subject` have `relation` on `object`? With the chain of relations that decided it. */
  checkRelation(
    query: RelationCheckQuery<S>,
    context?: TupleReadContext,
  ): Promise<RelationCheckResult>;
  /**
   * The objects of `type` on which `subject` has `relation`, sorted: a walk backwards over the
   * reverse index (bounded by `maxDepth`); candidates reached through an intersection or an
   * exclusion are confirmed with `checkRelation`.
   */
  listObjects(query: ListObjectsQuery<S>): Promise<string[]>;
  /**
   * The subjects (plain objects and `type:*` wildcards; usersets are expanded) that have
   * `relation` on `object`, sorted. Candidates under an intersection or an exclusion are
   * confirmed with `checkRelation`.
   */
  listRelationSubjects(query: ListRelationSubjectsQuery<S>): Promise<string[]>;
  /** Preload the tuples around `objects` for synchronous checks (see {@link RelationFacts}). */
  loadRelations(
    objects: readonly ObjectRef<S>[],
    options?: LoadRelationsOptions,
  ): Promise<RelationFacts<S>>;
  /** Restore the forward ⊇ reverse key invariant after a crash or a partial copy. */
  repairRelationships(): Promise<RepairReport>;
}

/** What the engine hands this module. */
export interface RelationshipsDeps {
  storage: PermissionsStorage;
  schema: RelationSchema | null;
  options: RelationsOptions | undefined;
  hooks: PermissionsHooks[];
  onHookError: HookErrorReporter;
  nowIso: () => string;
  assertWritable: (operation: string) => void;
  withLock: <T>(key: string, fn: () => Promise<T>) => Promise<T>;
  appendHistory: (entry: Omit<HistoryEntry, "id" | "at">, at: string) => Promise<void>;
  toActor: (actor: string | Actor | null | undefined) => Actor | null;
}

// ─── Implementation ─────────────────────────────────────────────────────────────────────────

const DEFAULT_PAGE = 100;
const DEFAULT_MAX_OBJECTS = 1_000;

interface Ref {
  type: string;
  id: string;
  /** `type:id` */
  object: string;
  /** For a userset. */
  relation?: string;
}

const parseRef = (ref: string): Ref => {
  const hash = ref.indexOf("#");
  const object = hash === -1 ? ref : ref.slice(0, hash);
  const colon = object.indexOf(":");
  return {
    type: object.slice(0, colon),
    id: object.slice(colon + 1),
    object,
    ...(hash === -1 ? {} : { relation: ref.slice(hash + 1) }),
  };
};

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Run `fn` over `items` with at most `limit` in flight. */
async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = Array.from({ length: items.length }) as R[];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await fn(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Build the relationship methods over the engine's plumbing. */
export function createRelationships<S extends RelationSchema>(
  deps: RelationshipsDeps,
): RelationshipsApi<S> {
  const { storage, hooks, onHookError } = deps;
  const maxDepth = deps.options?.maxDepth ?? 25;

  const requireSchema = (): RelationSchema => {
    if (!deps.schema) {
      throw new RelationSchemaError(
        "This catalog declares no relations: pass `relations` to definePermissions to use ReBAC.",
      );
    }
    return deps.schema;
  };

  // --- reading tuples -------------------------------------------------------------------------

  /**
   * Coalesces identical reads that are in flight at the same time (concurrent checks of the same
   * object share one `getKeys`); within one check the lib already reads each pair once.
   */
  const inflight = new Map<string, Promise<string[]>>();
  const scan = (prefix: string, parse: (key: string) => string | null): Promise<string[]> => {
    let pending = inflight.get(prefix);
    if (!pending) {
      pending = storage
        .getKeys(prefix)
        .then((keys) => keys.map(parse).filter((value): value is string => value !== null))
        .finally(() => inflight.delete(prefix));
      inflight.set(prefix, pending);
    }
    return pending;
  };

  /** The tuple reader the lib's checker plugs into: subjects stored on `(object, relation)`. */
  const read = (object: string, relation: string, context: TupleReadContext = {}) => {
    context.signal?.throwIfAborted();
    const prefix = relationSubjectsPrefix(object, relation);
    return scan(prefix, (key) => {
      const parsed = parseRelationshipKey(key);
      return parsed && parsed.object === object && parsed.relation === relation
        ? parsed.subject
        : null;
    });
  };

  let checker: ReturnType<typeof createRelationChecker> | null = null;
  const getChecker = () => {
    if (!checker) checker = createRelationChecker(requireSchema(), { read, maxDepth });
    return checker;
  };

  let edgesBySource: Map<string, RelationEdge[]> | null = null;
  const sourceKey = (type: string, relation: string | undefined) => `${type}#${relation ?? ""}`;
  const edgesFrom = (type: string, relation: string | undefined): RelationEdge[] => {
    if (!edgesBySource) {
      edgesBySource = new Map();
      for (const edge of relationEdges(requireSchema())) {
        const key = sourceKey(edge.source.type, edge.source.relation);
        const list = edgesBySource.get(key);
        if (list) list.push(edge);
        else edgesBySource.set(key, [edge]);
      }
    }
    return edgesBySource.get(sourceKey(type, relation)) ?? [];
  };

  // --- validation -----------------------------------------------------------------------------

  const validTuple = (input: RelationshipInput) => {
    const schema = requireSchema();
    const parsed = parseInput(relationshipInputSchema, input);
    const tuple = {
      object: parsed.object,
      relation: parsed.relation,
      subject: parsed.subject,
    } as RelationTuple;
    if (!isAllowedTuple(schema, tuple)) {
      const { type } = parseRef(tuple.object);
      throw new RelationSchemaError(
        hasRelation(schema, type, tuple.relation)
          ? `The schema doesn't allow "${tuple.subject}" on ${type}#${tuple.relation}.`
          : `Unknown relation "${type}#${tuple.relation}".`,
      );
    }
    return { parsed, tuple };
  };

  const validQuery = (relation: string, object: string) => {
    const schema = requireSchema();
    const { type } = parseRef(object);
    if (!hasRelation(schema, type, relation)) {
      throw new RelationSchemaError(`Unknown relation "${type}#${relation}".`);
    }
  };

  // --- writes ---------------------------------------------------------------------------------

  async function writeRelationship(input: RelationshipInput): Promise<WriteRelationshipResult> {
    deps.assertWritable("write relationship");
    const { parsed, tuple } = validTuple(input);
    const actor = deps.toActor(parsed.actor);
    const key = relationshipKey(tuple.object, tuple.relation, tuple.subject);
    const reverse = reverseRelationshipKey(tuple.object, tuple.relation, tuple.subject);
    return deps.withLock(key, async () => {
      const existing = await storage.getItem<Relationship>(key);
      if (existing) {
        // Idempotent; heal a missing reverse key on the way.
        if ((await storage.getItem(reverse)) === null) await storage.setItem(reverse, tuple);
        return { relationship: existing, created: false };
      }
      const at = deps.nowIso();
      const relationship: Relationship = {
        object: tuple.object,
        relation: tuple.relation,
        subject: tuple.subject,
        createdBy: actor?.id ?? null,
        createdAt: at,
        ...(parsed.reason !== undefined ? { reason: parsed.reason } : {}),
      };
      await runBefore(hooks, {
        type: "relationship.write",
        subject: tuple.subject,
        relationship,
        actor,
      });
      if (isCompareAndSwap(storage)) {
        // Insert-if-absent: of N concurrent writers (any process), exactly one wins.
        if (!(await storage.compareAndSwap({ key, expected: null, next: relationship }))) {
          const winner = await storage.getItem<Relationship>(key);
          if (winner) return { relationship: winner, created: false };
          throw new Error(`writeRelationship: storage kept changing "${key}"; giving up`);
        }
      } else {
        await storage.setItem(key, relationship);
      }
      await storage.setItem(reverse, tuple);
      await deps.appendHistory(
        {
          type: "relate",
          subject: tuple.subject,
          object: tuple.object,
          relation: tuple.relation,
          actor: actor?.id ?? null,
          ...(parsed.reason !== undefined ? { reason: parsed.reason } : {}),
        },
        at,
      );
      await runAfter(
        hooks,
        { type: "relationship.written", subject: tuple.subject, relationship, actor, at },
        onHookError,
      );
      return { relationship, created: true };
    });
  }

  async function deleteRelationship(input: RelationshipInput): Promise<DeleteRelationshipResult> {
    deps.assertWritable("delete relationship");
    requireSchema();
    // Deletes are validated for shape only: a tuple the schema no longer allows must stay deletable.
    const parsed = parseInput(relationshipInputSchema, input);
    const actor = deps.toActor(parsed.actor);
    const key = relationshipKey(parsed.object, parsed.relation, parsed.subject);
    const reverse = reverseRelationshipKey(parsed.object, parsed.relation, parsed.subject);
    return deps.withLock(key, async () => {
      const existing = await storage.getItem<Relationship>(key);
      if (!existing) {
        if ((await storage.getItem(reverse)) !== null) await storage.removeItem(reverse);
        return { removed: false, relationship: null };
      }
      const reason = parsed.reason !== undefined ? { reason: parsed.reason } : {};
      await runBefore(hooks, {
        type: "relationship.delete",
        subject: existing.subject,
        relationship: existing,
        actor,
        ...reason,
      });
      await storage.removeItem(reverse);
      await storage.removeItem(key);
      const at = deps.nowIso();
      await deps.appendHistory(
        {
          type: "unrelate",
          subject: existing.subject,
          object: existing.object,
          relation: existing.relation,
          actor: actor?.id ?? null,
          ...reason,
        },
        at,
      );
      await runAfter(
        hooks,
        {
          type: "relationship.deleted",
          subject: existing.subject,
          relationship: existing,
          actor,
          ...reason,
          at,
        },
        onHookError,
      );
      return { removed: true, relationship: existing };
    });
  }

  // --- reads ----------------------------------------------------------------------------------

  async function readRelationships(query: RelationshipQuery = {}): Promise<RelationshipPage> {
    const parsed = parseInput(relationshipQuerySchema, query);
    const limit = parsed.limit ?? DEFAULT_PAGE;
    const { object, relation, subject } = parsed;
    const isRef = object !== undefined && object.includes(":");
    let keys: string[];
    if (isRef && relation !== undefined && subject !== undefined) {
      keys = [relationshipKey(object, relation, subject)];
    } else if (subject !== undefined && !isRef) {
      // By subject: the reverse index, mapped back to forward keys.
      keys = (await storage.getKeys(subjectReversePrefix(subject)))
        .map(parseReverseRelationshipKey)
        .filter((t): t is NonNullable<typeof t> => t !== null && t.subject === subject)
        .filter((t) => object === undefined || parseRef(t.object).type === object)
        .map((t) => relationshipKey(t.object, t.relation, t.subject));
    } else if (isRef && relation !== undefined) {
      keys = await storage.getKeys(relationSubjectsPrefix(object, relation));
    } else if (isRef) {
      keys = await storage.getKeys(objectRelationshipsPrefix(object));
    } else if (object !== undefined) {
      keys = await storage.getKeys(relationshipTypePrefix(object));
    } else {
      keys = await storage.getKeys(relationshipsPrefix());
    }
    let tuples = keys
      .map((key) => ({ key, tuple: parseRelationshipKey(key) }))
      .filter(
        (entry) =>
          entry.tuple !== null &&
          (relation === undefined || entry.tuple.relation === relation) &&
          (subject === undefined || entry.tuple.subject === subject) &&
          (!isRef || entry.tuple.object === object),
      );
    tuples.sort((a, b) => byString(a.key, b.key));
    if (parsed.cursor !== undefined) {
      const after = parsed.cursor;
      tuples = tuples.filter((entry) => entry.key > after);
    }
    const page = tuples.slice(0, limit);
    const relationships = (
      await Promise.all(page.map((entry) => storage.getItem<Relationship>(entry.key)))
    ).filter((r): r is Relationship => r !== null && typeof r === "object");
    const last = page[page.length - 1];
    return { relationships, nextCursor: tuples.length > limit && last ? last.key : null };
  }

  async function checkRelation(
    query: RelationCheckQuery<S>,
    context: TupleReadContext = {},
  ): Promise<RelationCheckResult> {
    const parsed = parseInput(relationCheckSchema, query);
    validQuery(parsed.relation, parsed.object);
    return getChecker().explain(parsed as never, context);
  }

  /** `checkRelation(...).allowed`, `false` when the check throws (depth, stale schema). */
  const confirm = async (subject: string, relation: string, object: string): Promise<boolean> => {
    try {
      return (await getChecker().explain({ subject, relation, object } as never)).allowed;
    } catch {
      return false;
    }
  };

  async function listObjects(query: ListObjectsQuery<S>): Promise<string[]> {
    const parsed = parseInput(listObjectsQuerySchema, query);
    const schema = requireSchema();
    if (!hasRelation(schema, parsed.type, parsed.relation)) {
      throw new RelationSchemaError(`Unknown relation "${parsed.type}#${parsed.relation}".`);
    }
    const subject = parseRef(parsed.subject);

    /** Every tuple naming exactly `ref`, memoized for this walk. */
    const reverseMemo = new Map<string, Promise<{ object: string; relation: string }[]>>();
    const tuplesNaming = (ref: string) => {
      let pending = reverseMemo.get(ref);
      if (!pending) {
        pending = storage
          .getKeys(subjectReversePrefix(ref))
          .then((keys) =>
            keys
              .map(parseReverseRelationshipKey)
              .filter((t): t is NonNullable<typeof t> => t !== null && t.subject === ref),
          );
        reverseMemo.set(ref, pending);
      }
      return pending;
    };

    // Reached nodes: `subject` has `relation` on `object`; `exact: false` = must be confirmed.
    const reached = new Map<string, boolean>();
    const found = new Map<string, boolean>();
    let frontier: { object: string; relation: string; exact: boolean }[] = [];
    const reach = (object: string, relation: string, exact: boolean) => {
      const key = `${object}#${relation}`;
      const seen = reached.get(key);
      if (seen === true || (seen === false && !exact)) return;
      reached.set(key, exact);
      if (parseRef(object).type === parsed.type && relation === parsed.relation) {
        found.set(object, (found.get(object) ?? false) || exact);
      }
      frontier.push({ object, relation, exact });
    };
    /** Direct tuples on `(X, q)` naming `ref`, whose type `(sourceType, sourceRelation)` is allowed. */
    const viaDirect = async (
      ref: string,
      sourceType: string,
      sourceRelation: string | undefined,
      wildcard: boolean,
      exact: boolean,
    ) => {
      const edges = edgesFrom(sourceType, sourceRelation).filter(
        (edge) => edge.kind === "direct" && (edge.source.wildcard ?? false) === wildcard,
      );
      if (edges.length === 0) return;
      for (const tuple of await tuplesNaming(ref)) {
        const type = parseRef(tuple.object).type;
        for (const edge of edges) {
          if (edge.target.type === type && edge.target.relation === tuple.relation) {
            reach(tuple.object, tuple.relation, exact && edge.exact);
          }
        }
      }
    };

    if (subject.relation !== undefined) {
      reach(subject.object, subject.relation, true);
    } else {
      await viaDirect(parsed.subject, subject.type, undefined, false, true);
      if (subject.id !== "*")
        await viaDirect(`${subject.type}:*`, subject.type, undefined, true, true);
    }

    for (let depth = 0; frontier.length > 0 && depth < maxDepth; depth++) {
      const current = frontier;
      frontier = [];
      await mapLimit(current, 16, async (node) => {
        const { type } = parseRef(node.object);
        // Usersets: tuples whose subject is `object#relation`.
        await viaDirect(`${node.object}#${node.relation}`, type, node.relation, false, node.exact);
        for (const edge of edgesFrom(type, node.relation)) {
          if (edge.kind === "computed") {
            reach(node.object, edge.target.relation, node.exact && edge.exact);
          } else if (edge.kind === "from") {
            // Objects that hold `node.object` in their `tupleset` relation.
            for (const tuple of await tuplesNaming(node.object)) {
              if (
                tuple.relation === edge.tupleset &&
                parseRef(tuple.object).type === edge.target.type
              ) {
                reach(tuple.object, edge.target.relation, node.exact && edge.exact);
              }
            }
          }
        }
      });
    }

    const objects = [...found.keys()];
    const allowed = await mapLimit(objects, 16, async (object) =>
      found.get(object) ? true : confirm(parsed.subject, parsed.relation, object),
    );
    return objects.filter((_, i) => allowed[i]).sort(byString);
  }

  async function listRelationSubjects(query: ListRelationSubjectsQuery<S>): Promise<string[]> {
    const parsed = parseInput(listRelationSubjectsQuerySchema, query);
    const schema = requireSchema();
    validQuery(parsed.relation, parsed.object);

    const visited = new Map<string, boolean>();
    const candidates = new Map<string, boolean>();
    const add = (subject: string, exact: boolean) =>
      candidates.set(subject, (candidates.get(subject) ?? false) || exact);

    const expand = async (object: string, relation: string, depth: number, exact: boolean) => {
      if (depth > maxDepth) return;
      const key = `${object}#${relation}`;
      const seen = visited.get(key);
      if (seen === true || (seen === false && !exact)) return;
      visited.set(key, exact);
      const { type } = parseRef(object);
      if (!hasRelation(schema, type, relation)) return;
      await walk(schema[type]![relation]!, object, relation, depth, exact);
    };
    const walk = async (
      expr: RelationExpr,
      object: string,
      relation: string,
      depth: number,
      exact: boolean,
    ): Promise<void> => {
      switch (expr.kind) {
        case "direct":
          for (const stored of await read(object, relation)) {
            const ref = parseRef(stored);
            if (ref.relation !== undefined)
              await expand(ref.object, ref.relation, depth + 1, exact);
            else add(stored, exact);
          }
          return;
        case "computed":
          return expand(object, expr.relation, depth + 1, exact);
        case "from":
          for (const related of await read(object, expr.tupleset)) {
            if (!related.includes("#")) await expand(related, expr.relation, depth + 1, exact);
          }
          return;
        case "union":
          for (const child of expr.children) await walk(child, object, relation, depth, exact);
          return;
        case "intersection":
          for (const child of expr.children) await walk(child, object, relation, depth, false);
          return;
        case "exclusion":
          return walk(expr.base, object, relation, depth, false);
      }
    };
    await expand(parsed.object, parsed.relation, 0, true);

    const subjects = [...candidates.keys()].filter(
      (subject) => parsed.type === undefined || parseRef(subject).type === parsed.type,
    );
    const allowed = await mapLimit(subjects, 16, async (subject) =>
      candidates.get(subject) ? true : confirm(subject, parsed.relation, parsed.object),
    );
    return subjects.filter((_, i) => allowed[i]).sort(byString);
  }

  async function loadRelations(
    objects: readonly ObjectRef<S>[],
    options: LoadRelationsOptions = {},
  ): Promise<RelationFacts<S>> {
    const schema = requireSchema();
    const maxObjects = options.maxObjects ?? DEFAULT_MAX_OBJECTS;
    const memory = createMemoryTuples();
    const loaded = new Set<string>();
    let frontier = [...new Set(objects as readonly string[])];
    for (let depth = 0; frontier.length > 0 && depth <= maxDepth; depth++) {
      const batch = frontier
        .filter((object) => !loaded.has(object))
        .slice(0, maxObjects - loaded.size);
      frontier = [];
      for (const object of batch) loaded.add(object);
      const keys = await mapLimit(batch, 16, (object) =>
        storage.getKeys(objectRelationshipsPrefix(object)),
      );
      for (const tuple of keys.flat().map(parseRelationshipKey)) {
        if (!tuple) continue;
        memory.add(tuple as RelationTuple);
        // Follow usersets and `from` parents: any subject object whose type has relations.
        const ref = parseRef(tuple.subject);
        if (
          ref.id !== "*" &&
          Object.keys(schema[ref.type] ?? {}).length > 0 &&
          !loaded.has(ref.object)
        ) {
          frontier.push(ref.object);
        }
      }
      if (loaded.size >= maxObjects) break;
    }
    const sync = createRelationChecker(schema, { read: memory.read, maxDepth });
    return {
      check: (query) => sync.check(query as never),
      explain: (query) => sync.explain(query as never),
      relation: (subject, relation, object) => sync.check({ subject, relation, object } as never),
      tuples: memory.tuples,
    };
  }

  async function repairRelationships(): Promise<RepairReport> {
    deps.assertWritable("repair relationships");
    const [forward, reverse] = await Promise.all([
      storage.getKeys(relationshipsPrefix()),
      storage.getKeys(reverseRelationshipsPrefix()),
    ]);
    const reverseSet = new Set(reverse);
    const expected = new Set<string>();
    let restored = 0;
    let removed = 0;
    for (const key of forward) {
      const tuple = parseRelationshipKey(key);
      if (!tuple) continue;
      const rev = reverseRelationshipKey(tuple.object, tuple.relation, tuple.subject);
      expected.add(rev);
      if (!reverseSet.has(rev)) {
        await storage.setItem(rev, tuple);
        restored++;
      }
    }
    for (const key of reverse) {
      if (expected.has(key)) continue;
      const tuple = parseReverseRelationshipKey(key);
      // Re-check: the forward key may have been written since the scan.
      if (
        tuple &&
        (await storage.getItem(relationshipKey(tuple.object, tuple.relation, tuple.subject)))
      ) {
        continue;
      }
      await storage.removeItem(key);
      removed++;
    }
    return { scanned: forward.length, restored, removed };
  }

  return {
    writeRelationship,
    deleteRelationship,
    readRelationships,
    checkRelation,
    listObjects,
    listRelationSubjects,
    loadRelations,
    repairRelationships,
  };
}

// ─── Schema view (panel pickers, `/api/catalog`) ────────────────────────────────────────────

/** One relation of a type, as the panel shows it. */
export interface RelationView {
  name: string;
  /**
   * What may be stored on it (`"user"`, `"group#member"`, `"user:*"`); empty for a relation that
   * is only computed (it can't be written).
   */
  subjects: string[];
  /** A one-line rendering of the rule: `[user, group#member] or editor or viewer from parent`. */
  rule: string;
}

/** One object type and its relations. */
export interface RelationTypeView {
  type: string;
  relations: RelationView[];
}

/** Render a relation expression on one line. */
export function describeRelation(expr: RelationExpr): string {
  const wrap = (child: RelationExpr) =>
    child.kind === "union" || child.kind === "intersection" || child.kind === "exclusion"
      ? `(${describeRelation(child)})`
      : describeRelation(child);
  switch (expr.kind) {
    case "direct":
      return `[${expr.types.join(", ")}]`;
    case "computed":
      return expr.relation;
    case "from":
      return `${expr.relation} from ${expr.tupleset}`;
    case "union":
      return expr.children.map(wrap).join(" or ");
    case "intersection":
      return expr.children.map(wrap).join(" and ");
    case "exclusion":
      return `${wrap(expr.base)} but not ${wrap(expr.subtract)}`;
  }
}

const directSubjects = (expr: RelationExpr, out: string[] = []): string[] => {
  if (expr.kind === "direct") {
    for (const type of expr.types) if (!out.includes(type)) out.push(type);
  } else if (expr.kind === "union" || expr.kind === "intersection") {
    for (const child of expr.children) directSubjects(child, out);
  } else if (expr.kind === "exclusion") {
    directSubjects(expr.base, out);
    directSubjects(expr.subtract, out);
  }
  return out;
};

/** The relation schema as plain data (types, relations, writable subject types, rules). */
export function relationSchemaView(schema: RelationSchema): RelationTypeView[] {
  return Object.entries(schema).map(([type, relations]) => ({
    type,
    relations: Object.entries(relations).map(([name, expr]) => ({
      name,
      subjects: directSubjects(expr),
      rule: describeRelation(expr),
    })),
  }));
}
