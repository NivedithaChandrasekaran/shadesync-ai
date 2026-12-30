import { fixtureOffer } from "./smoke-offer.js";
// Synthetic development records. Called only from the disposable replica-set smoke test.
import assert from "node:assert/strict";
import request from "supertest";
import {
  Brand,
  Foundation,
  Shade,
  Mapping,
  histories,
  User,
} from "./models.js";

export async function checkConversion(app, origin, agent, source) {
  const guest = request.agent(app);
  const convert = (body, client = guest) =>
    client
      .post("/api/shades/convert")
      .set("Origin", origin)
      .send({ sourceShadeId: source.id, maxBudgetPaise: 50000, ...body });
  const before = await histories.recommendations.countDocuments();
  const empty = (await convert({}).expect(200)).body.data;
  assert.deepEqual(
    [...empty.withinBudget, ...empty.unknownPrice, ...empty.outsideBudget],
    [],
  );
  await convert({ includeSourceBrand: "false" }).expect(400);
  await convert({ maxBudgetPaise: 0 }).expect(400);
  await convert({ sourceShadeId: "not-an-id" }).expect(400);
  const unknown = await Shade.findOne({ protocol: "unknown" });
  const pending = await Shade.findOne({ verification: "pending" });
  await convert({ sourceShadeId: unknown.id }).expect(422);
  await convert({ sourceShadeId: pending.id }).expect(404);

  const brand = await Brand.create({
    developmentOnly: true,
    name: "Development B",
    key: "dev-b",
  });
  const product = await Foundation.create({
    name: "Test swatches",
    brandId: brand.id,
    key: "test-swatches",
    formula: "fixture",
    type: "cream",
    finish: "satin",
    coverage: "medium",
    size: "2 ml",
  });
  const swatches = [];
  for (const [index, price] of [50000, 40000, 60000, null, 30000].entries()) {
    const name = "Test B" + index;
    const shade = await Shade.create({
      foundationId: product.id,
      name,
      code: String(index),
      key: name,
      codeKey: String(index),
      protocol: "D65-2",
      verification: "verified",
      source: "Synthetic development test only",
      lab: source.lab.map((n, i) => (i === 0 ? n - index : n)),
      rgb: source.rgb,
      undertone: index === 0 ? "cool" : source.undertone,
      depth: source.depth,
    });
    swatches.push(shade);
    if (price)
      await fixtureOffer(brand, product, shade, price, 10 + index, index === 4);
  }
  const [exact, second, above] = swatches;
  // Create pairs through the administrator routes in reverse input order.
  const admin = request.agent(app);
  await admin
    .post("/api/auth/register")
    .set("Origin", origin)
    .send({
      name: "Test reviewer",
      email: "reviewer@example.org",
      password: crypto.randomUUID(),
      maxBudgetPaise: 50000,
    })
    .expect(201)
    .then(async (res) => {
      await User.findByIdAndUpdate(res.body.data.id, { role: "admin" });
    });
  async function pair(shade, deltaE) {
    const created = await admin
      .post("/api/admin/mappings")
      .set("Origin", origin)
      .send({
        sourceShadeId: shade.id,
        targetShadeId: source.id,
        deltaE,
        compatibility: "test",
        source: "Synthetic development evidence",
        verification: "verified",
      })
      .expect(201);
    return created.body.data.id;
  }
  await pair(exact, 0);
  await pair(second, 91);
  const stale = await pair(above, 0);
  await Mapping.findByIdAndUpdate(stale, { revisions: [0, 0] });
  const result = (await convert({}).expect(200)).body.data;
  assert.equal(result.sourceShadeId, source.id);
  assert.equal(result.bestShadeMatch, exact.id);
  assert.equal(result.bestBudgetMatch, second.id);
  assert.equal(result.savingsPaise, 10000);
  assert.ok(result.extraDeltaE > 0);
  assert.equal(result.outsideBudget[0].overBudgetPaise, 10000);
  assert.ok(result.unknownPrice.some((x) => x.offerStatus === "stale"));
  assert.ok(result.unknownPrice.every((x) => !x.canBuy && !x.offerId));
  const item = result.withinBudget[0];
  const link = "/api/offers/" + item.offerId + "/buy?v=" + item.offerVersion;
  const redirect = await guest.get(link).redirects(0).expect(302);
  assert.equal(
    redirect.headers.location,
    "https://www.amazon.in/dp/T000000010",
  );
  const low = (
    await guest
      .post("/api/recommendations")
      .set("Origin", origin)
      .send({ sourceShadeId: source.id, maxBudgetPaise: 39900 })
      .expect(200)
  ).body.data;
  assert.equal(low.withinBudget.length, 0);
  assert.equal(low.bestBudgetMatch, null);
  assert.equal(low.outsideBudget.length, 3);
  await guest.get("/api/recommendations/budget").expect(401);
  const initial = (await agent.get("/api/recommendations/budget").expect(200))
    .body.data;
  assert.ok(initial.savedEstimate);
  assert.equal(initial.maxBudgetPaise, 50000);
  assert.deepEqual(
    result.withinBudget.map((x) => x.mapping),
    ["reviewed", "conflict"],
  );
  assert.deepEqual(
    result.withinBudget.map((x) => x.compatibilityScore),
    [1, 2],
  );
  assert.equal(result.outsideBudget[0].mapping, "calculated");
  assert.equal(result.unknownPrice.length, 2);
  assert.ok(result.unknownPrice.every((x) => x.pricePaise === null));
  const reverse = (
    await guest
      .get("/api/shades/matches/" + exact.id + "?maxBudgetPaise=50000")
      .expect(200)
  ).body.data;
  assert.equal(reverse.withinBudget[0].mapping, "reviewed");
  assert.equal(reverse.withinBudget[0].shadeId, source.id);
  assert.equal(await histories.recommendations.countDocuments(), before);
  const expanded = (
    await convert({ includeSourceBrand: true }, agent).expect(200)
  ).body.data;
  const run = await histories.recommendations.findOne({
    sourceShadeId: source.id,
  });
  await admin.get("/api/recommendations/budget?runId=" + run.id).expect(404);
  const refreshed = (
    await agent
      .get(
        "/api/recommendations/budget?runId=" + run.id + "&maxBudgetPaise=40000",
      )
      .expect(200)
  ).body.data;
  assert.equal(refreshed.withinBudget.length, 1);
  assert.equal(refreshed.bestBudgetMatch, second.id);
  const rows = [
    ...expanded.withinBudget,
    ...expanded.outsideBudget,
    ...expanded.unknownPrice,
  ];
  assert.equal(rows.length, 7);
  assert.ok(!rows.some((x) => x.shadeId === source.id));
  assert.ok(
    await histories.recommendations.exists({ sourceShadeId: source.id }),
  );
  await admin
    .patch("/api/admin/shades/" + above.id)
    .set("Origin", origin)
    .send({
      lab: above.lab.map((x, i) => (i ? x : x - 1)),
      verification: "verified",
    })
    .expect(200);
  assert.equal((await Mapping.findById(stale)).verification, "pending");
  const changed = result.outsideBudget[0];
  await guest
    .get("/api/offers/" + changed.offerId + "/buy?v=" + changed.offerVersion)
    .expect(409);
  const afterEdit = (await convert({}).expect(200)).body.data;
  assert.ok(
    afterEdit.unknownPrice.some((x) => x.shadeId === above.id && !x.canBuy),
  );
  // Review the revised fixture so the browser can exercise over-budget cards.
  await admin
    .patch("/api/admin/offers/" + changed.offerId)
    .set("Origin", origin)
    .send({
      variantConfirmed: true,
      verification: "verified",
      evidence: "Synthetic updated shade, size and listing",
      checkedAt: new Date().toISOString(),
    })
    .expect(200);
  await guest
    .get("/api/offers/" + changed.offerId + "/buy?v=" + changed.offerVersion)
    .expect(409);
  const back = (await convert({}).expect(200)).body.data;
  assert.equal(back.outsideBudget[0].overBudgetPaise, 10000);
}
