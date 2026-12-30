import { amazonVariant, reviewOffer, offerRoutes } from "./offers.js";
import { z } from "zod";
import {
  Brand,
  Foundation,
  Shade,
  Offer,
  Mapping,
  Audit,
  Feedback,
  User,
  histories,
  transaction,
} from "./models.js";
import { name, id, amount, fail, send, found, list } from "./shared.js";
const url = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && !u.port;
  }, "Use an HTTPS URL.");
const notes = z.string().trim().min(1).max(1500);
const verification = z.enum(["pending", "verified", "rejected"]);
const triple = (schema) =>
  z.preprocess(
    (v) =>
      typeof v === "string"
        ? v.split(",").map((x) => (x.trim() ? Number(x) : NaN))
        : v,
    z.array(schema).length(3),
  );
const schemas = {
  brands: [
    Brand,
    z.strictObject({
      name,
      logo: url.optional(),
      website: url.optional(),
      country: name.optional(),
      description: notes.optional(),
    }),
  ],
  foundations: [
    Foundation,
    z.strictObject({
      name,
      brandId: id,
      formula: name,
      type: name,
      finish: name,
      coverage: name,
      size: name,
      pricePaise: amount,
      image: url.optional(),
    }),
  ],
  shades: [
    Shade,
    z.strictObject({
      foundationId: id,
      name,
      code: name,
      undertone: name,
      depth: name,
      protocol: z.enum(["unknown", "D65-2"]).optional(),
      rgb: triple(z.int().min(0).max(255)),
      lab: triple(z.number().min(-160).max(160)).refine(
        ([l]) => l >= 0 && l <= 100,
        "Lightness must be 0–100.",
      ),
      source: notes,
      verification,
    }),
  ],
  offers: [
    Offer,
    z.strictObject({
      shadeId: id,
      url: url.regex(amazonVariant),
      evidence: notes.optional(),
      variantConfirmed: z.boolean().optional(),
      asin: z
        .union([z.literal(""), z.string().regex(/^[A-Z0-9]{10}$/)])
        .optional(),
      pricePaise: amount.pipe(z.int().positive()),
      availability: z.enum(["in_stock", "out_of_stock", "unknown"]),
      checkedAt: z.iso.datetime().refine((v) => Date.parse(v) <= Date.now()),
      verification,
    }),
  ],
  mappings: [
    Mapping,
    z.strictObject({
      sourceShadeId: id,
      targetShadeId: id,
      deltaE: z
        .union([
          z.number(),
          z
            .string()
            .regex(/^\d+(\.\d+)?$/)
            .transform(Number),
        ])
        .pipe(z.number().min(0).max(200)),
      compatibility: name,
      source: notes,
      verification,
    }),
  ],
  feedback: [Feedback, z.strictObject({ status: z.enum(["new", "reviewed"]) })],
};
const normalize = (s) =>
  s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
