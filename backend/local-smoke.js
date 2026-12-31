import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import {
  chromium,
  expect,
} from "../frontend/node_modules/@playwright/test/index.mjs";

const db = await MongoMemoryReplSet.create({
  replSet: { name: "rs0", count: 1, args: ["--nounixsocket"] },
  binary: { version: "7.0.24" },
});
const base = "http://127.0.0.1:5173";
const child = spawn(process.execPath, ["release.js", "--local"], {
  stdio: "inherit",
  env: {
    PATH: resolve("../ai-service/.venv/bin") + ":" + process.env.PATH,
    NODE_ENV: "development",
    PORT: "5173",
    MONGODB_URI: db.getUri("shadesync_local"),
  },
});
const closed = once(child, "close");
let browser;
try {
  for (let i = 0; i < 120; i++) {
    assert.equal(child.exitCode, null);
    if ((await fetch(base + "/health/ready").catch(() => null))?.ok) break;
    await sleep(250);
  }
  assert.equal((await fetch(base + "/health/ready")).status, 200);
  const photo = execFileSync(
    ".venv/bin/python",
    [
      "-c",
      'from offline import isolate; isolate(); from test_vision import photo; from PIL import Image; import sys; Image.fromarray(photo).save(sys.stdout.buffer,format="PNG")',
    ],
    { cwd: "../ai-service" },
  );
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
  });
  const page = await browser.newPage({
    colorScheme: "dark",
    viewport: { width: 390, height: 840 },
  });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  await page.goto(base + "/profile");
  await expect(page.getByText("Save budget")).toHaveCount(0);
  await page.getByRole("main").getByText("Create account").click();
  const pass = crypto.randomUUID();
  const fill = async (name, value) => {
    const input = page.locator("input[name=" + name + "]");
    await input.fill(value);
    await expect(input).toHaveValue(value);
    await expect(input).toHaveCSS("color", "rgb(48, 37, 34)");
  };
  const credentials = async () => {
    await fill("email", "local@example.org");
    await fill("password", pass);
  };
  await fill("name", "Local tester");
  await credentials();
  await page.getByText("₹500", { exact: true }).click();
  await page.getByRole("button", { name: "Register" }).click();
  await page.waitForURL("**/profile");
  await expect(page.getByLabel("Custom budget")).toHaveCount(0);
  await page.getByText("Log out").click();
  await page.waitForURL(base + "/");
  await page.goto(base + "/login");
  await credentials();
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL("**/profile");
  await page.goto(base + "/convert");
  const picker = page.locator("form select");
  await picker.nth(0).selectOption({ label: "Maybelline" });
  await picker
    .nth(1)
    .selectOption({ label: "Maybelline FIT ME! Matte + Poreless Foundation" });
  await expect(picker.nth(2).locator("option")).toHaveCount(12);
  await picker.nth(2).selectOption({ index: 1 });
  await page.getByText("Find equivalent shades").click();
  await expect(page.locator("article").first()).toBeVisible();
  await expect(page.getByText("Buy now on Amazon India")).toHaveCount(0);
  await page.goto(base + "/find");
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "test.png", mimeType: "image/png", buffer: photo });
  await expect(page.locator(".preview")).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByText("Analyse my photo").click();
  await expect(page.getByText("Skin colour estimate")).toBeVisible({
    timeout: 15000,
  });
  await expect(page.locator("article")).toHaveCount(148);
  await page.getByText("Try this shade").first().click();
  await page.waitForURL("**/try-on");
  await expect(page.locator(".preview")).toBeVisible();
  await expect(page.locator("form select").nth(2)).toBeEnabled();
  await page.getByRole("checkbox").check();
  await page.getByText("Apply shade").click();
  await expect(page.getByAltText("Applied")).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Digital reference/)).toBeVisible();
  assert.deepEqual(errors, []);
  console.log(
    "Local registration, login, swatches, analysis and try-on passed.",
  );
} finally {
  await browser?.close();
  child.kill();
  await closed;
  await db.stop();
}
