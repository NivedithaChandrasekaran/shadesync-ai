import { z } from "zod";
export const id = z.string().regex(/^[a-f0-9]{24}$/);
export const name = z.string().trim().min(1).max(120);
export const amount = z
  .union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
  .pipe(z.int().min(0).max(100000000));
export const fail = (status, message) => {
  throw Object.assign(Error(message), { httpStatus: status });
};
export function found(item) {
  if (!item) fail(404, "Record not found.");
  return item;
}
export const send = (res, data, status = 200) =>
  res.status(status).json({ data });
export async function list(req, res, model, filter = {}) {
  const { page, limit } = z
    .object({
      page: z.coerce.number().int().min(1).max(10000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(100),
    })
    .parse(req.query);
  const data = await model
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit + 1);
  res.json({
    data: data.slice(0, limit),
    meta: { page, hasMore: data.length > limit },
  });
}
