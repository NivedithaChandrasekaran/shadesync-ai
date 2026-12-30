import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { access } from "node:fs/promises";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { connect, checkProductionCatalogue } from "./models.js";

const env = process.env;
const visionToken = env.VISION_TOKEN;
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
    env.NODE_ENV !== "production" ||
    !visionToken ||
    visionToken.length < 32 ||
    visionToken === env.JWT_SECRET ||
    !["0", "1"].includes(env.PROXY_HOPS || "0")
  )
    throw Error("Invalid production environment");
  await access(frontend + "index.html");
  const app = createApp({
    origin: env.APP_ORIGIN || env.RENDER_EXTERNAL_URL,
    production: true,
    secret: env.JWT_SECRET,
    visionToken,
    visionPort,
    frontend,
    ready,
    proxyHops: Number(env.PROXY_HOPS || 0),
  });
  await connect(env.MONGODB_URI);
  await checkProductionCatalogue();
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
  server.once("error", () => shutdown(1));
} catch {
  console.error(
    "Release startup failed. Check the build, HTTPS origin, secrets, replica set and catalogue.",
  );
  await shutdown(1);
}
