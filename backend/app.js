import { analysisRoutes } from "./analysis.js";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { auth } from "./auth.js";
import { catalogue } from "./catalogue.js";
import { fail } from "./shared.js";
export function createApp({
  origin,
  secret,
  production = false,
  visionToken,
  visionPort,
  frontend,
  ready,
  proxyHops = 0,
}) {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    ((!["localhost", "127.0.0.1"].includes(url.hostname) || production) &&
      url.protocol !== "https:")
  )
    throw Error("Invalid APP_ORIGIN");
  const app = express(),
    api = express.Router();
  if (proxyHops) app.set("trust proxy", proxyHops);
  app.use(helmet(), (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!["HEAD", "GET"].includes(req.method) && req.headers.origin !== origin)
      fail(403, "Invalid request origin.");
    next();
  });
  app.use(
    "/api",
    rateLimit({
      limit: 300,
      windowMs: 60000,
      handler: () => fail(429, "Try again later."),
    }),
    cookieParser(),
    express.json({ limit: "24kb" }),
    api,
  );
  api.get("/health/live", (req, res) => res.json({ data: { live: true } }));
  const identify = auth(
    api,
    secret,
    url.protocol === "https:",
    (userId, sessionId) => forgetUser(userId, sessionId),
  );
  catalogue(api, identify);
  const forgetUser = analysisRoutes(api, identify, {
    visionToken,
    visionPort,
    secure: url.protocol === "https:",
  });
  if (ready)
    app.get("/health/ready", async (req, res) =>
      res.sendStatus((await ready()) ? 200 : 503),
    );
  if (frontend) {
    app.use("/api", () => fail(404, "Route not found."));
    app.use(express.static(frontend));
    app.get(
      /^\/(find|convert|try-on|login|register|profile|recommendations|admin)\/?$/,
      (req, res) => res.sendFile("index.html", { root: frontend }),
    );
  }
  app.use(() => fail(404, "Route not found."));
  app.use((err, req, res, next) => {
    let status = err.httpStatus || 500,
      message = err.httpStatus ? err.message : "Service error.";
    if (err instanceof z.ZodError) {
      status = 400;
      const issue = err.issues[0];
      message = (issue.path.join(".") || "Input") + ": " + issue.message;
    } else if (err.code === 11000 || err.name === "VersionError") {
      status = 409;
      message = "Duplicate or conflicting record.";
    } else if (err.type === "entity.too.large") {
      status = 413;
      message = "Request too large.";
    } else if (err.status === 400 || err.name === "ValidationError") {
      status = 400;
      message = "Invalid request.";
    }
    res.status(status).json({
      error: { code: status, message, requestId: crypto.randomUUID() },
    });
  });
  return app;
}
