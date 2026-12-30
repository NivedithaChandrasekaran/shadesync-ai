import { readFileSync } from "node:fs";
import { fixtureOffer } from "./smoke-offer.js";
import { checkTryOn } from "./tryon-smoke.js";
import { checkConversion } from "./conversion-smoke.js";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import request from "supertest";
import { Brand, Foundation, Shade, histories } from "./models.js";

export async function checkVision(app, origin, token) {
  const cwd = "../ai-service";
  const python = ".venv/bin/python";
  const child = spawn(python, ["server.py"], {
    cwd,
    env: { ...process.env, VISION_TOKEN: token, VISION_PORT: "8019" },
    stdio: "inherit",
  });
  try {
    const base = "http://127.0.0.1:8019";
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw Error("Vision worker failed");
      if (await fetch(base + "/health/ready").catch(() => null)) break;
      await sleep(200);
    }
    assert.equal((await fetch(base + "/health/ready")).status, 403);
    const compare = await fetch(base + "/v1/distances", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        target: [50, 2.6772, -79.7751],
        swatches: [[50, 0, -82.7485]],
      }),
    });
    assert.ok(Math.abs((await compare.json())[0] - 2.0425) < 0.0001);
    const photo = execFileSync(
      python,
      [
        "-c",
        'from offline import isolate; isolate(); from test_vision import photo; from PIL import Image; import sys; Image.fromarray(photo).save(sys.stdout.buffer,format="PNG")',
      ],
      { cwd },
    );
    const agent = request.agent(app);
    const upload = (consent, bytes = photo) =>
      agent
        .post("/api/analysis/upload")
        .set("Origin", origin)
        .field("consent", consent)
        .attach("photo", bytes, "test.png");
    await upload("false").expect(400);
    await upload("true", Buffer.from("invalid")).expect(415);
    const { uploadId } = (await upload("true").expect(201)).body.data;
    const analyze = (client, id = uploadId) =>
      client
        .post("/api/analysis/analyze")
        .set("Origin", origin)
        .send({ uploadId: id, maxBudgetPaise: 50000 });
    await analyze(request(app)).expect(410);
    const first = (await analyze(agent).expect(200)).body.data;
    assert.equal(first.unknownPrice.length, 0);
    await analyze(agent).expect(410);
    const bad = (await upload("true", photo.subarray(0, 30)).expect(201)).body
      .data;
    await analyze(agent, bad.uploadId).expect(422);
    await analyze(agent, bad.uploadId).expect(410);
    assert.equal(await histories.analysis.countDocuments(), 0);
    const brand = await Brand.create({
      developmentOnly: true,
      name: "Fixture",
      key: "fixture",
    });
    const product = await Foundation.create({
      name: "Test only",
      key: "test",
      brandId: brand.id,
      formula: "sample",
      type: "liquid",
      finish: "matte",
      coverage: "full",
      size: "1 ml",
    });
    for (const [i, price] of [50000, 50001, null, 100, 100].entries()) {
      const shade = await Shade.create({
        name: "Sample " + i,
        key: String(i),
        codeKey: String(i),
        code: String(i),
        foundationId: product.id,
        source: "test",
        lab: first.analysis.lab.map((n, j) => (j ? n : n - i)),
        rgb: first.analysis.rgb,
        undertone: "warm",
        depth: "fair",
        verification: i === 3 ? "pending" : "verified",
        protocol: i === 4 ? "unknown" : "D65-2",
      });
      if (price) await fixtureOffer(brand, product, shade, price, i);
    }
    await agent
      .post("/api/auth/register")
      .set("Origin", origin)
      .send({
        name: "Test",
        email: "photo@example.org",
        password: crypto.randomUUID(),
        keepHistory: true,
        maxBudgetPaise: 50000,
      })
      .expect(201);
    const id = (await upload("true").expect(201)).body.data.uploadId;
    const matches = (await analyze(agent, id).expect(200)).body.data;
    assert.deepEqual(
      [
        matches.withinBudget.length,
        matches.outsideBudget.length,
        matches.unknownPrice.length,
      ],
      [1, 1, 1],
    );
    assert.equal(matches.withinBudget[0].deltaE, 0);
    assert.equal(await histories.analysis.countDocuments(), 1);
    assert.equal(await histories.recommendations.countDocuments(), 1);
    await checkConversion(
      app,
      origin,
      agent,
      await Shade.findOne({ foundationId: product.id, code: "0" }),
    );
    await checkTryOn(app, agent, origin, photo, product);
    await checkWorkerLoad(base, token, photo, child.pid);
    return { photo, child };
  } catch (e) {
    child.kill();
    throw e;
  }
}

// Exercise the single worker after warm-up, independently of API rate limits.
async function checkWorkerLoad(base, token, photo, pid) {
  const run = async (i) => {
    const path = i % 2 ? "render?light=55&a=12&b=18&coverage=0.5" : "analyze";
    const start = performance.now();
    const response = await fetch(base + "/v1/" + path, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "image/png" },
      body: photo,
      signal: AbortSignal.timeout(15000),
    });
    await response.arrayBuffer();
    return { status: response.status, ms: performance.now() - start };
  };
  const burst = await Promise.all([0, 1, 2, 3].map(run));
  assert.ok(burst.some((r) => r.status === 200));
  assert.ok(burst.every((r) => [200, 503].includes(r.status)));
  const timings = [];
  for (let i = 0; i < 20; i++) {
    const result = await run(i);
    assert.equal(result.status, 200);
    timings.push(result.ms);
  }
  timings.sort((a, b) => a - b);
  const peak = readFileSync("/proc/" + pid + "/status", "utf8").match(
    /VmHWM:\s+(\d+) kB/,
  );
  console.log("Local worker after warm-up", {
    burstStatuses: burst.map((r) => r.status),
    sequentialP95ms: Math.round(timings[18]),
    peakRSSMiB: peak ? Math.ceil(Number(peak[1]) / 1024) : null,
  });
}
