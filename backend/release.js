import { randomBytes } from "node:crypto";
import { localReferences as local } from "./visibility.js";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { access } from "node:fs/promises";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { connect, checkProductionCatalogue } from "./models.js";

const env = process.env;
const token = () => randomBytes(48).toString("hex");
const visionToken = local ? token() : env.VISION_TOKEN;
const visionPort = 8010;
const frontend = fileURLToPath(new URL("../frontend/dist/", import.meta.url));
let worker,
  server,
  stopping = false;

async function shutdown(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  setTimeout(() => process.exit(code), 12000).unref();
  if (server?.listening) await new Promise((done) => server.close(done));
  worker?.kill();
  await mongoose.disconnect();
}
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => shutdown(0));

async function ready() {
  if (stopping || mongoose.connection.readyState !== 1) return false;
  try {
    const response = await fetch("http://127.0.0.1:8010/health/ready", {
      headers: { Authorization: "Bearer " + visionToken },
      signal: AbortSignal.timeout(2000),
    });
    return response.ok && (await response.json()).ready === true;
  } catch {
    return false;
  }
}

try {
  if (
    (!local && env.NODE_ENV !== "production") ||
    !visionToken ||
    visionToken.length < 32 ||
    visionToken === env.JWT_SECRET ||
    !["0", "1"].includes(env.PROXY_HOPS || "0")
  )
    throw Error("Invalid production environment");
  await access(frontend + "index.html");
  const app = createApp({
    origin: local
      ? "http://127.0.0.1:5173"
      : env.APP_ORIGIN || env.RENDER_EXTERNAL_URL,
    production: !local,
    secret: local ? token() : env.JWT_SECRET,
    visionToken,
    visionPort,
    frontend,
    ready,
    proxyHops: Number(env.PROXY_HOPS || 0),
  });
  if (local) {
    if (
      !/^mongodb:\/\/(db|127\.0\.0\.1):\d+\/shadesync_local\?replicaSet=rs0$/.test(
        env.MONGODB_URI,
      )
    )
      throw Error("Use the local replica set");
    await connect(env.MONGODB_URI);
    const { seedLocalCatalogue } = await import("./local-catalogue.js");
    await seedLocalCatalogue();
  } else {
    await connect(env.MONGODB_URI);
    await checkProductionCatalogue();
  }
  if (stopping) throw Error();
  // Never pass database credentials or the signing secret to the worker.
  worker = spawn("python", ["server.py"], {
    cwd: new URL("../ai-service/", import.meta.url),
    stdio: "inherit",
    env: {
      PATH: env.PATH,
      VISION_TOKEN: visionToken,
      VISION_PORT: String(visionPort),
      PYTHONDONTWRITEBYTECODE: "1",
      OPENBLAS_NUM_THREADS: "1",
      OMP_NUM_THREADS: "1",
    },
  });
  worker.once("error", () => shutdown(1));
  worker.once("exit", () => shutdown(1));
  server = app.listen(Number(env.PORT || 10000), "0.0.0.0");
  if (local)
    server.once("listening", () =>
      console.log("Local ShadeSync at http://127.0.0.1:5173"),
    );
  server.once("error", () => shutdown(1));
} catch (err) {
  if (local) console.error(err.message);
  console.error(
    "Release startup failed. Check the build, HTTPS origin, secrets, replica set and catalogue.",
  );
  await shutdown(1);
}
