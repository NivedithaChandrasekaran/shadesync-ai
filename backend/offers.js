import { comparable, localReferences } from "./visibility.js";
import { Brand, Foundation, Offer, Shade } from "./models.js";
import { fail, found, id, send } from "./shared.js";

export const amazonVariant =
  /^https:\/\/(?:www\.)?amazon\.in\/dp\/([A-Z0-9]{10})\/?$/;
const day = 86400000;

// The review is valid only for this catalogue variant and this checked offer.
export function snapshot(offer, shade, line, brand) {
  return JSON.stringify([
    String(shade._id),
    shade.revision,
    shade.name,
    shade.code,
    String(line._id),
    line.name,
    line.formula,
    line.size,
    String(brand._id),
    brand.name,
    offer.asin,
    offer.url,
    offer.pricePaise,
    offer.availability,
    offer.checkedAt?.getTime(),
  ]);
}
export async function reviewOffer(row, confirmed, actor) {
  const asin = amazonVariant.exec(row.url)?.[1];
  if (!asin || row.asin !== asin)
    fail(400, "ASIN must match the Amazon India product URL.");
  const shade = found(await Shade.findById(row.shadeId));
  row.reviewSnapshot = undefined;
  row.reviewedBy = undefined;
  if (row.verification !== "verified") return;
  if (!confirmed || !row.evidence?.trim())
    fail(
      400,
      "Confirm the exact shade and size and record the listing evidence.",
    );
  if (shade.verification !== "verified" || shade.protocol !== "D65-2")
    fail(400, "Verify the shade and its D65 measurement first.");
  if (
    !row.checkedAt ||
    row.checkedAt.getTime() > Date.now() ||
    Date.now() - row.checkedAt.getTime() > day
  )
    fail(400, "Check this listing again before verification.");
  const product = found(await Foundation.findById(shade.foundationId));
  const brand = found(await Brand.findById(product.brandId));
  row.reviewSnapshot = snapshot(row, shade, product, brand);
  row.reviewedBy = actor;
}

function state(offer, shade, line, brand, now) {
  if (
    !offer ||
    offer.verification !== "verified" ||
    !offer.reviewedBy ||
    !offer.evidence?.trim() ||
    !shade ||
    shade.verification !== "verified" ||
    shade.protocol !== "D65-2" ||
    !line ||
    !brand ||
    !offer.asin ||
    amazonVariant.exec(offer.url)?.[1] !== offer.asin ||
    !Number.isSafeInteger(offer.pricePaise) ||
    offer.pricePaise <= 0 ||
    offer.reviewSnapshot !== snapshot(offer, shade, line, brand)
  )
    return "unverified";
  const age = now - offer.checkedAt?.getTime();
  if (!Number.isFinite(age) || age < 0 || age > day) return "stale";
  if (offer.availability === "out_of_stock") return "out_of_stock";
  return offer.availability === "in_stock" ? "available" : "unknown";
}

export async function resolveOffers(shades, lines, brands) {
  const byId = new Map(shades.map((s) => [String(s._id), s]));
  const offers = await Offer.find({
    shadeId: { $in: shades.map((s) => s._id) },
  }).sort({ pricePaise: 1, checkedAt: -1, _id: 1 });
  const priority = [
    "available",
    "out_of_stock",
    "unknown",
    "stale",
    "unverified",
  ];
  const choices = new Map();
  const now = Date.now();
  for (const offer of offers) {
    const key = String(offer.shadeId);
    const shade = byId.get(key),
      line = lines.get(String(shade.foundationId));
    const status = state(
      offer,
      shade,
      line,
      brands.get(String(line?.brandId)),
      now,
    );
    const old = choices.get(key);
    if (old && priority.indexOf(old.offerStatus) <= priority.indexOf(status))
      continue;
    choices.set(key, {
      offerStatus: status,
      checkedAt: status === "unverified" ? undefined : offer.checkedAt,
      ...(status === "available"
        ? {
            pricePaise: offer.pricePaise,
            offerId: offer.id,
            offerVersion: offer.__v,
            canBuy: true,
          }
        : {}),
    });
  }
  return choices;
}
export function offerRoutes(api) {
  api.get("/shades/:id/offer", async (req, res) => {
    const shade = found(
      await Shade.findOne({
        _id: id.parse(req.params.id),
        ...comparable,
      }),
    );
    const product = found(await Foundation.findById(shade.foundationId));
    const brand = found(await Brand.findById(product.brandId));
    const offers = localReferences
      ? new Map()
      : await resolveOffers(
          [shade],
          new Map([[product.id, product]]),
          new Map([[brand.id, brand]]),
        );
    send(res, {
      shadeId: shade.id,
      foundationId: product.id,
      size: product.size,
      canBuy: false,
      offerStatus: localReferences ? "reference" : "unverified",
      ...offers.get(shade.id),
    });
  });
  api.get("/offers/:id/buy", async (req, res) => {
    const offer = found(await Offer.findById(id.parse(req.params.id)));
    const shade = await Shade.findById(offer.shadeId);
    const line = shade && (await Foundation.findById(shade.foundationId));
    const brand = line && (await Brand.findById(line.brandId));
    if (
      state(offer, shade, line, brand, Date.now()) !== "available" ||
      req.query.v !== String(offer.__v)
    ) {
      return res
        .status(409)
        .type("text/plain")
        .send(
          "This listing has changed or needs verification. Return to ShadeSync and refresh your recommendations.",
        );
    }
    res.set("Referrer-Policy", "no-referrer");
    res.redirect(302, "https://www.amazon.in/dp/" + offer.asin);
  });
}
