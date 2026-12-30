import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { z } from "zod";
import {
  Brand,
  Foundation,
  Shade,
  User,
  histories,
  transaction,
} from "./models.js";
import { comparable } from "./ranking.js";
import { id, fail, found, send } from "./shared.js";

const version = "lab-skin-v1";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fields = z.strictObject({ shadeId: id, consent: z.literal("true") });
const renderInput = fields.extend({
  coverage: z.enum(["light", "medium", "full"]).default("medium"),
});
const saveInput = fields.extend({ receipt: z.string().min(1).max(1024) });
const limitBytes = 10 * 1024 * 1024;

function multipart(field) {
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: limitBytes + 1,
      files: 1,
      fields: 3,
      parts: 5,
      fieldSize: 1024,
    },
  }).single(field);
  return (req, res) =>
    new Promise((resolve, reject) =>
      parse(req, res, (error) => {
        try {
          if (error?.code === "LIMIT_FILE_SIZE" || req.file?.size > limitBytes)
            fail(413, "Choose a photo up to 10 MB.");
          if (error || !req.file) fail(400, "Provide one photograph.");
          if (req.body?.consent !== "true")
            fail(400, "Please confirm consent first.");
          resolve(req.file);
        } catch (err) {
          reject(err);
        }
      }),
    );
}
export function tryOnRoutes(api, identify, optional, call, valid) {
  const key = randomBytes(32);
  const photo = multipart("photo"),
    image = multipart("image");
  const limit = rateLimit({
    windowMs: 60000,
    limit: 30,
    handler: () => fail(429, "Wait a minute before trying again."),
  });
  let active = 0;
  function bounded(operation) {
    return async (req, res) => {
      if (active >= 4) fail(503, "Studio busy. Please try again shortly.");
      active++;
      try {
        await operation(req, res);
      } finally {
        active--;
        req.file?.buffer.fill(0);
      }
    };
  }
  api.post(
    "/tryon/render",
    limit,
    optional,
    bounded(async (req, res) => {
      const file = await photo(req, res);
      const { shadeId, coverage } = renderInput.parse(req.body);
      if (!valid(file)) fail(415, "Choose a valid JPEG, PNG or WebP.");
      const shade = found(await Shade.findOne({ _id: shadeId, ...comparable }));
      const [light, a, b] = shade.lab;
      const params = new URLSearchParams({
        light,
        a,
        b,
        coverage: { light: 0.35, medium: 0.65, full: 1 }[coverage],
      });
      const png = await call("render?" + params, file.buffer, file.mimetype);
      if (
        !Buffer.isBuffer(png) ||
        png.length > limitBytes ||
        !valid({ buffer: png, mimetype: "image/png" })
      )
        fail(503, "Could not render this shade.");
      if (req.user) {
        // Authenticate the exact output on a later, separately consented save.
        const receipt = jwt.sign(
          { shadeId, revision: shade.revision, coverage, hash: digest(png) },
          key,
          { subject: req.user.id, expiresIn: "15m", algorithm: "HS256" },
        );
        res.set("X-Preview-Receipt", receipt);
      }
      res.type("png").send(png);
    }),
  );
  api.post(
    "/tryon/save",
    limit,
    identify,
    bounded(async (req, res) => {
      const file = await image(req, res);
      const { shadeId, receipt } = saveInput.parse(req.body);
      let claims;
      try {
        claims = jwt.verify(receipt, key, {
          algorithms: ["HS256"],
          subject: req.user.id,
        });
      } catch {
        fail(403, "Apply the shade again before saving.");
      }
      if (claims.shadeId !== shadeId || claims.hash !== digest(file.buffer))
        fail(403, "Preview does not match this shade.");
      const saved = await transaction(async () => {
        const userId = req.user.id;
        found(
          await User.findByIdAndUpdate(userId, {
            $set: { updatedAt: new Date() },
          }),
        );
        const shade = found(
          await Shade.findOne({
            _id: shadeId,
            revision: claims.revision,
            ...comparable,
          }),
        );
        const line = found(await Foundation.findById(shade.foundationId));
        const brand = found(await Brand.findById(line.brandId));
        return histories.tryon.create({
          userId,
          shadeId,
          coverage: claims.coverage,
          name: [brand.name, line.name, shade.name, shade.code].join(" · "),
          png: Buffer.from(file.buffer),
          consentedAt: new Date(),
          rendererVersion: version,
        });
      });
      send(res, saved, 201);
    }),
  );
  api.get("/tryon/:id", identify, async (req, res) => {
    const saved = found(
      await histories.tryon
        .findOne({ _id: id.parse(req.params.id), userId: req.user.id })
        .select("+png"),
    );
    res.type("png").send(Buffer.from(found(saved.png)));
  });
  api.delete("/tryon/:id", identify, async (req, res) => {
    found(
      await histories.tryon.findOneAndDelete({
        _id: id.parse(req.params.id),
        userId: req.user.id,
      }),
    );
    res.sendStatus(204);
  });
}
