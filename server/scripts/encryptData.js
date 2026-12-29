require("dotenv").config();
const mongoose = require("mongoose");
const { encryptAllUserData } = require("../services/security/encryptExisting");
const { keyRing } = require("../services/security/fieldCrypto");

// npm run encrypt-data
// Encrypts the private data saved before encryption was turned on, and
// rewrites data made with an older key after DATA_ENCRYPTION_KEY changed
// (keep the old key in DATA_ENCRYPTION_OLD_KEYS until this has run).

(async () => {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  console.log(`Encrypting with key ${keyRing().currentId}`);
  await mongoose.connect(process.env.MONGODB_URI);
  const totals = await encryptAllUserData((userId, counts) => console.log(`  ${userId}: ${JSON.stringify(counts)}`));
  console.log(Object.keys(totals).length ? `Done: ${JSON.stringify(totals)}` : "Done: everything was already encrypted with the current key");
  await mongoose.disconnect();
})().catch(async (error) => {
  console.error("Encrypting failed:", error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
