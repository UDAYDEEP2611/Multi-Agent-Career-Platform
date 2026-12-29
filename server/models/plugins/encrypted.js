const mongoose = require("mongoose");
const { encryptValue, decryptValue } = require("../../services/security/fieldCrypto");
const { userIdOfDbName } = require("../../utils/userDatabase");

// Encrypts some of a user model's fields in the database
// (services/security/fieldCrypto.js: AES-256-GCM, the user's own key).
//
//   schema.plugin(encrypted, { paths: ["notes", "contact.email", "messages.text"] })
//
// Paths go through arrays of subdocuments ("messages.text" is every
// message's text). A list of strings is encrypted item by item; any other
// field (text, an object, a file) as one value.
//
// Everything that goes through Mongoose is covered: documents are
// encrypted when saved (after validation, so limits apply to the real
// text) and decrypted when loaded, update queries have their values
// encrypted, and .lean() results are decrypted. Code using these models
// sees plain values. What the database can't do with encrypted fields:
// search, sort or filter on them (filtering on one throws), or update part
// of an encrypted object.
//
// The key comes from the database the model belongs to, so the right user's
// key is used inside a request, in the admin console and in scripts alike.

const READS = ["find", "findOne", "findOneAndUpdate", "findOneAndDelete", "findOneAndReplace"];
const WRITES = ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"];
const FILTERED = [...new Set([...READS, ...WRITES, "countDocuments", "deleteOne", "deleteMany", "distinct"])];

// Operators that can't work on an encrypted value
const UNSUPPORTED = ["$inc", "$mul", "$min", "$max", "$pull", "$pullAll", "$rename", "$bit", "$currentDate", "$pop"];

// { contact: { children: { email: { leaf, each } } } }
function buildTree(schema, paths) {
  const tree = {};
  for (const path of paths) {
    const parts = path.split(".");
    let node = tree;
    parts.forEach((part, index) => {
      if (index === parts.length - 1) {
        const type = schema.path(path);
        node[part] = { leaf: true, each: type?.instance === "Array" && !type.schema };
      } else {
        node[part] ||= { children: {} };
        node = node[part].children;
      }
    });
  }
  return tree;
}

const leafValue = (leaf, value, fn) => (leaf.each && Array.isArray(value) ? value.map(fn) : fn(value));

// Changes the encrypted fields of a plain object in place
function walk(target, tree, fn) {
  if (!target || typeof target !== "object") return;
  if (Array.isArray(target)) return target.forEach((item) => walk(item, tree, fn));

  for (const [key, node] of Object.entries(tree)) {
    const value = target[key];
    if (value === undefined || value === null) continue;
    if (node.leaf) target[key] = leafValue(node, value, fn);
    else walk(value, node.children, fn);
  }
}

// The encrypted-field node a dotted path ("messages.3.text") reaches:
// { node, rest } where rest says whether the path goes on inside a leaf
function locate(tree, path) {
  const parts = path.split(".").filter((part) => !/^\d+$/.test(part) && !part.startsWith("$"));
  let children = tree;
  for (let index = 0; index < parts.length; index++) {
    const node = children[parts[index]];
    if (!node) return null;
    if (node.leaf) return { node, inside: index < parts.length - 1 };
    children = node.children;
    if (index === parts.length - 1) return { node, inside: false };
  }
  return null;
}

// A value written at a path, encrypted where it needs to be
function encryptAt(tree, path, value, fn) {
  const found = locate(tree, path);
  if (!found) return value;
  if (found.inside) throw new Error(`Can't update part of the encrypted field "${path}"; set the whole field`);
  if (found.node.leaf) {
    // "topics.2" names one item of an encrypted list
    return found.node.each && !Array.isArray(value) ? fn(value) : leafValue(found.node, value, fn);
  }
  walk(value, found.node.children, fn);
  return value;
}

// Each concrete path of a document ("messages.0.text"...) for a path in the tree
function concretePaths(doc, tree, prefix = "") {
  const paths = [];
  for (const [key, node] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (node.leaf) {
      paths.push({ path, node });
      continue;
    }
    const value = doc.get(path);
    if (Array.isArray(value)) value.forEach((_, index) => paths.push(...concretePaths(doc, node.children, `${path}.${index}`)));
    else if (value && typeof value === "object") paths.push(...concretePaths(doc, node.children, path));
  }
  return paths;
}

