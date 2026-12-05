import { expect, test, type Page } from "@playwright/test";

// The admin SPA against the seeded demo (e2e/server.ts). Serial: the mutation
// journey builds on its own state (one in-memory engine per server).
test.describe.configure({ mode: "serial" });

const nav = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name });

const dialog = (page: Page) => page.getByRole("dialog");

test("subjects: list, effective roles, grant counts, search", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Subjects" })).toBeVisible();
  await expect(page.getByText("Acme Permissions").first()).toBeVisible();
  const table = page.getByRole("table", { name: "Subjects" });
  const ada = table.getByRole("row").filter({ hasText: "usr_ada" });
  await expect(ada).toContainText("Administrator");
  // No stored role → the catalog's default role, marked as such.
  const dana = table.getByRole("row").filter({ hasText: "usr_dana" });
  await expect(dana).toContainText("Member");
  await expect(dana).toContainText("default");
  await expect(dana.getByRole("cell").nth(2)).toHaveText("2");

  await page.getByRole("textbox", { name: "Search subjects" }).fill("editor");
  await expect(table.getByRole("row").filter({ hasText: "usr_bruno" })).toBeVisible();
  await expect(table.getByRole("row").filter({ hasText: "usr_dana" })).toHaveCount(0);
});

test("catalog: ordered roles, assignable permissions, manager roles, paths", async ({ page }) => {
  await page.goto("/");
  await nav(page, "Catalog").click();
  await expect(page).toHaveURL(/\/catalog$/);
  const roles = page.getByRole("region", { name: "Roles" });
  await expect(roles.getByRole("row").nth(1)).toContainText("Guest");
  await expect(roles.getByRole("row").nth(4)).toContainText("Administrator");
  await expect(roles.getByRole("row").nth(4)).toContainText("Manager");
  await expect(roles.getByRole("row").nth(2)).toContainText("Default");
  const perms = page.getByRole("region", { name: "Assignable permissions" });
  await expect(perms).toContainText("Moderate posts");
  await expect(perms).toContainText("billing:refund");
  await expect(page.getByRole("region", { name: "Rule paths" })).toContainText("post.publish");
});

test("grant with reason and expiry, then revoke with reason", async ({ page }) => {
  await page.goto("/subjects/usr_ivan");
  await expect(page.getByRole("heading", { name: "usr_ivan" })).toBeVisible();
  const grants = page.getByRole("region", { name: "Grants" });
  await expect(grants.getByRole("row")).toHaveCount(2); // header + reports:export

  await grants.getByRole("button", { name: "Grant permission" }).click();
  await dialog(page).getByRole("combobox", { name: "Permission" }).click();
  await page.getByRole("option", { name: /Beta features/ }).click();
  await dialog(page).getByLabel("Reason").fill("Pilot customer call");
  const nextWeek = new Date(Date.now() + 7 * 86_400_000);
  const local = new Date(nextWeek.getTime() - nextWeek.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
  await dialog(page).getByLabel("Expires").fill(local);
  await dialog(page).getByRole("button", { name: "Grant" }).click();
  await expect(page.getByText("Granted Beta features to usr_ivan")).toBeVisible();

  const row = grants.locator('tr[data-permission="beta:access"]');
  await expect(row).toContainText("usr_ada"); // grantedBy = the panel principal
  await expect(row).toContainText("Pilot customer call");
  await expect(row).not.toContainText("never");

  await row.getByRole("button", { name: "Revoke" }).click();
  await dialog(page).getByLabel("Reason").fill("Pilot ended");
  await dialog(page).getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText("Revoked Beta features from usr_ivan")).toBeVisible();
  await expect(grants.locator('tr[data-permission="beta:access"]')).toHaveCount(0);

  const recent = page.getByRole("region", { name: "Recent history" });
  await expect(recent.getByRole("row").nth(1)).toContainText("revoke");
  await expect(recent.getByRole("row").nth(1)).toContainText("Pilot ended");
  await expect(recent.getByRole("row").nth(2)).toContainText("Pilot customer call");
});

