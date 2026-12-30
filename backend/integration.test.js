import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "./app.js";
import {
  connect,
  User,
  Session,
  Audit,
  Feedback,
  histories,
} from "./models.js";
const origin = "http://localhost";
const app = createApp({ origin, secret: crypto.randomUUID() });
let db;
before(async () => {
  db = await MongoMemoryReplSet.create({
    replSet: { count: 1, args: ["--nounixsocket"] },
    binary: { version: "7.0.24" },
  });
  await connect(db.getUri());
});
after(async () => {
  await mongoose.disconnect();
  await db?.stop();
});
const account = {
  name: "Test",
  email: "reader@example.org",
  password: crypto.randomUUID(),
  maxBudgetPaise: 50000,
};
const call = (agent, method, path, body) =>
  agent[method]("/api/" + path)
    .set("Origin", origin)
    .send(body);
test("authentication, rotation, origin and revocation", async () => {
  const agent = request.agent(app);
  assert.equal(
    (await agent.get("/api/auth/session").expect(200)).body.data,
    null,
  );
  await agent.get("/api/auth/me").expect(401);
  await request(app).post("/api/auth/register").send(account).expect(403);
  await call(agent, "post", "auth/register", {
    ...account,
    role: "admin",
  }).expect(400);
  const r = await call(agent, "post", "auth/register", account).expect(201);
  assert.equal(r.body.data.passwordHash, undefined);
  assert.ok(
    r.headers["set-cookie"].every(
      (x) => x.includes("HttpOnly") && x.includes("SameSite=Strict"),
    ),
  );
  assert.notEqual(
    (await User.findById(r.body.data.id).select("+passwordHash")).passwordHash,
    account.password,
  );
  await call(agent, "post", "auth/register", {
    ...account,
    email: account.email.toUpperCase(),
  }).expect(409);
  await call(agent, "put", "users/profile", { role: "admin" }).expect(400);
  await call(agent, "put", "users/budget", { maxBudgetPaise: -1 }).expect(400);
  await call(agent, "put", "users/profile", {
    keepHistory: true,
    name: "New",
  }).expect(200);
  await call(agent, "put", "users/budget", { maxBudgetPaise: 70000 }).expect(
    200,
  );
  await call(agent, "post", "auth/refresh").expect(204);
  const stale = r.headers["set-cookie"].map((x) => x.split(";")[0]);
  await call(request(app), "post", "auth/refresh")
    .set("Cookie", stale)
    .expect(401);
  await call(agent, "post", "auth/logout").expect(204);
  await request(app).get("/api/auth/me").set("Cookie", stale).expect(401);
  const { email, password } = account;
  await call(agent, "post", "auth/login", {
    email,
    password: "wrongpass",
  }).expect(401);
  const login = await call(agent, "post", "auth/login", {
    email,
    password,
  }).expect(200);
  assert.equal(login.body.data.maxBudgetPaise, 70000);
  assert.equal(login.body.data.keepHistory, true);
  await call(agent, "delete", "users/profile").expect(204);
});
test("catalogue, permissions, canonical pairs, privacy and transactional deletion", async () => {
  const admin = request.agent(app),
    reader = request.agent(app);
  const signup = async (agent, email) =>
    (
      await call(agent, "post", "auth/register", { ...account, email }).expect(
        201,
      )
    ).body.data.id;
  const actor = await signup(admin, "admin@example.org");
  const userId = await signup(reader, "other@example.org");
  await User.findByIdAndUpdate(actor, { role: "admin" });
  await request(app).get("/api/admin/brands").expect(401);
  await call(reader, "post", "admin/brands", { name: "Test" }).expect(403);
  const create = async (kind, data, status = 201) =>
    (await call(admin, "post", "admin/" + kind, data).expect(status)).body.data
      ?.id;
  const brandId = await create("brands", { name: "Sample" });
  await create("brands", { name: " SAMPLE " }, 409);
  const item = {
    brandId,
    name: "Test",
    formula: "sample",
    type: "liquid",
    finish: "matte",
    coverage: "full",
    size: "1 ml",
    pricePaise: "12000",
  };
  const foundationId = await create("foundations", item);
  await create("foundations", item, 409);
  await call(admin, "put", "admin/products/" + foundationId, {
    pricePaise: 15000,
  }).expect(200);
  const shade = {
    foundationId,
    name: "A",
    code: "A",
    undertone: "neutral",
    depth: "light",
    lab: "55,10,5",
    rgb: "10,20,30",
    source: "test fixture",
    protocol: "D65-2",
    verification: "verified",
  };
  await create("shades", { ...shade, rgb: "-1,2,3" }, 400);
  const shadeId = await create("shades", shade);
  await create("shades", { ...shade, name: "B" }, 409);
  const b = await create("shades", {
    ...shade,
    name: "B",
    code: "B",
    verification: "pending",
  });
  const rows = await reader
    .get("/api/foundations/" + foundationId + "/shades")
    .expect(200);
  assert.deepEqual(
    rows.body.data.map((x) => x.id),
    [shadeId],
  );
  await call(admin, "patch", "admin/shades/" + b, {
    verification: "verified",
  }).expect(200);
  const mapping = {
    sourceShadeId: shadeId,
    targetShadeId: b,
    deltaE: "2",
    source: "fixture",
    verification: "verified",
    compatibility: "test",
  };
  const map = await create("mappings", mapping);
  await create(
    "mappings",
    { ...mapping, sourceShadeId: b, targetShadeId: shadeId },
    409,
  );
  const offer = {
    shadeId,
    url: "https://www.amazon.in/dp/B000000001",
    pricePaise: 50000,
    availability: "unknown",
    checkedAt: new Date().toISOString(),
    verification: "pending",
  };
  await create(
    "offers",
    { ...offer, url: "https://amazon.in.invalid/dp/B000000001" },
    400,
  );
  const offerId = await create("offers", offer);
  const buy = "/api/offers/" + offerId + "/buy?v=";
  await reader.get(buy + "0").expect(409);
  const update = (fields) =>
    call(admin, "patch", "admin/offers/" + offerId, fields);
  const review = {
    variantConfirmed: true,
    verification: "verified",
    evidence: "Synthetic integration review",
    availability: "in_stock",
  };
  await update({ verification: "verified" }).expect(400);
  await update({
    ...review,
    checkedAt: new Date(Date.now() - 90000000).toISOString(),
  }).expect(400);
  await update({ ...review, asin: "T222222222" }).expect(400);
  await update(review).expect(200);
  await reader.get(buy + "0").expect(409);
  const redirect = await reader
    .get(buy + "1&url=https://example.invalid")
    .redirects(0)
    .expect(302);
  assert.equal(redirect.headers.location, offer.url);
  assert.equal(redirect.headers["cache-control"], "no-store");
  await create("offers", { ...offer, shadeId: b, ...review }, 409);
  await update({ ...review, availability: "out_of_stock" }).expect(200);
  await reader.get(buy + "2").expect(409);
  await update({ ...review, pricePaise: 60000 }).expect(200);
  await reader.get(buy + "1").expect(409);
  await reader
    .get(buy + "3")
    .redirects(0)
    .expect(302);
  await call(admin, "put", "admin/foundations/" + foundationId, {
    size: "2 ml",
  }).expect(200);
  await reader.get(buy + "3").expect(409);
  await update({ pricePaise: 45000 }).expect(200);
  await reader.get(buy + "4").expect(409);
  const saved = "users/saved/foundations/" + foundationId;
  for (let i = 0; i < 2; i++) await call(reader, "put", saved).expect(204);
  assert.equal(
    (await reader.get("/api/users/saved/foundations")).body.data.length,
    1,
  );
  const feedback = await call(reader, "post", "feedback", {
    shadeId,
    foundationId,
    rating: 4,
    description: "test",
  }).expect(201);
  await call(admin, "patch", "admin/feedback/" + feedback.body.data.id, {
    status: "reviewed",
  }).expect(200);
  await call(admin, "put", "admin/shades/" + shadeId, {
    lab: "50,10,5",
  }).expect(200);
  assert.equal(
    (await admin.get("/api/admin/mappings/" + map)).body.data.verification,
    "pending",
  );
  assert.ok((await Audit.countDocuments({ actor })) >= 8);
  const history = await histories.analysis.create({
    userId,
    depth: "test",
    undertone: "test",
    modelVersion: "fixture",
  });
  await call(admin, "delete", "analysis/history/" + history.id).expect(404);
  assert.equal((await reader.get("/api/analysis/history")).body.data.length, 1);
  const original = Feedback.deleteMany;
  try {
    Feedback.deleteMany = async () => {
      throw Error("Injected transaction failure");
    };
    await call(reader, "delete", "users/profile").expect(500);
    await reader.get("/api/auth/me").expect(200);
    assert.equal(await Feedback.countDocuments({ userId }), 1);
  } finally {
    Feedback.deleteMany = original;
  }
  await call(reader, "delete", "users/profile").expect(204);
  for (const model of [Session, Feedback, histories.analysis])
    assert.equal(await model.countDocuments({ userId }), 0);
  await reader.get("/api/auth/me").expect(401);
  await call(reader, "post", "analysis/upload").expect(503);
});