const userOfDb = (connection) => {
  const userId = userIdOfDbName(connection?.name);
  if (!userId) throw new Error(`Encrypted model used outside a user database (${connection?.name})`);
  return userId;
};

const plainArray = (value) => (Array.isArray(value) ? [...value] : value);
const plain = (value) => {
  if (Buffer.isBuffer(value)) return Buffer.from(value);
  return value && typeof value.toObject === "function" ? value.toObject() : plainArray(value);
};

// schema -> its tree, for npm run encrypt-data
const trees = new Map();

module.exports = function encrypted(schema, { paths }) {
  const tree = buildTree(schema, paths);
  trees.set(schema, tree);

  // Saving: the stored copy is encrypted, the document keeps plain values
  schema.pre("save", function () {
    const userId = userOfDb(this.db);
    const originals = [];
    for (const { path, node } of concretePaths(this, tree)) {
      const value = this.get(path);
      if (value === undefined || value === null || value === "") continue;
      const original = plain(value);
      const sealed = leafValue(node, original, (item) => encryptValue(userId, item));
      originals.push([path, original]);
      this.set(path, sealed);
    }
    this.$locals.encryptedOriginals = originals;
  });

  const restore = (doc) => {
    for (const [path, original] of doc.$locals.encryptedOriginals || []) {
      doc.set(path, original);
      doc.unmarkModified(path);
    }
    delete doc.$locals.encryptedOriginals;
  };

  schema.post("save", function () {
    restore(this);
  });
  schema.post("save", function (error, doc, next) {
    restore(this);
    next(error);
  });

  // Loading a document: decrypted before Mongoose builds it
  schema.pre("init", function (raw) {
    const userId = userOfDb(this.db);
    walk(raw, tree, (value) => decryptValue(userId, value));
  });

  // .lean() results skip init, so they're decrypted here
  schema.post(READS, function (result) {
    if (!result || !this.mongooseOptions().lean) return;
    const userId = userOfDb(this.model.db);
    const decrypt = (value) => decryptValue(userId, value);
    for (const item of Array.isArray(result) ? result : [result]) {
      if (!(item instanceof mongoose.Document)) walk(item, tree, decrypt);
    }
  });

  // The database can't compare encrypted values
  schema.pre(FILTERED, function () {
    for (const key of Object.keys(this.getFilter() || {})) {
      if (!key.startsWith("$") && locate(tree, key)) throw new Error(`Can't filter on the encrypted field "${key}"`);
    }
  });

  schema.pre(WRITES, function () {
    const update = this.getUpdate();
    if (!update || Array.isArray(update)) return;
    const userId = userOfDb(this.model.db);
    const encrypt = (value) => encryptValue(userId, value);

    for (const [key, value] of Object.entries(update)) {
      if (!key.startsWith("$")) {
        update[key] = encryptAt(tree, key, value, encrypt);
      } else if (key === "$set" || key === "$setOnInsert") {
        for (const path of Object.keys(value)) value[path] = encryptAt(tree, path, value[path], encrypt);
      } else if (key === "$push" || key === "$addToSet") {
        for (const path of Object.keys(value)) {
          const item = value[path];
          if (item && Array.isArray(item.$each)) item.$each = item.$each.map((one) => encryptAt(tree, `${path}.0`, one, encrypt));
          else value[path] = encryptAt(tree, `${path}.0`, item, encrypt);
        }
      } else if (UNSUPPORTED.includes(key)) {
        for (const path of Object.keys(value)) {
          if (locate(tree, path)) throw new Error(`${key} can't be used on the encrypted field "${path}"`);
        }
      }
    }
    this.setUpdate(update);
  });

  schema.pre("insertMany", function (docs) {
    const userId = userOfDb(this.db);
    for (const doc of Array.isArray(docs) ? docs : [docs]) {
      if (!(doc instanceof mongoose.Document)) walk(doc, tree, (value) => encryptValue(userId, value));
    }
  });
};

module.exports.buildTree = buildTree;
module.exports.treeOf = (schema) => trees.get(schema) || null;
module.exports.walk = walk;
