import { createServer, preview } from "vite";
import { chromium, expect } from "@playwright/test";
export async function smoke(origin, promote, photo) {
  process.env.VITE_API_BASE = "/api";
  process.env.VITE_MATCHING_ENABLED = String(!!photo);
  process.env.VITE_ANALYSIS_ENABLED = String(!!photo);
  const built = process.argv.includes("--built");
  const options = { host: "127.0.0.1", port: 4314, strictPort: true };
  const vite = built
    ? await preview({ root: import.meta.dirname, preview: options })
    : await createServer({ root: import.meta.dirname, server: options });
  let browser;
  try {
    if (!built) await vite.listen();
    browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN || undefined,
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    const monitor = (p) => {
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      p.on("response", (res) => {
        if (res.status() >= 400)
          errors.push(res.status() + " " + new URL(res.url()).pathname);
      });
    };
    monitor(page);
    const fits = async (p) => {
      const overflow = await p.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    };
    const password = crypto.randomUUID();
    await page.goto(origin + "/register");
    const fill = (name, value) =>
      page.locator("[name=" + name + "]").fill(value);
    await fill("name", "Smoke Test");
    await fill("email", "smoke@example.org");
    await fill("password", password);
    await page.getByText("₹500", { exact: true }).click();
    await page.getByText("Register", { exact: true }).click();
    await page.waitForURL("**/profile");
    await expect(page.getByLabel("Custom budget")).toHaveCount(0);
    await page.getByText("Save profile").click();
    await expect(page.getByText("Profile updated.")).toBeVisible();
    await promote();
    await page.reload();
    await expect(page.locator("[name=name]")).toHaveValue("Smoke Test");
    await page.locator('nav a[href="/admin"]').click();
    await expect(
      page.getByRole("heading", { name: "Catalogue admin" }),
    ).toBeVisible();
    for (const [name, value] of Object.entries({
      name: "Smoke Brand",
      country: "IN",
      description: "Test only",
      logo: "https://example.org/logo",
      website: "https://example.org",
    }))
      await fill(name, value);
    await page.getByText("Save record").click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await page.goto(origin + "/convert");
    await expect(page.locator("select").first()).toContainText("Smoke Brand");
    if (photo) {
      const selects = page.locator("form select");
      await selects.nth(0).selectOption({ label: "Fixture" });
      await selects.nth(1).selectOption({ label: "Test only" });
      await selects.nth(2).selectOption({ label: "Sample 0 0" });
      await page.getByText("₹500", { exact: true }).click();
      await page.getByText("Find equivalent shades").click();
      await expect(
        page.getByText("Reviewed mapping", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Mapping conflicts", { exact: false }),
      ).toBeVisible();
      await expect(page.locator("article")).toHaveCount(5);
      await expect(
        page.getByText("Best Shade Match", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Best Budget-Friendly Match", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText(/Save ₹100/)).toBeVisible();
      await expect(page.getByText("Price check expired")).toBeVisible();
      await expect(page.getByText("₹100 over budget")).toBeVisible();
      await expect(page.getByText("Buy now on Amazon India")).toHaveCount(3);
      await expect(
        page.getByText("Buy now on Amazon India").first(),
      ).toHaveAttribute("href", /^\/api\/offers\/[a-f0-9]{24}\/buy\?v=0$/);
      await page.getByLabel("Sort by").selectOption("compatibilityScore");
      await expect(page.locator("article").first()).toContainText("Test B1");
      await page.getByLabel("Maximum price").fill("400");
      await expect(page.locator("article")).toHaveCount(1);
      await page.getByLabel("Maximum price").fill("");
      await page.getByLabel("Undertone").selectOption("cool");
      await expect(page.locator("article")).toHaveCount(1);
      await page.getByLabel("Include other shades").check();
      await page.getByText("Find equivalent shades").click();
      await expect(page.locator("article")).toHaveCount(7);
      await page.goto(origin + "/admin");
      await page.getByLabel("Manage").selectOption("mappings");
      await expect(page.locator("select[name=sourceShadeId]")).toContainText(
        "Development B · Test swatches",
      );
      await expect(page.locator("select[name=targetShadeId]")).toContainText(
        "Fixture · Test only",
      );
      await page.getByLabel("Manage").selectOption("offers");
      await expect(page.locator("select[name=shadeId]")).toContainText(
        "Development B",
      );
      await expect(
        page.locator("input[name=variantConfirmed]"),
      ).not.toBeChecked();
      // Exercise the normal buyer flow with a separate session from the administrator.
      const admin = page;
      await admin.goto(origin + "/admin");
      await expect(admin.getByLabel("Manage")).toBeVisible();
      const buyer = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      monitor(buyer);
      await buyer.goto(origin + "/convert");
      const picker = buyer.locator("form select");
      for (const [i, label] of ["Fixture", "Test only", "Sample 0 0"].entries())
        await picker.nth(i).selectOption({ label });
      await buyer.getByLabel("Custom budget").fill("399");
      await buyer.getByText("Find equivalent shades").press("Enter");
      await expect(buyer.getByText(/No verified in-stock offer/)).toBeVisible();
      await fits(buyer);
      await buyer.goto(origin + "/register");
      await buyer.locator("[name=name]").fill("Buyer");
      await buyer.locator("[name=email]").fill("buyer@example.org");
      await buyer.locator("[name=password]").fill(password);
      await buyer.getByText("₹500", { exact: true }).press("Enter");
      await buyer.getByText("Register", { exact: true }).press("Enter");
      await buyer.waitForURL("**/profile");
      await buyer.getByLabel(/Keep future/).check();
      await buyer.getByText("Save profile").click();
      await expect(buyer.getByText("Profile updated.")).toBeVisible();
      await buyer.getByText("Log out", { exact: true }).click();
      await buyer.waitForURL(origin + "/");
      await buyer.goto(origin + "/login");
      await buyer.locator("[name=email]").fill("buyer@example.org");
      await buyer.locator("[name=password]").fill(password);
      await buyer.getByRole("button", { name: "Log in" }).press("Enter");
      await buyer.waitForURL("**/profile");
      await expect(buyer.getByLabel("Custom budget")).toHaveCount(0);
      await expect(buyer.getByLabel(/Keep future/)).toBeChecked();
      await buyer.goto(origin + "/find");
      await expect(buyer.getByLabel("Custom budget")).toHaveValue("500");
      await buyer.locator("input[type=file]").setInputFiles({
        name: "fixture.png",
        mimeType: "image/png",
        buffer: photo,
      });
      await expect(buyer.locator(".preview")).toBeVisible();
      await buyer.locator("input[type=checkbox]").check();
      await buyer.getByText("Analyse my photo").click();
      await expect(buyer.getByText("Skin colour estimate")).toBeVisible();
      await expect(buyer.getByText("Closest within budget")).toBeVisible();
      await fits(buyer);
      await buyer.getByText("Try this shade").first().click();
      await expect(buyer.locator(".preview")).toBeVisible();
      await buyer.getByRole("checkbox").check();
      await buyer.getByText("Apply shade").click();
      await expect(
        buyer.getByRole("heading", { name: "Visual simulation" }),
      ).toBeVisible();
      await buyer.getByLabel("Comparison position").fill("30");
      await buyer.getByText("Side by side").click();
      await buyer.getByText("Save shade", { exact: true }).click();
      await expect(buyer.getByText("Saved to profile.")).toBeVisible();
      await fits(buyer);
      await buyer.getByText("Pin shade to compare").click();
      await buyer.getByLabel("Simulated coverage").selectOption("full");
      await buyer
        .locator("form select")
        .nth(2)
        .selectOption({ label: "Sample 1 1" });
      await buyer.getByText("Apply shade").click();
      await expect(buyer.getByAltText("Pinned shade")).toBeVisible();
      await expect(buyer.getByAltText("Current shade")).toBeVisible();
      const buy = buyer.getByRole("link", { name: "Buy now on Amazon India" });
      await expect(buy).toBeVisible();
      const path = await buy.getAttribute("href");
      expect(path).toMatch(/^\/api\/offers\/[a-f0-9]{24}\/buy\?v=0$/);
      const redirect = await buyer.request.get(origin + path, {
        maxRedirects: 0,
      });
      expect(redirect.status()).toBe(302);
      expect(redirect.headers().location).toBe(
        "https://www.amazon.in/dp/T000000001",
      );
      await buyer.getByText("Rate this shade match").click();
      await buyer.getByLabel("Match rating").selectOption("4");
      await buyer.getByLabel("Shade feedback").fill("Development feedback");
      await buyer.getByText("Submit feedback").click();
      await expect(
        buyer.getByText("Feedback sent for this shade."),
      ).toBeVisible();
      await admin.getByLabel("Manage").selectOption("feedback");
      await admin.getByText("Mark reviewed").click();
      await expect(
        admin.getByText(/Development feedback · reviewed/),
      ).toBeVisible();
      await fits(buyer);
      buyer.once("dialog", (dialog) => dialog.accept());
      const [download] = await Promise.all([
        buyer.waitForEvent("download"),
        buyer.getByText("Download my preview").click(),
      ]);
      expect(download.suggestedFilename()).toBe("ShadeSync-simulation.png");
      await download.delete();
      buyer.once("dialog", (dialog) => dialog.accept());
      await buyer.getByText("Save to profile", { exact: true }).click();
      await expect(buyer.getByText("Preview saved.")).toBeVisible();
      await buyer.getByText("Reset", { exact: true }).click();
      await expect(buyer.getByAltText("Applied")).toHaveCount(0);
      await buyer.goto(origin + "/profile");
      await buyer.locator("summary").filter({ hasText: "Sample 1" }).click();
      await buyer.getByText("View preview").click();
      await expect(buyer.getByAltText("Saved try-on")).toBeVisible();
      buyer.once("dialog", (dialog) => dialog.accept());
      await buyer.getByText("Delete preview").click();
      await expect(buyer.getByAltText("Saved try-on")).toHaveCount(0);
      await buyer.goto(origin + "/recommendations");
      await buyer.locator("summary").first().click();
      await buyer.getByText("Refresh with my profile budget").click();
      await expect(
        buyer.getByText("Best Shade Match", { exact: true }),
      ).toBeVisible();
      await fits(buyer);
      await buyer.goto(origin + "/profile");
      await buyer
        .getByRole("heading", { name: "Previous analyses" })
        .locator("xpath=following-sibling::details[1]/summary")
        .click();
      buyer.once("dialog", (d) => d.accept());
      await buyer.getByText("Delete analysis").click();
      await expect(buyer.getByText("Delete analysis")).toHaveCount(0);
      const history = await buyer.request.get(
        origin + "/api/recommendations/history",
      );
      expect((await history.json()).data).toEqual([]);
      buyer.once("dialog", (d) => d.accept());
      await buyer.getByText("Delete account").click();
      await buyer.waitForURL(origin + "/");
      expect(
        (await (await buyer.request.get(origin + "/api/auth/session")).json())
          .data,
      ).toBeNull();
      await buyer.close();
    }
    await page.goto(origin + "/profile");
    await page.getByText("Log out", { exact: true }).click();
    await page.waitForURL(origin + "/");
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
    await vite.close();
  }
}
