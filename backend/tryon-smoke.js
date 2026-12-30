import assert from "node:assert/strict";
import request from "supertest";
import { histories, Shade } from "./models.js";

export async function checkTryOn(app, agent, origin, photo, product) {
  const shade = await Shade.findOne({ foundationId: product.id, code: "1" });
  const pending = await Shade.findOne({ verification: "pending" });
  const guest = request.agent(app);
  const render = (
    client,
    consent = "true",
    shadeId = shade.id,
    bytes = photo,
  ) =>
    client
      .post("/api/tryon/render")
      .set("Origin", origin)
      .field("shadeId", shadeId)
      .field("consent", consent)
      .field("coverage", "medium")
      .attach("photo", bytes, "photo.png");
  await render(agent, "false").expect(400);
  await render(agent, "true", pending.id).expect(404);
  await render(agent, "true", shade.id, photo.subarray(0, 30)).expect(422);
  const anon = await render(guest).expect(200);
  assert.equal(anon.headers["x-preview-receipt"], undefined);
  const response = await render(agent).expect(200);
  assert.equal(response.headers["content-type"], "image/png");
  assert.equal(response.headers["cache-control"], "no-store");
  assert.deepEqual(anon.body, response.body);
  assert.notDeepEqual(response.body, photo);
  const receipt = response.headers["x-preview-receipt"];
  assert.ok(receipt);
  const save = (client, consent = "true", bytes = response.body) =>
    client
      .post("/api/tryon/save")
      .set("Origin", origin)
      .field("receipt", receipt)
      .field("shadeId", shade.id)
      .field("consent", consent)
      .attach("image", bytes, "image.png");
  await save(guest).expect(401);
  await save(agent, "false").expect(400);
  await save(agent, "true", photo).expect(403);
  assert.equal(await histories.tryon.countDocuments(), 0);
  const saved = (await save(agent).expect(201)).body.data;
  assert.equal(saved.png, undefined);
  assert.equal(saved.coverage, "medium");
  const path = "/api/tryon/" + saved.id;
  const rows = (await agent.get("/api/tryon/history").expect(200)).body.data;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].png, undefined);
  assert.deepEqual((await agent.get(path).expect(200)).body, response.body);
  await guest.get(path).expect(401);
  await guest
    .post("/api/auth/register")
    .set("Origin", origin)
    .send({
      name: "Other",
      email: "other-test@example.org",
      password: crypto.randomUUID(),
      maxBudgetPaise: 10000,
    })
    .expect(201);
  await save(guest).expect(403);
  await guest.get(path).expect(404);
  await guest.delete(path).set("Origin", origin).expect(404);
  await agent.delete(path).set("Origin", origin).expect(204);
  await agent.get(path).expect(404);
  await save(agent).expect(201);
  await agent.delete("/api/users/profile").set("Origin", origin).expect(204);
  assert.equal(await histories.tryon.countDocuments(), 0);
}
