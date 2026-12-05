import { expect, test, type Locator, type Page } from "@playwright/test";

// The React embed + hooks on a themed host page (e2e/server.ts → /e2e/embed,
// mounting the built dist/react-embed.js + scoped react.css and the built hooks
// entry).

const wrapper = (page: Page): Locator => page.locator(".xtandard-permissions").first();

/** WCAG relative luminance of a computed CSS color (any syntax, incl. oklch). */
async function luminance(locator: Locator, prop: "color" | "background-color"): Promise<number> {
  return locator.evaluate((el, p) => {
    const value = getComputedStyle(el).getPropertyValue(p);
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data).map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  }, prop);
}

const contrast = (a: number, b: number): number =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

async function expectPanelTheme(page: Page, theme: "light" | "dark") {
  const title = page.getByRole("heading", { name: "Subjects" });
  await expect(title).toBeVisible();
  await expect
    .poll(async () => {
      const surface = await luminance(wrapper(page), "background-color");
      const text = await luminance(title, "color");
      return {
        surface: theme === "dark" ? surface < 0.05 : surface > 0.8,
        readable: contrast(text, surface) > 7,
      };
    })
    .toEqual({ surface: true, readable: true });
  await expect(wrapper(page)).toHaveAttribute("data-theme", theme);
}

test("dashboard embed inherits a dark host (class) and a light host", async ({ page }) => {
  await page.goto("/e2e/embed?view=dashboard&theme=inherit&host=class");
  await expectPanelTheme(page, "dark");
  await expect(page.getByRole("group", { name: "Theme" })).toHaveCount(0);
  await page.goto("/e2e/embed?view=dashboard&theme=inherit");
  await expectPanelTheme(page, "light");
});

test("dashboard embed follows a live host theme change (data-theme)", async ({ page }) => {
  await page.goto("/e2e/embed?view=dashboard&theme=inherit&host=attr");
  await expectPanelTheme(page, "dark");
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  await expectPanelTheme(page, "light");
});

test("dashboard embed navigates in memory and its dialogs stay scoped", async ({ page }) => {
  await page.goto("/e2e/embed?view=dashboard&theme=dark");
  await expectPanelTheme(page, "dark");
  const url = page.url();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Catalog" })
    .click();
  await expect(page.getByRole("heading", { name: "Catalog" })).toBeVisible();
  expect(page.url()).toBe(url);
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Subjects" })
    .click();
  await page.getByRole("button", { name: "Add subject" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Portals render inside the scoped wrapper, so the embed's styles and theme apply.
  expect(await dialog.evaluate((el) => !!el.closest(".xtandard-permissions"))).toBe(true);
  // The host page's own elements are not restyled by the embed stylesheet.
  const bar = page.locator(".host-bar");
  expect(await bar.evaluate((el) => getComputedStyle(el).fontWeight)).toBe("600");
});

test("hooks gate a member with post:moderate", async ({ page }) => {
  await page.goto("/e2e/embed?view=gates&as=usr_dana");
  await expect(page.getByTestId("whoami")).toHaveText("usr_dana (member)");
  await expect(
    page.getByTestId("gate-publish").getByRole("button", { name: "Publish" }),
  ).toBeVisible();
  await expect(
    page.getByTestId("gate-refund").getByRole("button", { name: "Refund" }),
  ).toBeDisabled();
  await expect(page.getByTestId("gate-export")).toContainText("Locked");
});

test("hooks gate a member with billing:refund and reports:export", async ({ page }) => {
  await page.goto("/e2e/embed?view=gates&as=usr_emil");
  await expect(page.getByTestId("whoami")).toContainText("usr_emil");
  await expect(page.getByTestId("gate-publish")).toContainText("Needs moderation rights");
  await expect(
    page.getByTestId("gate-refund").getByRole("button", { name: "Refund" }),
  ).toBeEnabled();
  await expect(
    page.getByTestId("gate-export").getByRole("button", { name: "Download CSV" }),
  ).toBeVisible();
});
