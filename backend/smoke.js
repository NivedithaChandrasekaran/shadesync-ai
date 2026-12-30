import { checkVision } from "./vision-smoke.js";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import { smoke } from "../frontend/smoke.mjs";
import { createApp } from "./app.js";
import { connect, User } from "./models.js";
const origin = "http://127.0.0.1:4314";
const db = await MongoMemoryReplSet.create({
  replSet: { count: 1, args: ["--nounixsocket"] },
  binary: { version: "7.0.24" },
});
let server, vision;
const visionToken = process.argv.includes("--vision")
  ? crypto.randomUUID()
  : undefined;
try {
  await connect(db.getUri());
  const app = createApp({
    visionToken,
    visionPort: 8019,
    origin,
    secret: crypto.randomUUID(),
  });
  server = app.listen(4000, "127.0.0.1");
  if (visionToken) vision = await checkVision(app, origin, visionToken);
  await smoke(
    origin,
    () => User.updateOne({ email: "smoke@example.org" }, { role: "admin" }),
    vision?.photo,
  );
  console.log("Browser → Express → MongoDB smoke test passed.");
} finally {
  vision?.child.kill();
  server?.close();
  await mongoose.disconnect();
  await db.stop();
}
