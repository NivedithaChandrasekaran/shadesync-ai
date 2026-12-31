import mongoose from "mongoose";
const { Schema } = mongoose,
  oid = Schema.Types.ObjectId;
mongoose.set("transactionAsyncLocalStorage", true);
const required = (type) => ({ type, required: true });
const str = required(String),
  ref = required(oid),
  money = { type: Number, min: 0, validate: Number.isSafeInteger };
function model(name, fields, indexes = []) {
  const schema = new Schema(fields, {
    timestamps: true,
    strict: "throw",
    optimisticConcurrency: true,
    toJSON: {
      transform(_, o) {
        o.id = String(o._id);
        for (const k of [
          "_id",
          "__v",
          "passwordHash",
          "key",
          "codeKey",
          "digest",
          "png",
          "reviewSnapshot",
        ])
          delete o[k];
        return o;
      },
    },
  });
  for (const fields of indexes) schema.index(fields, { unique: true });
  return mongoose.model(name, schema);
}
export const User = model("User", {
  name: str,
  email: { ...str, unique: true },
  passwordHash: { ...str, select: false },
  role: { type: String, enum: ["admin", "user"], default: "user" },
  maxBudgetPaise: money,
  keepHistory: { type: Boolean, default: false },
  foundations: [oid],
  shades: [oid],
});
export const Session = model("Session", {
  userId: { ...ref, index: true },
  digest: { ...str, unique: true },
  expiresAt: { type: Date, expires: 0, required: true },
});
const review = {
  type: String,
  enum: ["pending", "verified", "rejected"],
  default: "pending",
};
export const Brand = model("Brand", {
  developmentOnly: Boolean,
  name: str,
  key: { ...str, unique: true },
  logo: String,
  description: String,
  country: String,
  website: String,
});
export const Foundation = model(
  "Foundation",
  {
    brandId: ref,
    name: str,
    key: str,
    formula: str,
    type: str,
    finish: str,
    coverage: str,
    size: str,
    pricePaise: money,
    image: String,
  },
  [{ brandId: 1, key: 1 }],
);
export const Shade = model(
  "Shade",
  {
    foundationId: ref,
    name: str,
    code: str,
    key: str,
    codeKey: str,
    undertone: str,
    depth: str,
    rgb: [Number],
    protocol: {
      type: String,
      enum: ["unknown", "D65-2", "sRGB"],
      default: "unknown",
    },
    lab: [Number],
    source: str,
    verification: { ...review, enum: [...review.enum, "reference"] },
    revision: { type: Number, default: 1 },
  },
  [
    { foundationId: 1, key: 1 },
    { foundationId: 1, codeKey: 1 },
  ],
);
export const Mapping = model(
  "Mapping",
  {
    sourceShadeId: ref,
    targetShadeId: ref,
    deltaE: { type: Number, min: 0 },
    compatibility: str,
    source: str,
    verification: review,
    revisions: [Number],
  },
  [{ sourceShadeId: 1, targetShadeId: 1 }],
);
export const Offer = model(
  "Offer",
  {
    shadeId: ref,
    url: str,
    asin: str,
    evidence: String,
    reviewedBy: oid,
    reviewSnapshot: String,
    pricePaise: money,
    availability: {
      type: String,
      enum: ["in_stock", "out_of_stock", "unknown"],
    },
    checkedAt: Date,
    verification: review,
  },
  [{ shadeId: 1, asin: 1 }],
);
Offer.schema.index(
  { asin: 1 },
  {
    unique: true,
    partialFilterExpression: {
      verification: "verified",
      reviewedBy: { $exists: true },
    },
  },
);
export const Feedback = model("Feedback", {
  userId: { ...ref, index: true },
  foundationId: ref,
  shadeId: ref,
  rating: { type: Number, min: 1, max: 5 },
  description: str,
  status: { type: String, enum: ["new", "reviewed"], default: "new" },
});
export const Audit = model("AdminAudit", {
  actor: ref,
  operation: str,
  target: ref,
  resource: str,
  revision: Number,
});
function history(name, fields) {
  const m = model(name, { userId: ref, ...fields });
  m.schema.index({ userId: 1, createdAt: -1 });
  return m;
}
export const histories = {
  analysis: history("AnalysisHistory", {
    lab: [Number],
    depth: str,
    undertone: str,
    confidence: { type: Number, min: 0, max: 1 },
    confidenceBand: String,
    spread: Number,
    regions: [String],
    modelVersion: str,
  }),
  recommendations: history("RecommendationRun", {
    analysisId: oid,
    sourceShadeId: oid,
    includeSourceBrand: Boolean,
    maxBudgetPaise: money,
    ranked: [{ shadeId: ref, deltaE: Number, pricePaise: money }],
    algorithmVersion: str,
  }),
  tryon: history("SavedTryOn", {
    png: { type: Buffer, required: true, select: false },
    name: str,
    coverage: {
      type: String,
      enum: ["light", "medium", "full"],
      required: true,
    },
    shadeId: ref,
    consentedAt: required(Date),
    rendererVersion: str,
  }),
};
export async function connect(uri) {
  if (!uri) throw Error("Set MONGODB_URI");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== "isdbgrid")
    throw Error("Replica set required");
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}
export const transaction = (fn) => mongoose.connection.transaction(fn);

export async function checkProductionCatalogue() {
  if (
    (await Brand.exists({ developmentOnly: true })) ||
    (await Shade.exists({ verification: "reference" }))
  )
    throw Error("Development catalogue detected");
}