test("set and clear a stored role", async ({ page }) => {
  await page.goto("/subjects/usr_emil");
  const role = page.getByTestId("subject-role");
  await expect(role).toContainText("Member");
  await expect(role).toContainText("No stored role");

  await page.getByRole("button", { name: "Change role" }).click();
  await dialog(page).getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: /Editor/ }).click();
  await dialog(page).getByLabel("Reason").fill("Runs the support blog");
  await dialog(page).getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText("usr_emil is now Editor")).toBeVisible();
  await expect(role).toContainText("Editor");
  await expect(role).toContainText("Stored assignment");

  await page.getByRole("button", { name: "Change role" }).click();
  await dialog(page).getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: /No stored role/ }).click();
  await dialog(page).getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText("Cleared the stored role of usr_emil")).toBeVisible();
  await expect(role).toContainText("No stored role");
});

test("add a subject by id and grant it a first permission", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Add subject" }).click();
  await dialog(page).getByLabel("Subject id").fill("usr_new");
  await dialog(page).getByRole("button", { name: "Open subject" }).click();
  await expect(page).toHaveURL(/\/subjects\/usr_new$/);
  await page.getByRole("button", { name: "Grant permission" }).click();
  await dialog(page).getByRole("combobox", { name: "Permission" }).click();
  await page.getByRole("option", { name: /Export reports/ }).click();
  await dialog(page).getByRole("button", { name: "Grant" }).click();
  await expect(page.getByText("Granted Export reports to usr_new")).toBeVisible();
  await nav(page, "Subjects").click();
  await expect(
    page.getByRole("table", { name: "Subjects" }).getByRole("row").filter({ hasText: "usr_new" }),
  ).toBeVisible();
});

test("check playground: subject, role and guest with explanations", async ({ page }) => {
  await page.goto("/subjects/usr_dana");
  await page.getByRole("button", { name: "Check as subject" }).click();
  await expect(page).toHaveURL(/\/check\?subject=usr_dana$/);
  await expect(page.getByLabel("Subject id")).toHaveValue("usr_dana");

  // Dana is a member with post:moderate: may publish someone else's post through the predicate.
  await page.getByRole("combobox", { name: "Path" }).click();
  await page.getByRole("option", { name: "post.publish" }).click();
  await page.getByLabel("Data (JSON)").fill('{ "id": "p1", "authorId": "usr_other" }');
  await page.getByRole("button", { name: "Run check" }).click();
  const result = page.getByTestId("check-result");
  await expect(result).toHaveAttribute("data-allowed", "true");
  await expect(result).toContainText("role-rule");
  await expect(result).toContainText("a predicate");
  await expect(result).toContainText("post:moderate");

  // Invalid JSON blocks the run.
  await page.getByLabel("Data (JSON)").fill("{ nope");
  await expect(page.getByText(/Invalid JSON/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Run check" })).toBeDisabled();
  await page.getByLabel("Data (JSON)").fill("");

  // A bare role: an editor can't refund without the grant.
  await page.getByRole("button", { name: "Role", exact: true }).click();
  await page.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: "Editor" }).click();
  await page.getByRole("combobox", { name: "Path" }).click();
  await page.getByRole("option", { name: "billing.refund" }).click();
  await page.getByRole("button", { name: "Run check" }).click();
  await expect(result).toHaveAttribute("data-allowed", "false");
  await expect(result).toContainText("denied-by-rule");
  await expect(result).toContainText("guest / none");

  // A guest on an unknown path.
  await page.getByRole("button", { name: "Guest", exact: true }).click();
  await page.getByRole("combobox", { name: "Path" }).click();
  await page.getByPlaceholder("Search or create…").fill("post.archive");
  await page.getByRole("option", { name: 'Check "post.archive"' }).click();
  await page.getByRole("button", { name: "Run check" }).click();
  await expect(result).toHaveAttribute("data-allowed", "false");
  await expect(result).toContainText("unknown-path");
});

test("history: every change, filter by subject, open a subject", async ({ page }) => {
  await page.goto("/");
  await nav(page, "History").click();
  const table = page.getByRole("table", { name: "History" });
  await expect(
    table.getByRole("row").filter({ hasText: "Support escalation #4521" }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "Filter by subject" }).fill("usr_gus");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/\/history\?subject=usr_gus$/);
  await expect(table.getByRole("row")).toHaveCount(4); // header + 2 role changes + 1 grant
  await expect(table).toContainText("Back to normal duties");
  await expect(table).not.toContainText("usr_dana");
  await table.getByRole("button", { name: "usr_gus" }).first().click();
  await expect(page.getByRole("heading", { name: "usr_gus" })).toBeVisible();
});