async function prepare(kind, row, fields, actor) {
  if (row.name) row.key = normalize(row.name);
  if (kind === "foundations") {
    found(await Brand.exists({ _id: row.brandId }));
    row.key = JSON.stringify([row.name, row.formula, row.size].map(normalize));
  }
  if (kind === "shades") {
    found(await Foundation.exists({ _id: row.foundationId }));
    row.codeKey = normalize(row.code);
    if (!row.isNew && row.isModified()) {
      row.revision++;
      if (!fields.verification) row.verification = "pending";
      await Mapping.updateMany(
        { $or: [{ sourceShadeId: row.id }, { targetShadeId: row.id }] },
        { verification: "pending" },
      );
      await Offer.updateMany({ shadeId: row.id }, { verification: "pending" });
    }
  }
  if (kind === "offers") {
    const asin = row.url.split("/")[4];
    if (fields.asin && fields.asin !== asin) fail(400, "ASIN must match URL.");
    row.asin = asin;
    if (!row.isNew && row.isModified() && !fields.verification)
      row.verification = "pending";
    await reviewOffer(row, fields.variantConfirmed, actor);
  }
  if (kind === "mappings") {
    const [a, b] = [
      String(row.sourceShadeId),
      String(row.targetShadeId),
    ].sort();
    if (a === b) fail(400, "Choose two different shades.");
    row.sourceShadeId = a;
    row.targetShadeId = b;
    if (!row.isNew && row.isModified() && !fields.verification)
      row.verification = "pending";
    const shades = await Shade.find({ _id: { $in: [a, b] } }).sort({ _id: 1 });
    if (shades.length !== 2) fail(400, "Missing shade.");
    if (
      row.verification === "verified" &&
      shades.some((x) => x.verification !== "verified")
    )
      fail(400, "Verify both shades first.");
    row.revisions = shades.map((x) => x.revision);
  }
}
export function catalogue(api, identify) {
  offerRoutes(api);
  for (const [path, model, filter] of [
    ["brands", Brand, {}],
    ["foundations", Foundation, {}],
    ["shades", Shade, { verification: "verified" }],
  ]) {
    api.get("/" + path, async (req, res) =>
      list(
        req,
        res,
        model,
        path === "foundations" && req.query.brandId !== undefined
          ? { brandId: id.parse(req.query.brandId) }
          : filter,
      ),
    );
    api.get("/" + path + "/:id", async (req, res) =>
      send(
        res,
        found(await model.findOne({ ...filter, _id: id.parse(req.params.id) })),
      ),
    );
  }
  api.get("/foundations/:id/shades", (req, res) =>
    list(req, res, Shade, {
      foundationId: id.parse(req.params.id),
      verification: "verified",
    }),
  );
  api.use("/admin", identify, (req, res, next) => {
    if (req.user.role !== "admin") fail(403, "Administrator access required.");
    next();
  });
  for (const [kind, [model, schema]] of Object.entries(schemas)) {
    const paths =
      kind === "foundations"
        ? ["/admin/foundations", "/admin/products"]
        : ["/admin/" + kind];
    const detail = paths.map((p) => p + "/:id");
    api.get(paths, (req, res) => list(req, res, model));
    api.get(detail, async (req, res) =>
      send(res, found(await model.findById(id.parse(req.params.id)))),
    );
    async function save(req, res) {
      const key = req.params.id && id.parse(req.params.id);
      const fields = (key ? schema.partial() : schema).parse(req.body);
      if (!Object.keys(fields).length) fail(400, "Provide changes.");
      const row = await transaction(async () => {
        const doc = key ? found(await model.findById(key)) : new model();
        const { variantConfirmed, ...values } = fields;
        doc.set(values);
        await prepare(kind, doc, fields, req.user.id);
        await doc.save();
        await Audit.create({
          actor: req.user.id,
          operation: req.method,
          target: doc.id,
          resource: kind,
          revision: doc.__v,
        });
        return doc;
      });
      send(res, row, key ? 200 : 201);
    }
    if (kind !== "feedback") api.post(paths, save);
    api.put(detail, save);
    api.patch(detail, save);
  }
  for (const [kind, model] of [
    ["foundations", Foundation],
    ["shades", Shade],
  ]) {
    const path = "/users/saved/" + kind;
    const visible = kind === "shades" ? { verification: "verified" } : {};
    api.get(path, identify, (req, res) =>
      list(req, res, model, { ...visible, _id: { $in: req.user[kind] } }),
    );
    api
      .route(path + "/:id")
      .all(identify)
      .put(async (req, res) => {
        const key = id.parse(req.params.id);
        found(await model.exists({ ...visible, _id: key }));
        await User.updateOne(
          { _id: req.user.id },
          { $addToSet: { [kind]: key } },
        );
        res.sendStatus(204);
      })
      .delete(async (req, res) => {
        await User.updateOne(
          { _id: req.user.id },
          { $pull: { [kind]: id.parse(req.params.id) } },
        );
        res.sendStatus(204);
      });
  }
  api.post("/feedback", identify, async (req, res) => {
    const data = z
      .strictObject({
        foundationId: id,
        shadeId: id,
        rating: z.int().min(1).max(5),
        description: notes,
      })
      .parse(req.body);
    found(
      await Shade.exists({
        _id: data.shadeId,
        foundationId: data.foundationId,
        verification: "verified",
      }),
    );
    const feedback = await transaction(async () => {
      found(
        await User.findByIdAndUpdate(req.user.id, {
          $set: { updatedAt: new Date() },
        }),
      );
      return Feedback.create({ ...data, userId: req.user.id });
    });
    send(res, feedback, 201);
  });
  for (const [kind, model] of Object.entries(histories)) {
    const path = "/" + kind + "/history";
    api.get(path, identify, (req, res) =>
      list(req, res, model, { userId: req.user.id }),
    );
    api.delete(path + "/:id", identify, async (req, res) => {
      const userId = req.user.id,
        _id = id.parse(req.params.id);
      await transaction(async () => {
        found(await model.findOneAndDelete({ _id, userId }));
        if (kind === "analysis")
          await histories.recommendations.deleteMany({
            userId,
            analysisId: _id,
          });
      });
      res.sendStatus(204);
    });
  }
}
