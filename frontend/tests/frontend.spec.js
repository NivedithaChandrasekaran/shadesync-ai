import { test, expect } from "@playwright/test";
const errors = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
});
test.afterEach(() => expect(errors).toEqual([]));
for (const width of [360, 768, 1440]) {
  test("Responsive routes " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/");
    await page.locator("summary").first().click();
    await expect(page.locator("details[open]")).toHaveCount(1);
    for (const path of [
      "/find",
      "/convert",
      "/try-on",
      "/recommendations",
      "/profile",
      "/",
    ]) {
      if (width < 1121) await page.locator(".menu").click();
      await page.locator('nav a[href="' + path + '"]').click();
      await expect(page.locator("h1")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
    }
    await page.locator(".login").click();
    await page.getByText("Create account").click();
    await expect(page.getByText(/This is a design preview/)).toBeVisible();
    await page.goto("/admin");
    await expect(page.getByText("Administrator access required")).toBeVisible();
  });
}
test("Guest budget, private photo preview and rejection", async ({ page }) => {
  await page.goto("/profile");
  await expect(page.getByText("Save budget")).toHaveCount(0);
  await page.goto("/find");
  await page.getByText("₹1,000").click();
  await page.reload();
  await page.locator('nav a[href="/find"]').click();
  await expect(page.locator("input[type=number]")).toHaveValue("1000");
  const input = page.locator("input[type=file]");
  await input.setInputFiles({
    name: "invalid.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("broken"),
  });
  await expect(page.getByRole("alert")).toContainText("Cannot read");
  await input.setInputFiles("public/portrait.webp");
  await expect(page.locator(".preview")).toBeVisible();
  await expect(page.locator(".preview")).toBeVisible();
  await page.locator("input[type=checkbox]").check();
  await expect(page.getByText("Analyse my photo")).toBeDisabled();
  await page.locator('nav a[href="/try-on"]').click();
  await page.getByText("Remove photo").click();
  await expect(input).toHaveCount(1);
});
test("Isolated route fixtures for account, admin, conversion and comparison", async ({
  page,
}) => {
  const calls = [];
  await page.route("**/api/**", (route) => {
    const request = route.request(),
      key = new URL(request.url()).pathname.slice(4);
    calls.push(request.method() + key);
    if (key === "/tryon/render")
      return route.fulfill({
        path: "public/portrait.webp",
        contentType: "image/webp",
      });
    const values = {
      "/auth/session": null,
      "/auth/register": {
        id: "test",
        name: "Test",
        role: "admin",
        email: "test@example.org",
        maxBudgetPaise: 50000,
      },
      "/users/saved/foundations": [],
      "/users/saved/shades": [],
      "/analysis/history": [],
      "/tryon/history": [],
      "/admin/brands": [],
      "/shades/convert": {
        withinBudget: [
          {
            brand: "TEST ONLY",
            shadeId: "s",
            foundationId: "f",
            brandId: "b",
            pricePaise: 10000,
          },
        ],
      },
      "/brands": [{ id: "b", name: "Test brand" }],
      "/foundations": [{ id: "f", name: "Test product" }],
      "/foundations/f/shades": [
        { id: "s", name: "Test shade", protocol: "D65-2" },
      ],
    };
    return route.fulfill({ json: { data: values[key] ?? null } });
  });
  await page.goto("http://127.0.0.1:4311/register");
  await page.locator("[name=name]").fill("Test");
  await page.locator("[name=email]").fill("test@example.org");
  await page.locator("[name=password]").fill("test-only-fixture");
  await page.getByText("₹500", { exact: true }).click();
  await page.getByText("Register", { exact: true }).click();
  await page.locator('nav a[href="/admin"]').click();
  await expect(page.locator("input[name=name]")).toBeVisible();
  await page.locator('nav a[href="/convert"]').click();
  for (const [i, value] of ["b", "f", "s"].entries())
    await page.locator("select").nth(i).selectOption(value);
  await page.getByText("Find equivalent shades").click();
  await page.getByText("Try this shade").click();
  await page.locator("input[type=file]").setInputFiles("public/portrait.webp");
  await expect(page.locator(".preview")).toBeVisible();
  await page.locator("input[type=checkbox]").check();
  await page.getByText("Apply shade").click();
  await page.getByText("Side by side").click();
  await expect(page.locator("img")).toHaveCount(3);
  await page.getByText("Reset").click();
  await expect(page.locator("img")).toHaveCount(1);
  expect(calls).toContain("POST/tryon/render");
});
