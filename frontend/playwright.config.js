import { defineConfig } from "@playwright/test";
export default defineConfig({
  workers: 1,
  timeout: 20000,
  use: {
    baseURL: "http://127.0.0.1:4310",
    launchOptions: { executablePath: process.env.CHROME_BIN || undefined },
  },
  webServer: [4310, 4311].map((port) => ({
    command: "npm run dev -- --host 127.0.0.1 --strictPort --port " + port,
    port,
    env: {
      VITE_MATCHING_ENABLED: "true",
      VITE_API_BASE: port === 4311 ? "/api" : "",
    },
  })),
});