test("production catalogue gate, cancellation, session isolation and unavailable vision worker", async () => {
  const { Brand, checkProductionCatalogue } = await import("./models.js");
  await checkProductionCatalogue();
  const sample = await Brand.create({
    name: "Development example",
    key: "development-example",
    developmentOnly: true,
  });
  await assert.rejects(checkProductionCatalogue, /Development catalogue/);
  await sample.deleteOne();
  await checkProductionCatalogue();
  const { createServer } = await import("node:http");
  const offline = createServer((req, res) => {
    req.resume();
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end("{}");
  });
  await new Promise((resolve) => offline.listen(0, "127.0.0.1", resolve));
  try {
    const local = createApp({
      origin,
      secret: crypto.randomUUID(),
      visionToken: crypto.randomUUID(),
      visionPort: offline.address().port,
    });
    const agent = request.agent(local);
    const credentials = { ...account, email: "cancellation@example.org" };
    const { email, password } = credentials;
    await call(agent, "post", "auth/register", credentials).expect(201);
    const upload = (bytes = Buffer.from("89504e470d0a1a0a", "hex")) =>
      agent
        .post("/api/analysis/upload")
        .set("Origin", origin)
        .field("consent", "true")
        .attach("photo", bytes, "image.png");
    const analyze = (uploadId) =>
      call(agent, "post", "analysis/analyze", {
        uploadId,
        maxBudgetPaise: 50000,
      });
    await upload(Buffer.alloc(10 * 1024 * 1024 + 1)).expect(413);
    const a = (await upload().expect(201)).body.data.uploadId;
    await call(agent, "delete", "analysis/upload/" + a).expect(204);
    await analyze(a).expect(410);
    const b = (await upload().expect(201)).body.data.uploadId;
    await analyze(b).expect(503);
    await analyze(b).expect(410);
    const c = (await upload().expect(201)).body.data.uploadId;
    await call(agent, "post", "auth/logout").expect(204);
    await call(agent, "post", "auth/login", { email, password }).expect(200);
    await analyze(c).expect(410);
    await call(agent, "delete", "users/profile").expect(204);
  } finally {
    await new Promise((resolve) => offline.close(resolve));
  }
});
