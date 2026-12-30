import { tryOnRoutes } from "./tryon.js";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { rank, saveHistory } from "./ranking.js";
import { conversionRoutes } from "./conversion.js";
import { amount, send, fail } from "./shared.js";

const unavailable = () =>
  fail(503, "Colour analysis is unavailable. Please try again later.");
const triple = z.tuple([z.number(), z.number(), z.number()]);
const estimate = z.object({
  lab: triple,
  rgb: triple,
  regions: z.array(z.string()),
  quality: z.string(),
  confidence: z.string(),
  spread: z.number(),
  modelVersion: z.string(),
  profile: z.string(),
  undertone: z.string(),
  depth: z.string(),
});
function client(token, port) {
  return async (path, body, type) => {
    if (!token || token.length < 32) unavailable();
    let response;
    try {
      response = await fetch("http://127.0.0.1:" + port + "/v1/" + path, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: { "Content-Type": type, Authorization: "Bearer " + token },
        body,
      });
    } catch {
      unavailable();
    }
    if (
      path.startsWith("render?") &&
      response.ok &&
      response.headers.get("content-type") === "image/png"
    ) {
      return Buffer.from(await response.arrayBuffer().catch(unavailable));
    }
    const data = await response.json().catch(unavailable);
    if (response.status === 422 && typeof data.detail === "string")
      fail(422, data.detail);
    if (!response.ok) unavailable();
    return data;
  };
}
const max = 10 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: max + 1, files: 1, fields: 1, fieldSize: 12, parts: 3 },
}).single("photo");
function valid({ mimetype, buffer: b }) {
  if (mimetype === "image/jpeg")
    return b[0] === 255 && b[1] === 216 && b[2] === 255;
  if (mimetype === "image/png")
    return b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  return (
    mimetype === "image/webp" &&
    b.toString("latin1", 0, 4) === "RIFF" &&
    b.toString("latin1", 8, 12) === "WEBP"
  );
}
export function analysisRoutes(
  api,
  identify,
  { visionToken, visionPort = 8010, secure },
) {
  const call = client(visionToken, visionPort);
  const pending = new Map();
  let inflight = 0;
  const limit = rateLimit({
    windowMs: 60000,
    limit: 12,
    handler: () => fail(429, "Wait a minute before trying another photo."),
  });
  const optional = (req, res, next) =>
    req.cookies.access || req.cookies.refresh
      ? identify(req, res, next)
      : next();
  conversionRoutes(api, optional, call);
  tryOnRoutes(api, identify, optional, call, valid);
  const cookie = {
    httpOnly: true,
    sameSite: "strict",
    secure,
    path: "/api/analysis",
  };
  function discard(id) {
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.buffer.fill(0);
    pending.delete(id);
  }
  function forgetUser(userId, sessionId) {
    for (const [id, entry] of pending)
      if (entry.user === userId && (!sessionId || entry.session === sessionId))
        discard(id);
  }
  api.post("/analysis/upload", limit, optional, (req, res, next) => {
    if (!visionToken || visionToken.length < 32) unavailable();
    if (pending.size + inflight >= 8)
      fail(503, "Photo service busy. Try again shortly.");
    inflight++;
    upload(req, res, (err) => {
      inflight--;
      try {
        if (err?.code === "LIMIT_FILE_SIZE" || req.file?.size > max)
          fail(413, "Maximum photo size is 10 MB.");
        if (err || !req.file || req.body?.consent !== "true")
          fail(400, "Choose one photo and consent to temporary processing.");
        if (!valid(req.file)) fail(415, "Choose a valid JPEG, PNG or WebP.");
        const uploadId = randomUUID(),
          proof = randomUUID();
        const timer = setTimeout(() => discard(uploadId), 300000).unref();
        pending.set(uploadId, {
          timer,
          proof,
          user: req.user?.id,
          session: req.sessionId,
          buffer: req.file.buffer,
          type: req.file.mimetype,
          until: Date.now() + 300000,
        });
        res.cookie("photo_" + uploadId, proof, { ...cookie, maxAge: 300000 });
        send(res, { uploadId }, 201);
      } catch (e) {
        req.file?.buffer.fill(0);
        next(e);
      }
    });
  });
  function take(req, res, uploadId) {
    const entry = pending.get(uploadId);
    if (
      !entry ||
      entry.until <= Date.now() ||
      entry.user !== req.user?.id ||
      entry.session !== req.sessionId ||
      req.cookies["photo_" + uploadId] !== entry.proof
    )
      fail(410, "Photo unavailable. Select it again.");
    clearTimeout(entry.timer);
    pending.delete(uploadId);
    res.clearCookie("photo_" + uploadId, cookie);
    return entry;
  }
  api.delete("/analysis/upload/:id", optional, (req, res) => {
    take(req, res, z.uuid().parse(req.params.id)).buffer.fill(0);
    res.sendStatus(204);
  });
  api.post("/analysis/analyze", optional, async (req, res) => {
    const { uploadId, maxBudgetPaise } = z
      .strictObject({
        uploadId: z.uuid(),
        maxBudgetPaise: amount.pipe(z.int().min(100).multipleOf(100)),
      })
      .parse(req.body);
    const entry = take(req, res, uploadId);
    let analysis;
    try {
      inflight++;
      const parsed = estimate.safeParse(
        await call("analyze", entry.buffer, entry.type),
      );
      if (!parsed.success) unavailable();
      analysis = parsed.data;
    } finally {
      inflight--;
      entry.buffer.fill(0);
    }
    const result = await rank(analysis, maxBudgetPaise, call);
    if (!res.destroyed) await saveHistory(req.user, maxBudgetPaise, result);
    send(res, result);
  });
  return forgetUser;
}
