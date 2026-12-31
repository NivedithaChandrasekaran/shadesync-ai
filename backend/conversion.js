import { visibleShade } from "./visibility.js";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { Shade, Foundation, Brand, histories } from "./models.js";
import { comparable, rank, saveHistory } from "./ranking.js";
import { amount, fail, found, id, send } from "./shared.js";

const budget = amount.pipe(z.int().min(100).multipleOf(100));
const conversion = z.strictObject({
  sourceShadeId: id,
  maxBudgetPaise: budget,
  includeSourceBrand: z.boolean().default(false),
});
const query = z.strictObject({
  maxBudgetPaise: budget.optional(),
  includeSourceBrand: z.enum(["true", "false"]).optional(),
});
async function convert(
  { sourceShadeId, maxBudgetPaise, includeSourceBrand },
  call,
) {
  const shade = found(
    await Shade.findOne({ _id: sourceShadeId, ...visibleShade }),
  );
  if (shade.protocol !== comparable.protocol)
    fail(
      422,
      "This shade needs a verified D65 measurement. Choose another shade.",
    );
  const product = found(await Foundation.findById(shade.foundationId));
  const brand = found(await Brand.findById(product.brandId));
  const label = [brand.name, product.name, shade.name + " " + shade.code].join(
    " · ",
  );
  return rank(shade, maxBudgetPaise, call, {
    shade,
    product,
    label,
    includeSourceBrand,
  });
}
export function conversionRoutes(api, optional, call) {
  const limit = rateLimit({
    windowMs: 60000,
    limit: 30,
    handler: () => fail(429, "Wait a minute before comparing more shades."),
  });
  api.post(
    ["/shades/convert", "/recommendations"],
    limit,
    optional,
    async (req, res) => {
      const input = conversion.parse(req.body);
      const result = await convert(input, call);
      if (!res.destroyed)
        await saveHistory(req.user, input.maxBudgetPaise, result);
      send(res, result);
    },
  );
  api.get("/recommendations/budget", limit, optional, async (req, res) => {
    if (!req.user) fail(401, "Sign in to refresh your saved recommendations.");
    const { runId, maxBudgetPaise } = z
      .strictObject({ runId: id.optional(), maxBudgetPaise: budget.optional() })
      .parse(req.query);
    const userId = req.user.id;
    const run = found(
      await histories.recommendations
        .findOne({ userId, ...(runId ? { _id: runId } : {}) })
        .sort({ createdAt: -1 }),
    );
    const cap = maxBudgetPaise ?? req.user.maxBudgetPaise ?? run.maxBudgetPaise;
    if (run.sourceShadeId) {
      return send(
        res,
        await convert(
          {
            sourceShadeId: run.sourceShadeId,
            maxBudgetPaise: cap,
            includeSourceBrand: !!run.includeSourceBrand,
          },
          call,
        ),
      );
    }
    const record = found(
      await histories.analysis.findOne({ _id: run.analysisId, userId }),
    );
    const { lab, depth, undertone } = record;
    const result = await rank({ lab, depth, undertone }, cap, call);
    delete result.analysis;
    result.savedEstimate = { depth, undertone };
    send(res, result);
  });
  api.get("/shades/matches/:shadeId", limit, optional, async (req, res) => {
    const options = query.parse(req.query);
    const maxBudgetPaise = options.maxBudgetPaise ?? req.user?.maxBudgetPaise;
    if (!maxBudgetPaise) fail(400, "Enter a maximum budget to compare shades.");
    send(
      res,
      await convert(
        {
          sourceShadeId: id.parse(req.params.shadeId),
          maxBudgetPaise,
          includeSourceBrand: options.includeSourceBrand === "true",
        },
        call,
      ),
    );
  });
}
