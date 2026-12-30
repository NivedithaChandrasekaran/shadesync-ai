// Synthetic prices in the disposable smoke-test database only. Never follow these links.
import { Offer } from "./models.js";
import { snapshot } from "./offers.js";
export async function fixtureOffer(
  brand,
  product,
  shade,
  pricePaise,
  index,
  stale = false,
) {
  const asin = "T" + String(index).padStart(9, "0");
  const offer = new Offer({
    shadeId: shade.id,
    availability: "in_stock",
    verification: "verified",
    pricePaise,
    checkedAt: new Date(Date.now() - (stale ? 90000000 : 0)),
    asin,
    url: "https://www.amazon.in/dp/" + asin,
    evidence: "Synthetic smoke-test listing",
    reviewedBy: brand.id,
  });
  offer.reviewSnapshot = snapshot(offer, shade, product, brand);
  return offer.save();
}
