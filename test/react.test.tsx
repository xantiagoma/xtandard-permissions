// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createPermissions } from "../src/engine.ts";
import { definePermissions } from "../src/catalog.ts";
import { asyncRule } from "../src/policy.ts";
import {
  abilityFromSnapshot,
  Can,
  canWith,
  createPermissionsReact,
  guestSnapshot,
  PermissionsProvider,
  useAbility,
  useCan,
  useExplain,
  usePermissions,
  type PermissionsSnapshot,
} from "../src/react/index.tsx";
import { createMemoryStorage } from "../src/storage/memory.ts";
import { catalog, type Post } from "./fixtures.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const member = (permissions: ("post:moderate" | "billing:refund")[] = []) =>
  ({ subject: { id: "u1", role: "member" }, permissions }) as const satisfies PermissionsSnapshot;

const own: Post = { id: "p1", authorId: "u1" };
const other: Post = { id: "p2", authorId: "u2" };

function Probe({ path, data }: { path: string; data?: unknown }) {
  const allowed = useCan(path, data);
  return (
    <span data-testid={`${path}:${(data as Post | undefined)?.id ?? "-"}`}>{String(allowed)}</span>
  );
}

describe("abilityFromSnapshot", () => {
  test("rebuilds the same decisions the engine makes on the server", async () => {
    const perms = createPermissions({ catalog, storage: createMemoryStorage() });
    await perms.grant({ subject: "u1", permission: "billing:refund", actor: "admin" });
    const snapshot = await perms.snapshot({ id: "u1", role: "member" });
    const client = abilityFromSnapshot(catalog, snapshot);
    for (const [path, data] of [
      ["post.read", undefined],
      ["post.publish", own],
      ["post.publish", other],
      ["post.delete", undefined],
      ["billing.refund", undefined],
    ] as const) {
      const server = await perms.can(
        { id: "u1", role: "member" },
        path as "post.read",
        data as never,
      );
      expect(canWith(client, path, data), `${path} ${data?.id ?? ""}`).toBe(server);
    }
  });

  test("a null snapshot and a guest snapshot are the guest role", () => {
    expect(abilityFromSnapshot(catalog, null).role).toBe("guest");
    expect(guestSnapshot(catalog)).toEqual({
      subject: { id: null, role: "guest" },
      permissions: [],
    });
    expect(canWith(abilityFromSnapshot(catalog, guestSnapshot(catalog)), "post.read")).toBe(true);
  });

  test("subject facts and ctx reach the rules", () => {
    const withFacts = definePermissions<{ doc: ["edit"] }, { locked: boolean }>()({
      roles: ["guest", "member"],
      guestRole: "guest",
      defaultRole: "member",
      // A catalog with no assignable permissions infers `P = never`, which AnyPermissionsCatalog rejects.
      assignable: ["doc:own"],
      rules: {
        guest: () => ({ doc: { edit: false } }),
        member: ({ user, ctx }) => ({
          doc: { edit: !ctx.locked && user?.attributes?.["team"] === "docs" },
        }),
      },
    });
    const snap = { subject: { id: "u1", role: "member" }, permissions: [] as string[] };
    const team = { attributes: { team: "docs" } };
    expect(
      canWith(
        abilityFromSnapshot(withFacts, snap, { subject: team, ctx: { locked: false } }),
        "doc.edit",
      ),
    ).toBe(true);
    expect(
      canWith(
        abilityFromSnapshot(withFacts, snap, { subject: team, ctx: { locked: true } }),
        "doc.edit",
      ),
    ).toBe(false);
  });
});

