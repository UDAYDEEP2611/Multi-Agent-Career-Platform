const mongoose = require("mongoose");
require("../../models/userModels");
const { userModelCollections, schemaOf, userDbName, listUserIds } = require("../../utils/userDatabase");
const { treeOf, walk } = require("../../models/plugins/encrypted");
const { encryptValue, decryptValue, isEncrypted, usesOldKey } = require("./fieldCrypto");

// Rewrites a user's private data so every encrypted field is encrypted with
// the current key: data saved before encryption, or with a key now in
// DATA_ENCRYPTION_OLD_KEYS (npm run encrypt-data). Safe to run again; values
// already right are left alone.

const asBuffer = (value) => (value && value._bsontype === "Binary" ? Buffer.from(value.buffer) : value);

async function encryptUserData(userId) {
  const db = mongoose.connection.client.db(userDbName(userId));
  const counts = {};

  for (const { model, collection } of userModelCollections()) {
    const tree = treeOf(schemaOf(model));
    if (!tree) continue;

    let changed = 0;
    for await (const doc of db.collection(collection).find()) {
      let stale = false;
      const refresh = (value) => {
        const raw = asBuffer(value);
        if (raw === null || raw === undefined || raw === "") return value;
        if (isEncrypted(raw) && !usesOldKey(raw)) return value;
        stale = true;
        return encryptValue(userId, decryptValue(userId, raw));
      };

      walk(doc, tree, refresh);
      if (!stale) continue;

      // Each top-level field that holds encrypted values, written whole
      const $set = Object.fromEntries(Object.keys(tree).filter((key) => doc[key] !== undefined).map((key) => [key, doc[key]]));
      // Only if nobody saved it meanwhile (the app keeps updatedAt current);
      // a record skipped now is done on the next run
      const filter = doc.updatedAt ? { _id: doc._id, updatedAt: doc.updatedAt } : { _id: doc._id };
      const { modifiedCount } = await db.collection(collection).updateOne(filter, { $set });
      if (modifiedCount) changed++;
    }
    if (changed) counts[model] = changed;
  }

  return counts;
}

async function encryptAllUserData(log = () => {}) {
  const totals = {};
  for (const userId of await listUserIds()) {
    const counts = await encryptUserData(userId);
    if (Object.keys(counts).length) log(userId, counts);
    for (const [model, count] of Object.entries(counts)) totals[model] = (totals[model] || 0) + count;
  }
  return totals;
}

module.exports = { encryptUserData, encryptAllUserData };
