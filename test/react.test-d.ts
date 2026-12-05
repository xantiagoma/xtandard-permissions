import { describe, expectTypeOf, it } from "vitest";
import {
  createPermissionsReact,
  type PermissionsProviderProps,
  type PermissionsSnapshot,
} from "../src/react/index.tsx";
import { catalog, type Post } from "./fixtures.ts";

const typed = createPermissionsReact<typeof catalog>();

describe("createPermissionsReact", () => {
  it("useCan takes the catalog's paths and types the data per path", () => {
    expectTypeOf(typed.useCan("post.read")).toEqualTypeOf<boolean>();
    expectTypeOf(typed.useCan<"post.publish">)
      .parameter(1)
      .toEqualTypeOf<Post | undefined>();
    // @ts-expect-error — not a path of this catalog
    typed.useCan("post.nope");
    // @ts-expect-error — wrong data for the path
    typed.useCan("post.publish", { nope: true });
  });

  it("<Can> is typed like useCan", () => {
    expectTypeOf(typed.Can).parameter(0).toHaveProperty("path");
    // @ts-expect-error — not a path of this catalog
    typed.Can({ path: "billing.nope" });
  });

  it("the ability and snapshot carry the catalog's roles and permissions", () => {
    type A = NonNullable<ReturnType<typeof typed.useAbility>>;
    expectTypeOf<A["role"]>().toEqualTypeOf<"guest" | "member" | "editor" | "admin">();
    expectTypeOf<
      ReturnType<typeof typed.usePermissions>["snapshot"]
    >().toEqualTypeOf<PermissionsSnapshot<
      "guest" | "member" | "editor" | "admin",
      "post:moderate" | "billing:refund"
    > | null>();
  });

  it("the provider's snapshot is typed by the catalog", () => {
    type Snap = NonNullable<PermissionsProviderProps<typeof catalog>["snapshot"]>;
    expectTypeOf<Snap["permissions"]>().toEqualTypeOf<("post:moderate" | "billing:refund")[]>();
  });
});