test("readonly panel hides every write", async ({ page }) => {
  await page.goto("/readonly/subjects/usr_dana");
  await expect(page.getByText("Read-only")).toBeVisible();
  await expect(page.getByRole("region", { name: "Grants" })).toContainText("Moderate posts");
  await expect(page.getByRole("button", { name: "Grant permission" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change role" })).toHaveCount(0);
  const res = await page.request.post("/readonly/api/grants", {
    data: { subject: "usr_dana", permission: "reports:export" },
  });
  expect(res.status()).toBe(423);
});

test("a read-only principal sees the panel without write controls", async ({ page }) => {
  await page.goto("/viewer/");
  await expect(page.getByRole("heading", { name: "Subjects" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add subject" })).toHaveCount(0);
  await page.goto("/viewer/subjects/usr_emil");
  await expect(page.getByRole("region", { name: "Grants" })).toContainText("Issue refunds");
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Grant permission" })).toHaveCount(0);
  await expect(nav(page, "Check")).toBeVisible();
});

test("relationships: browse by object and subject, effective subjects and objects", async ({
  page,
}) => {
  await page.goto("/");
  await nav(page, "Relationships").click();
  await expect(page).toHaveURL(/\/relationships$/);
  await expect(page.getByRole("heading", { name: "Relationships" })).toBeVisible();
  const table = page.getByRole("table", { name: "Relationships" });
  await expect(table.getByRole("row").filter({ hasText: "doc:press-kit" })).toContainText("user:*");

  await page.getByRole("textbox", { name: "Object" }).fill("doc:travel-policy");
  await page.getByRole("combobox", { name: "Relation" }).click();
  await page.getByRole("option", { name: "viewer", exact: true }).click();
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(/object=doc%3Atravel-policy/);
  // Nothing stored on doc:travel-policy#viewer, but the folder tree and the teams grant it.
  await expect(page.getByText("No relationships match.")).toBeVisible();
  const effective = page.getByTestId("effective-subjects");
  for (const who of ["user:usr_ada", "user:usr_bruno", "user:usr_chen", "user:usr_jo"]) {
    await expect(effective).toContainText(who);
  }

  // By subject: click a subject, then ask where it is a viewer.
  await page.goto("/relationships?subject=user%3Ausr_jo&relation=viewer");
  await expect(page.getByTestId("effective-objects")).toContainText("doc:travel-policy");
  await expect(page.getByTestId("effective-objects")).toContainText("folder:handbook");
  await expect(page.getByTestId("effective-objects")).toContainText("doc:press-kit");
});

test("relationships: write with schema-aware pickers and a reason, then delete", async ({
  page,
}) => {
  await page.goto("/relationships");
  await page.getByRole("button", { name: "Write relationship" }).click();
  const d = dialog(page);
  await d.getByRole("combobox", { name: "Object type" }).click();
  await page.getByRole("option", { name: "doc", exact: true }).click();
  await d.getByLabel("Object id").fill("roadmap");
  await d.getByRole("combobox", { name: "Relation" }).click();
  await page.getByRole("option", { name: "editor", exact: true }).click();
  await d.getByRole("combobox", { name: "Subject kind" }).click();
  await page.getByRole("option", { name: "team#member", exact: true }).click();
  await d.getByLabel("Subject id").fill("editorial");
  await expect(d).toContainText("doc:roadmap#editor@team:editorial#member");
  await d.getByLabel("Reason").fill("Q3 planning");
  await d.getByRole("button", { name: "Write" }).click();
  await expect(d).toHaveCount(0);

  await page.goto("/relationships?object=doc%3Aroadmap");
  const row = page
    .getByRole("table", { name: "Relationships" })
    .getByRole("row")
    .filter({ hasText: "team:editorial#member" });
  await expect(row).toContainText("Q3 planning");
  await expect(row).toContainText("usr_ada");

  await row.getByRole("button", { name: /Delete doc:roadmap#editor/ }).click();
  await dialog(page).getByLabel("Reason").fill("Plan shipped");
  await dialog(page).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No relationships match.")).toBeVisible();

  await page.goto("/history?subject=team%3Aeditorial%23member");
  const history = page.getByRole("table", { name: "History" });
  await expect(history.getByRole("row").filter({ hasText: "unrelate" })).toContainText(
    "Plan shipped",
  );
  await expect(history.getByRole("row").filter({ hasText: "Q3 planning" })).toContainText(
    "doc:roadmap#editor",
  );
});

test("check playground: ReBAC mode shows the explain path", async ({ page }) => {
  await page.goto("/check");
  await page.getByRole("button", { name: "Relation (ReBAC)" }).click();
  await page.getByLabel("Subject", { exact: true }).fill("user:usr_jo");
  await page.getByLabel("Object", { exact: true }).fill("doc:travel-policy");
  await page.getByRole("combobox", { name: "Relation" }).click();
  await page.getByRole("option", { name: "viewer", exact: true }).click();
  await page.getByRole("button", { name: "Run check" }).click();
  const result = page.getByTestId("relation-result");
  await expect(result).toHaveAttribute("data-allowed", "true");
  const path = page.getByTestId("relation-path");
  await expect(path.getByRole("listitem").first()).toContainText("doc:travel-policy#viewer");
  await expect(path).toContainText("team:interns#member");
  await expect(path.getByRole("listitem").last()).toContainText("user:usr_jo");

  // Jo is blocked: a viewer, but not a reader.
  await page.getByRole("combobox", { name: "Relation" }).click();
  await page.getByRole("option", { name: "reader", exact: true }).click();
  await page.getByRole("button", { name: "Run check" }).click();
  await expect(result).toHaveAttribute("data-allowed", "false");
});

test("a read-only principal browses relationships without write controls", async ({ page }) => {
  await page.goto("/viewer/relationships");
  await expect(page.getByRole("heading", { name: "Relationships" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Relationships" })).toContainText("team:editorial");
  await expect(page.getByRole("button", { name: "Write relationship" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Delete / })).toHaveCount(0);
});

test("external roles: read-only roles with their source, no Change role", async ({ page }) => {
  await page.goto("/external/");
  await expect(page.getByRole("heading", { name: "Subjects" })).toBeVisible();
  const table = page.getByRole("table", { name: "Subjects" });
  const ada = table.getByRole("row").filter({ hasText: "usr_ada" });
  await expect(ada).toContainText("Administrator");
  await expect(ada).toContainText("from auth provider");
  // usr_chen has a stored editor role: ignored, the provider knows no role for them.
  const chen = table.getByRole("row").filter({ hasText: "usr_chen" });
  await expect(chen).toContainText("Member");
  await expect(chen).toContainText("default — provider role unknown");

  await page.goto("/external/subjects/usr_bruno");
  const role = page.getByTestId("subject-role");
  await expect(role).toContainText("Editor");
  await expect(role).toContainText("from auth provider");
  await expect(role).toContainText("Managed by the auth provider");
  await expect(page.getByRole("button", { name: "Change role" })).toHaveCount(0);
  // Grants stay manageable.
  await expect(page.getByRole("button", { name: "Grant permission" })).toBeVisible();

  await page.goto("/external/subjects/usr_chen");
  await expect(page.getByTestId("subject-role")).toContainText("default — provider role unknown");
  await expect(page.getByRole("button", { name: "Change role" })).toHaveCount(0);

  const res = await page.request.put("/external/api/subjects/usr_chen", {
    data: { role: "admin" },
  });
  expect(res.status()).toBe(409);
  expect((await res.json()).code).toBe("ROLES_EXTERNAL");
});

test("stored roles: the source label shows next to the role", async ({ page }) => {
  await page.goto("/subjects/usr_bruno");
  await expect(page.getByTestId("subject-role")).toContainText("stored");
  await page.goto("/subjects/usr_hana");
  await expect(page.getByTestId("subject-role")).toContainText("default — provider role unknown");
  await expect(page.getByRole("button", { name: "Change role" })).toBeVisible();
});
