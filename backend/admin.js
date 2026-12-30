import mongoose from "mongoose";
import { connect, User, Session, transaction } from "./models.js";
// Only a trusted database operator can grant privileges. Check the account ID out of band.
try {
  const [id, email] = process.argv.slice(2);
  if (!mongoose.isObjectIdOrHexString(id) || !email) throw Error();
  await connect(process.env.MONGODB_URI);
  await transaction(async () => {
    const user = await User.findOneAndUpdate(
      { _id: id, email: email.toLowerCase() },
      { role: "admin" },
    );
    if (!user) throw Error();
    await Session.deleteMany({ userId: id });
  });
  console.log("Admin enabled. Sign in again.");
} catch {
  console.error(
    "Check MONGODB_URI and supply the verified account ID and email.",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
