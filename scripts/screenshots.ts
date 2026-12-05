/**
 * Docs screenshots of the real UI against the seeded demo, light and dark:
 * docs/assets/screenshots/ui-{subjects,subject,catalog,check,history,embed}-{light,dark}.png.
 *
 *   bun run build && bun run screenshots
 *
 * Boots the e2e server (panel + demo seed) on a spare port, drives Chromium
 * with Playwright, then stops the server. `BASE_URL=…` targets an
 * already-running one instead (e.g. `bun run demo`).
 *
 * @module
 */

import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright";

const PORT = process.env.PORT ?? "3498";
const BASE = process.env.BASE_URL?.replace(/\/$/, "") ?? `http://localhost:${PORT}`;
const OUT = new URL("../docs/assets/screenshots/", import.meta.url);

const server = process.env.BASE_URL
  ? null
  : Bun.spawn(["bun", new URL("../e2e/server.ts", import.meta.url).pathname], {
      env: { ...process.env, PORT },
      stdout: "ignore",
      stderr: "inherit",
    });

async function waitForServer(timeoutMs = 30_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if ((await fetch(`${BASE}/healthcheck`)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(200);
  }
  throw new Error(`e2e server did not start on ${BASE}`);
}

interface Shot {
  name: string;
  /** Path, or a function of the theme (the embed host takes the theme in its URL). */
  path: (theme: "light" | "dark") => string;
  /** Wait for this text before capturing. */
  ready: string;
  /** Drive the page after it is ready (fill the playground…). */
  act?: (page: Page) => Promise<void>;
  fullPage?: boolean;
}

const SHOTS: Shot[] = [
  { name: "subjects", path: () => "/", ready: "usr_jo" },
  {
    name: "subject",
    path: () => "/subjects/usr_gus",
    ready: "Support escalation #4521",
    fullPage: true,
  },
  { name: "catalog", path: () => "/catalog", ready: "Rule paths", fullPage: true },
  {
    name: "check",
    path: () => "/check?subject=usr_dana&path=post.publish",
    ready: "Check playground",
    async act(page) {
      await page.getByLabel("Data (JSON)").fill('{ "id": "p_42", "authorId": "usr_bruno" }');
      await page.getByRole("button", { name: "Run check" }).click();
      await page.getByTestId("check-result").waitFor();
    },
  },
  { name: "history", path: () => "/history", ready: "Back to normal duties" },
  {
    name: "embed",
    path: (theme) => `/e2e/embed?view=gates&as=usr_dana${theme === "dark" ? "&host=class" : ""}`,
    ready: "usr_dana (member)",
  },
];

async function capture(page: Page, shot: Shot, theme: "light" | "dark"): Promise<void> {
  await page.goto(BASE + shot.path(theme));
  await page.getByText(shot.ready).first().waitFor();
  await shot.act?.(page);
  // Let fonts and transitions settle.
  await page.waitForTimeout(600);
  const file = new URL(`ui-${shot.name}-${theme}.png`, OUT);
  await page.screenshot({ path: file.pathname, fullPage: shot.fullPage ?? false });
  console.log(`  ${file.pathname.split("/docs/")[1]}`);
}

try {
  await mkdir(OUT, { recursive: true });
  await waitForServer();
  const browser = await chromium.launch();
  for (const theme of ["light", "dark"] as const) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 820 },
      deviceScaleFactor: 2,
      colorScheme: theme,
    });
    const page = await context.newPage();
    for (const shot of SHOTS) await capture(page, shot, theme);
    await context.close();
  }
  await browser.close();
} finally {
  server?.kill();
}
