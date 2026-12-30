import { createApp } from "./app.js";
import { connect, checkProductionCatalogue } from "./models.js";
import mongoose from "mongoose";
try {
  const app = createApp({
    origin: process.env.APP_ORIGIN,
    secret: process.env.JWT_SECRET,
    visionToken: process.env.VISION_TOKEN,
    visionPort: Number(process.env.VISION_PORT || 8010),
    production: process.env.NODE_ENV === "production",
  });
  await connect(process.env.MONGODB_URI);
  if (process.env.NODE_ENV === "production") await checkProductionCatalogue();
  const server = app.listen(Number(process.env.PORT || 4000), "127.0.0.1", () =>
    console.log("ShadeSync API listening on loopback"),
  );
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => server.close(() => mongoose.disconnect()));
} catch {
  console.error(
    "Check APP_ORIGIN, JWT_SECRET and MongoDB replica set connectivity. Production requires a catalogue without test records.",
  );
  await mongoose.disconnect();
  process.exitCode = 1;
}
