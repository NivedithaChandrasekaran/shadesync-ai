import { Brand, Foundation, Shade, transaction } from "./models.js";
import { localReferences } from "./visibility.js";
import swatches from "./swatches.json" with { type: "json" };

export async function seedLocalCatalogue() {
  if (!localReferences || Brand.db.name !== "shadesync_local")
    throw Error("Local swatches require the dedicated development database");
  await transaction(async () => {
    for (const { brand, name, source, shades } of swatches) {
      const maker = await Brand.findOneAndUpdate(
        { key: brand.toLowerCase(), developmentOnly: true },
        { $setOnInsert: { name: brand, description: "Digital swatch" } },
        { upsert: true, returnDocument: "after" },
      );
      const line = await Foundation.findOneAndUpdate(
        { brandId: maker.id, key: name.toLowerCase() },
        {
          $setOnInsert: {
            name,
            formula: "Unknown",
            type: "Foundation",
            finish: "Unknown",
            coverage: "Unknown",
            size: "Size unknown",
          },
        },
        { upsert: true, returnDocument: "after" },
      );
      await Shade.bulkWrite(
        shades.map(([label, rgb, lab]) => {
          const key = label.toLowerCase();
          return {
            updateOne: {
              filter: { foundationId: line._id, key },
              update: {
                $setOnInsert: {
                  name: label,
                  codeKey: key,
                  code: "#" + Buffer.from(rgb).toString("hex").toUpperCase(),
                  rgb,
                  lab,
                  source,
                  protocol: "sRGB",
                  verification: "reference",
                  depth: "Unknown",
                  undertone: "Unknown",
                  revision: 1,
                },
              },
              upsert: true,
            },
          };
        }),
      );
    }
  });
}
