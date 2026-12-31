import { spawnSync } from "node:child_process";
import { loadEnv } from "vite";
const env = loadEnv("development", process.cwd());
if ("VITE_API_BASE" in env || process.env.VITE_API_BASE !== undefined) {
  await import("./node_modules/vite/bin/vite.js");
} else {
  console.log(
    "Starting the local database, API, website and AI worker. Open http://127.0.0.1:5173 when ready.",
  );
  const result = spawnSync("docker", ["compose", "up", "--build"], {
    cwd: new URL("../", import.meta.url),
    stdio: "inherit",
  });
  if (result.error)
    console.error(
      "Start Docker Desktop with Linux containers. For a design preview only, use npm run preview:offline.",
    );
  process.exitCode = result.status ?? 1;
}
