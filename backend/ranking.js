import { comparable, localReferences } from "./visibility.js";
import { resolveOffers } from "./offers.js";
import { z } from "zod";
import {
  Brand,
  Foundation,
  Shade,
  Mapping,
  histories,
  User,
  transaction,
} from "./models.js";
import { fail } from "./shared.js";

async function evidenceFor(source) {
  const pairs = await Mapping.find({
    verification: "verified",
    $or: [{ sourceShadeId: source.id }, { targetShadeId: source.id }],
  }).lean();
  const lookup = new Map();
  for (const pair of pairs) {
    const forward = String(pair.sourceShadeId) === source.id;
    const [from, to] = forward ? [0, 1] : [1, 0];
    if (pair.revisions?.[from] !== source.revision) continue;
    const other = String(forward ? pair.targetShadeId : pair.sourceShadeId);
    lookup.set(other, { revision: pair.revisions[to], distance: pair.deltaE });
  }
  return lookup;
}
function evidence(pair, shade, distance) {
  if (!pair || pair.revision !== shade.revision) return "calculated";
  // Allow for stored distances rounded to one decimal place.
  return Math.abs(pair.distance - distance) <= 0.050001
    ? "reviewed"
    : "conflict";
}
export { comparable };
export async function rank(analysis, budget, call, source = null) {
  const pairs = source ? await evidenceFor(source.shade) : new Map();
  const excluded =
    source && !source.includeSourceBrand
      ? await Foundation.find({ brandId: source.product.brandId }).distinct(
          "_id",
        )
      : [];
  const shades = await Shade.find({
    ...comparable,
    ...(source
      ? { _id: { $ne: source.shade._id }, foundationId: { $nin: excluded } }
      : {}),
  }).lean();
  const result = {
    referenceOnly: localReferences,
    maxBudgetPaise: budget,
    bestShadeMatch: null,
    bestBudgetMatch: null,
    unavailable: [],
    ...(source
      ? {
          source: source.label,
          includeSourceBrand: source.includeSourceBrand,
          sourceShadeId: source.shade.id,
          sourceRgb: source.shade.rgb,
        }
      : { analysis }),
    withinBudget: [],
    outsideBudget: [],
    unknownPrice: [],
  };
  if (!shades.length) return result;
  const products = await Foundation.find({
    _id: { $in: shades.map((s) => s.foundationId) },
  });
  const brands = await Brand.find({
    _id: { $in: products.map((p) => p.brandId) },
  });
  const lines = new Map(products.map((p) => [p.id, p]));
  const names = new Map(brands.map((b) => [b.id, b]));
  const prices = localReferences
    ? new Map()
    : await resolveOffers(shades, lines, names);
  const rows = [];
  for (let i = 0; i < shades.length; i += 1000) {
    const batch = shades.slice(i, i + 1000);
    const ds = await call(
      "distances",
      JSON.stringify({
        target: analysis.lab,
        swatches: batch.map((s) => s.lab),
      }),
      "application/json",
    );
    if (
      !z.array(z.number().nonnegative()).length(batch.length).safeParse(ds)
        .success
    )
      fail(503, "Colour comparison failed. Please try again.");
    batch.forEach((s, j) => {
      const product = lines.get(String(s.foundationId));
      if (!product) return;
      const brandId = String(product.brandId),
        brand = names.get(brandId)?.name,
        shadeId = String(s._id);
      if (!brand) return;
      const offer = prices.get(shadeId);
      const tone =
        analysis.undertone !== "Uncertain" &&
        s.undertone.toLowerCase() === analysis.undertone.toLowerCase();
      const depth = s.depth.toLowerCase() === analysis.depth.toLowerCase();
      const mapping = source
        ? evidence(pairs.get(shadeId), s, ds[j])
        : undefined;
      rows.push({
        mapping,
        rgb: s.rgb,
        ...(source ? { compatibilityScore: Number(tone) + Number(depth) } : {}),
        shadeId,
        brandId,
        brand,
        foundationId: product.id,
        foundation: product.name,
        type: product.type,
        finish: product.finish,
        size: product.size,
        image: product.image,
        name: s.name,
        code: s.code,
        undertone: s.undertone,
        depth: s.depth,
        deltaE: ds[j],
        tone,
        depthMatch: depth,
        compatibility: source
          ? [
              tone ? "Same undertone" : "Different undertone",
              depth ? "same depth" : "different depth",
            ].join(", ")
          : tone
            ? "Same estimated undertone"
            : "Compare with a swatch",
        pricePaise: offer?.pricePaise ?? null,
        canBuy: false,
        offerStatus: "unverified",
        ...offer,
        overBudgetPaise: Math.max(0, (offer?.pricePaise ?? 0) - budget),
      });
    });
  }
  rows.sort(
    (a, b) =>
      a.deltaE - b.deltaE ||
      Number(b.mapping === "reviewed") - Number(a.mapping === "reviewed") ||
      b.tone - a.tone ||
      b.depthMatch - a.depthMatch ||
      (a.pricePaise ?? Infinity) - (b.pricePaise ?? Infinity) ||
      a.shadeId.localeCompare(b.shadeId),
  );
  rows.forEach((row, i) => {
    row.rank = i + 1;
    row.deltaE = Number(row.deltaE.toFixed(2));
    result[
      row.offerStatus === "out_of_stock"
        ? "unavailable"
        : row.pricePaise == null
          ? "unknownPrice"
          : row.pricePaise <= budget
            ? "withinBudget"
            : "outsideBudget"
    ].push(row);
  });
  const [closest] = result.withinBudget;
  if (closest) {
    const lowest = result.withinBudget.reduce((best, row) =>
      row.pricePaise < best.pricePaise ? row : best,
    );
    result.bestShadeMatch = closest.shadeId;
    result.bestBudgetMatch = lowest.shadeId;
    result.savingsPaise = closest.pricePaise - lowest.pricePaise;
    result.extraDeltaE = Number((lowest.deltaE - closest.deltaE).toFixed(2));
  }
  return result;
}

export async function saveHistory(user, budget, result) {
  if (!user?.keepHistory) return;
  await transaction(async () => {
    if (
      !(await User.findOneAndUpdate(
        { _id: user.id, keepHistory: true },
        { $set: { updatedAt: new Date() } },
      ))
    )
      return;
    let record;
    if (result.analysis) {
      const {
        lab,
        depth,
        undertone,
        modelVersion,
        confidence,
        spread,
        regions,
      } = result.analysis;
      record = await histories.analysis.create({
        userId: user.id,
        lab,
        depth,
        undertone,
        modelVersion,
        confidenceBand: confidence,
        spread,
        regions,
      });
    }
    const ranked = [
      ...result.withinBudget,
      ...result.outsideBudget,
      ...result.unknownPrice,
      ...result.unavailable,
    ]
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 30)
      .map(({ shadeId, deltaE, pricePaise }) => ({
        shadeId,
        deltaE,
        pricePaise: pricePaise ?? undefined,
      }));
    await histories.recommendations.create({
      userId: user.id,
      analysisId: record?.id,
      sourceShadeId: result.sourceShadeId,
      includeSourceBrand: result.includeSourceBrand,
      maxBudgetPaise: budget,
      ranked,
      algorithmVersion: result.sourceShadeId
        ? "conversion-de00-v1"
        : "d65-de00-v1",
    });
  });
}
