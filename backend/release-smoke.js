import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const db = await MongoMemoryReplSet.create({
  replSet: { count: 1, args: ["--nounixsocket"] },
  binary: { version: "7.0.24" },
});
const origin = "https://release.example.org";
const base = "http://127.0.0.1:4315";
const child = spawn(process.execPath, ["release.js"], {
  stdio: "inherit",
  env: {
    PATH: resolve("../ai-service/.venv/bin") + ":" + process.env.PATH,
    NODE_ENV: "production",
    RENDER_EXTERNAL_URL: origin,
    PORT: "4315",
    JWT_SECRET: crypto.randomUUID(),
    VISION_TOKEN: crypto.randomUUID(),
    MONGODB_URI: db.getUri(),
    PROXY_HOPS: "1",
  },
});
const closed = once(child, "close");
try {
  for (let i = 0; i < 120; i++) {
    assert.equal(child.exitCode, null);
    if ((await fetch(base + "/health/ready").catch(() => null))?.ok) break;
    await sleep(250);
  }
  assert.equal((await fetch(base + "/health/ready")).status, 200);
  for (const path of [
    "/",
    "/try-on",
    "/admin",
    "/profile",
    "/find",
    "/convert",
    "/register",
    "/login",
    "/recommendations",
  ]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    const js = (await response.text()).match(/src="(\/assets\/[^"]+\.js)"/)[1];
    assert.equal((await fetch(base + js)).status, 200);
  }
  for (const path of ["/api/missing", "/.env", "/server.js", "/v1/analyze"])
    assert.equal((await fetch(base + path)).status, 404);
  const register = (site) =>
    fetch(base + "/api/auth/register", {
      method: "POST",
      headers: {
        Origin: site,
        "Content-Type": "application/json",
        "X-Forwarded-For": "192.0.2.1",
      },
      body: JSON.stringify({
        name: "Release Test",
        email: "release@example.org",
        password: crypto.randomUUID(),
        maxBudgetPaise: 50000,
      }),
    });
  assert.equal((await register("https://wrong.example.org")).status, 403);
  const response = await register(origin);
  assert.equal(response.status, 201);
  const cookies = response.headers.getSetCookie();
  assert.ok(
    cookies.length >= 2 &&
      cookies.every((s) => s.includes("HttpOnly") && s.includes("Secure")),
  );
  console.log(
    "Production entry point, readiness, routes, origin and cookies passed.",
  );
} finally {
  child.kill();
  const [code] = await closed;
  await db.stop();
  assert.equal(code, 0);
}