describe("canWith", () => {
  test("denies with no ability, an unknown path and a throwing rule", () => {
    expect(canWith(null, "post.read")).toBe(false);
    const ability = abilityFromSnapshot(catalog, member());
    expect(canWith(ability, "post.nope")).toBe(false);
    expect(canWith(ability, "nope")).toBe(false);
    // fieldEquals reads `authorId` of undefined data: the rule throws → denied.
    expect(canWith(ability, "post.publish")).toBe(false);
  });

  test("an async rule denies and reports the programming error", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const asyncCatalog = definePermissions<{ doc: ["edit", "view"] }>()({
      roles: ["guest", "member"],
      guestRole: "guest",
      defaultRole: "member",
      // A catalog with no assignable permissions infers `P = never`, which AnyPermissionsCatalog rejects.
      assignable: ["doc:own"],
      rules: {
        guest: () => ({ doc: { edit: false, view: false } }),
        member: () => ({
          // oxlint-disable-next-line typescript/no-explicit-any -- a deliberately wrong rule.
          doc: { edit: (async () => true) as any, view: asyncRule(async () => true) },
        }),
      },
    });
    const ability = abilityFromSnapshot(asyncCatalog, {
      subject: { id: "u1", role: "member" },
      permissions: [] as string[],
    });
    expect(canWith(ability, "doc.edit")).toBe(false);
    expect(errors).toHaveBeenCalledOnce();
    // asyncRule() only runs on the server (checkAsync); the client denies it.
    expect(canWith(ability, "doc.view")).toBe(false);
  });
});

describe("PermissionsProvider", () => {
  test("a server snapshot renders immediately, without a fetch", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <PermissionsProvider catalog={catalog} snapshot={member(["billing:refund"])} baseUrl="/perms">
        <Probe path="billing.refund" />
        <Probe path="post.publish" data={own} />
        <Probe path="post.publish" data={other} />
        <Probe path="post.delete" />
      </PermissionsProvider>,
    );
    expect(screen.getByTestId("billing.refund:-").textContent).toBe("true");
    expect(screen.getByTestId("post.publish:p1").textContent).toBe("true");
    expect(screen.getByTestId("post.publish:p2").textContent).toBe("false");
    expect(screen.getByTestId("post.delete:-").textContent).toBe("false");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("snapshot={null} is a guest", () => {
    render(
      <PermissionsProvider catalog={catalog} snapshot={null}>
        <Probe path="post.read" />
        <Probe path="billing.refund" />
      </PermissionsProvider>,
    );
    expect(screen.getByTestId("post.read:-").textContent).toBe("true");
    expect(screen.getByTestId("billing.refund:-").textContent).toBe("false");
  });

  test("baseUrl fetches {baseUrl}/api/me and denies while loading", async () => {
    let resolve!: (r: Response) => void;
    const fetchSpy = vi.fn(() => new Promise<Response>((r) => (resolve = r)));
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <PermissionsProvider catalog={catalog} baseUrl="/perms/">
        <Probe path="post.read" />
      </PermissionsProvider>,
    );
    expect(screen.getByTestId("post.read:-").textContent).toBe("false");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/perms/api/me",
      expect.objectContaining({ credentials: "same-origin" }),
    );
    await act(async () => resolve(json(member())));
    expect(screen.getByTestId("post.read:-").textContent).toBe("true");
  });

  test("a failed load keeps the last snapshot and reports the server's message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: "Unauthorized" }, 401)),
    );
    const onError = vi.fn();
    function State() {
      const s = usePermissions();
      return (
        <span data-testid="state">
          {s.loading ? "loading" : String((s.error as Error)?.message)}
        </span>
      );
    }
    render(
      <PermissionsProvider catalog={catalog} baseUrl="" onError={onError}>
        <State />
      </PermissionsProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("Unauthorized"));
    expect(onError).toHaveBeenCalledOnce();
  });

  test("fetchSnapshot, refresh() and setSnapshot()", async () => {
    let grants: ("post:moderate" | "billing:refund")[] = [];
    const fetchSnapshot = vi.fn(async () => member(grants));
    let ctx!: ReturnType<typeof usePermissions>;
    function Grab() {
      ctx = usePermissions();
      return null;
    }
    render(
      <PermissionsProvider catalog={catalog} fetchSnapshot={fetchSnapshot}>
        <Grab />
        <Probe path="billing.refund" />
      </PermissionsProvider>,
    );
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(screen.getByTestId("billing.refund:-").textContent).toBe("false");
    grants = ["billing:refund"];
    await act(() => ctx.refresh());
    expect(screen.getByTestId("billing.refund:-").textContent).toBe("true");
    act(() => ctx.setSnapshot(null));
    expect(screen.getByTestId("billing.refund:-").textContent).toBe("false");
  });

  test("refreshInterval re-fetches", async () => {
    vi.useFakeTimers();
    try {
      const fetchSnapshot = vi.fn(async () => member());
      render(
        <PermissionsProvider catalog={catalog} fetchSnapshot={fetchSnapshot} refreshInterval={1000}>
          <span />
        </PermissionsProvider>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      expect(fetchSnapshot).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a new server snapshot prop replaces the state", () => {
    const { rerender } = render(
      <PermissionsProvider catalog={catalog} snapshot={member()}>
        <Probe path="billing.refund" />
      </PermissionsProvider>,
    );
    expect(screen.getByTestId("billing.refund:-").textContent).toBe("false");
    rerender(
      <PermissionsProvider catalog={catalog} snapshot={member(["billing:refund"])}>
        <Probe path="billing.refund" />
      </PermissionsProvider>,
    );
    expect(screen.getByTestId("billing.refund:-").textContent).toBe("true");
  });

  test("hooks throw outside a provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe path="post.read" />)).toThrow(/PermissionsProvider/);
  });
});

