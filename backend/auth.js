import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { randomBytes, createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Session, User, histories, Feedback, transaction } from "./models.js";
import { amount, name, fail, send } from "./shared.js";
const digest = (s) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(32).toString("hex");
const email = z.string().trim().toLowerCase().email().max(254);
const password = z
  .string()
  .min(8)
  .refine((s) => Buffer.byteLength(s) <= 72, "Use up to 72 bytes.");
const budget = amount.pipe(z.int().min(100).multipleOf(100));
const profile = z.strictObject({
  name,
  email,
  maxBudgetPaise: budget,
  keepHistory: z.boolean().optional(),
});
const anonHash = await bcrypt.hash(token(), 12);
const day = 86400000;
export function auth(api, secret, secure, forgetUser) {
  if (!secret || Buffer.byteLength(secret) < 32)
    throw Error("Set a random JWT_SECRET of at least 32 bytes");
  const options = { httpOnly: true, secure, sameSite: "strict", path: "/api" };
  function issue(res, session, refresh) {
    const access = jwt.sign({ sid: String(session.id) }, secret, {
      subject: String(session.userId),
      expiresIn: "15m",
      algorithm: "HS256",
    });
    res.cookie("access", access, { ...options, maxAge: 900000 });
    res.cookie("refresh", refresh, {
      ...options,
      maxAge: session.expiresAt.getTime() - Date.now(),
    });
  }
  function clear(res) {
    for (const key of ["access", "refresh"]) res.clearCookie(key, options);
  }
  function readAccess(req) {
    try {
      return jwt.verify(req.cookies.access, secret, { algorithms: ["HS256"] });
    } catch {
      return null;
    }
  }
  async function identify(req, res, next) {
    const claims = readAccess(req);
    if (
      claims &&
      (await Session.exists({
        _id: claims.sid,
        userId: claims.sub,
        expiresAt: { $gt: new Date() },
      }))
    )
      req.user = await User.findById(claims.sub);
    if (!req.user) fail(401, "Sign in to continue.");
    req.sessionId = claims.sid;
    next();
  }
  const limit = rateLimit({
    windowMs: 900000,
    limit: 20,
    handler: () => fail(429, "Try again later."),
  });
  for (const mode of ["register", "login"]) {
    api.post("/auth/" + mode, limit, async (req, res) => {
      const register = mode === "register";
      const { password: plain, ...fields } = (
        register
          ? profile.extend({ password })
          : z.strictObject({ email, password })
      ).parse(req.body);
      let user;
      if (register)
        user = new User({
          ...fields,
          passwordHash: await bcrypt.hash(plain, 12),
        });
      else {
        user = await User.findOne({ email: fields.email }).select(
          "+passwordHash",
        );
        if (
          !(await bcrypt.compare(plain, user?.passwordHash || anonHash)) ||
          !user
        )
          fail(401, "Incorrect email or password.");
      }
      const refresh = token();
      const session = await transaction(async () => {
        if (register) await user.save();
        else if (
          !(await User.findOneAndUpdate(
            { _id: user.id, role: user.role },
            { $set: { updatedAt: new Date() } },
          ))
        )
          fail(401, "Sign in again.");
        return Session.create({
          userId: user.id,
          digest: digest(refresh),
          expiresAt: new Date(Date.now() + 7 * day),
        });
      });
      issue(res, session, refresh);
      send(res, user, register ? 201 : 200);
    });
  }
  api.post("/auth/refresh", async (req, res) => {
    const fresh = token();
    const session = await Session.findOneAndUpdate(
      {
        digest: digest(req.cookies.refresh || ""),
        expiresAt: { $gt: new Date() },
      },
      { digest: digest(fresh) },
      { returnDocument: "after" },
    );
    if (!session) fail(401, "Sign in again.");
    issue(res, session, fresh);
    res.sendStatus(204);
  });
  api.post("/auth/logout", async (req, res) => {
    const claims = readAccess(req);
    const filters = [{ digest: digest(req.cookies.refresh || "") }];
    if (claims) filters.push({ _id: claims.sid, userId: claims.sub });
    const revoked = await Session.find({ $or: filters }).select("userId");
    await Session.deleteMany({ _id: { $in: revoked.map((r) => r.id) } });
    for (const session of revoked)
      forgetUser(String(session.userId), session.id);
    clear(res);
    res.sendStatus(204);
  });
  api.get(
    "/auth/session",
    (req, res, next) => {
      if (!req.cookies.access && !req.cookies.refresh) return send(res, null);
      return identify(req, res, next);
    },
    (req, res) => send(res, req.user),
  );
  api.get(["/auth/me", "/users/profile"], identify, (req, res) =>
    send(res, req.user),
  );
  api.put(["/users/profile", "/users/budget"], identify, async (req, res) => {
    const schema = req.path.endsWith("budget")
      ? profile.pick({ maxBudgetPaise: true })
      : profile.partial();
    const fields = schema.parse(req.body);
    req.user.set(fields);
    send(res, await req.user.save());
  });
  api.delete("/users/profile", identify, async (req, res) => {
    const userId = req.user.id;
    await transaction(async () => {
      await User.deleteOne({ _id: userId });
      for (const model of [Session, Feedback, ...Object.values(histories)])
        await model.deleteMany({ userId });
    });
    forgetUser(userId);
    clear(res);
    res.sendStatus(204);
  });
  return identify;
}