describe("<Can>, useAbility, useExplain", () => {
  test("children when allowed, fallback when denied, a render function with the decision", () => {
    render(
      <PermissionsProvider catalog={catalog} snapshot={member()}>
        <p>
          <Can path="post.read" fallback="no-read">
            yes-read
          </Can>
        </p>
        <p>
          <Can path="post.delete" fallback="no-delete">
            yes-delete
          </Can>
        </p>
        <Can path="post.publish" data={other}>
          {(ok) => <button disabled={!ok}>publish</button>}
        </Can>
      </PermissionsProvider>,
    );
    expect(screen.getByText("yes-read")).toBeTruthy();
    expect(screen.getByText("no-delete")).toBeTruthy();
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  });

  test("the loading slot shows until the snapshot arrives", async () => {
    type Snap = ReturnType<typeof member>;
    let resolve!: (s: Snap) => void;
    render(
      <PermissionsProvider
        catalog={catalog}
        fetchSnapshot={() => new Promise<Snap>((r) => (resolve = r))}
      >
        <Can path="post.read" loading="wait" fallback="no">
          yes
        </Can>
      </PermissionsProvider>,
    );
    expect(screen.getByText("wait")).toBeTruthy();
    await act(async () => resolve(member()));
    expect(screen.getByText("yes")).toBeTruthy();
  });

  test("useAbility and useExplain expose the rebuilt ability", () => {
    let ability!: ReturnType<typeof useAbility>;
    let explain!: ReturnType<typeof useExplain>;
    function Grab() {
      ability = useAbility();
      explain = useExplain("post.publish", other);
      return null;
    }
    render(
      <PermissionsProvider catalog={catalog} snapshot={member(["post:moderate"])}>
        <Grab />
      </PermissionsProvider>,
    );
    expect(ability?.role).toBe("member");
    expect([...(ability?.permissions ?? [])]).toEqual(["post:moderate"]);
    expect(explain).toMatchObject({
      type: "allowed",
      decidedBy: "predicate",
      role: "member",
      permissions: ["post:moderate"],
    });
  });

  test("createPermissionsReact binds the same runtime", () => {
    const typed = createPermissionsReact<typeof catalog>();
    expect(typed.useCan).toBe(useCan);
    expect(typed.Can).toBe(Can);
    expect(typed.PermissionsProvider).toBe(PermissionsProvider);
  });
});
