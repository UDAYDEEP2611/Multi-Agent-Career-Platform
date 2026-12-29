const crypto = require("crypto");

// Field encryption for the private data in each user's database
// (models/plugins/encrypted.js says which fields).
//
//   - AES-256-GCM: a fresh 12-byte IV for every value; the 16-byte tag
//     makes any change to the stored value fail to decrypt.
//   - One key per user, derived with HKDF-SHA-256 from the master key
//     (DATA_ENCRYPTION_KEY) and the user's ID, so one user's key never
//     opens another's data.
//   - Every value names the master key it was made with (the first 8 hex
//     characters of its SHA-256), so keys can be rotated: put the old key in
//     DATA_ENCRYPTION_OLD_KEYS, set the new one, and run
//     npm run encrypt-data to rewrite everything with it.
//
// Stored values are lowercase text ("enc1:<key id>:<hex>"), so schema
// setters such as trim and lowercase leave them intact. Values without the
// prefix are read as they are: data saved before encryption keeps working
// until npm run encrypt-data rewrites it.

const PREFIX = "enc1:";
const BUFFER_MAGIC = Buffer.from("UUVENC1:");
const KIND = { string: "s", json: "j" };
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HKDF_INFO = "ultraunityverse-field-encryption-v1";

// Used only outside production when no key is set, so a fresh checkout
// runs; production refuses to start without DATA_ENCRYPTION_KEY (server.js)
const DEV_KEY = crypto.createHash("sha256").update("ultraunityverse-development-only-key").digest();

let warned = false;
let ring = null;

class DecryptError extends Error {
  constructor(message) {
    super(message);
    this.name = "DecryptError";
    this.code = "DATA_DECRYPT_FAILED";
  }
}

// A key from the environment: 64 hex characters or 32 bytes of base64
function parseKey(text, name) {
  const value = String(text || "").trim();
  const bytes = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
  if (bytes.length !== 32) throw new Error(`${name} must be 32 bytes: 64 hex characters or base64 (try: openssl rand -hex 32)`);
  return bytes;
}

const keyId = (master) => crypto.createHash("sha256").update(master).digest("hex").slice(0, 8);

// The current master key and any older ones still readable
function keyRing() {
  if (ring) return ring;

  let current;
  if (process.env.DATA_ENCRYPTION_KEY) {
    current = parseKey(process.env.DATA_ENCRYPTION_KEY, "DATA_ENCRYPTION_KEY");
  } else {
    if (process.env.NODE_ENV === "production") throw new Error("DATA_ENCRYPTION_KEY is not set");
    if (!warned && process.env.NODE_ENV !== "test") {
      warned = true;
      console.warn("DATA_ENCRYPTION_KEY is not set: private data is encrypted with the development key. Set one in server/.env (openssl rand -hex 32).");
    }
    current = DEV_KEY;
  }

  const old = String(process.env.DATA_ENCRYPTION_OLD_KEYS || "")
    .split(",").map((key) => key.trim()).filter(Boolean)
    .map((key, index) => parseKey(key, `DATA_ENCRYPTION_OLD_KEYS #${index + 1}`));

  // The development key stays readable, so data saved before a key was set
  // can still be rewritten with the real one
  if (process.env.NODE_ENV !== "production" && current !== DEV_KEY) old.push(DEV_KEY);

  const masters = new Map([[keyId(current), current], ...old.map((key) => [keyId(key), key])]);
  ring = { currentId: keyId(current), masters, derived: new Map() };
  return ring;
}

// The user's own key under one master key (cached)
function userKey(userId, id) {
  const keys = keyRing();
  const cacheKey = `${id}:${userId}`;
  if (!keys.derived.has(cacheKey)) {
    const master = keys.masters.get(id);
    if (!master) throw new DecryptError(`No key ${id} is set to read this data (see DATA_ENCRYPTION_OLD_KEYS)`);
    const key = Buffer.from(crypto.hkdfSync("sha256", master, Buffer.from(`user:${userId}`), HKDF_INFO, 32));
    keys.derived.set(cacheKey, key);
  }
  return keys.derived.get(cacheKey);
}

function seal(userId, plain) {
  const { currentId } = keyRing();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", userKey(userId, currentId), iv);
  // The user's ID is bound in, so a value copied into another user's data won't open
  cipher.setAAD(Buffer.from(String(userId)));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { id: currentId, bytes: Buffer.concat([iv, cipher.getAuthTag(), body]) };
}

function open(userId, id, bytes) {
  if (bytes.length < IV_BYTES + TAG_BYTES) throw new DecryptError("Encrypted value is too short");
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", userKey(userId, id), bytes.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(String(userId)));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
  } catch (error) {
    if (error instanceof DecryptError) throw error;
    throw new DecryptError("Encrypted data failed its check: wrong key, or it was changed");
  }
}

const isEncrypted = (value) =>
  (typeof value === "string" && value.startsWith(PREFIX)) ||
  (Buffer.isBuffer(value) && value.subarray(0, BUFFER_MAGIC.length).equals(BUFFER_MAGIC));

// Any value: text stays text, anything else (objects, numbers) goes as JSON
function encryptValue(userId, value) {
  value = asBuffer(value);
  if (value === null || value === undefined || value === "" || isEncrypted(value)) return value;
  if (Buffer.isBuffer(value)) return encryptBuffer(userId, value);

  const kind = typeof value === "string" ? KIND.string : KIND.json;
  const text = kind === KIND.string ? value : JSON.stringify(value);
  const { id, bytes } = seal(userId, Buffer.from(kind + text, "utf8"));
  return `${PREFIX}${id}:${bytes.toString("hex")}`;
}

// MongoDB hands binary data back as a BSON Binary
const asBuffer = (value) => (value && value._bsontype === "Binary" ? Buffer.from(value.buffer) : value);

function decryptValue(userId, value) {
  if (value && value._bsontype === "Binary") {
    const bytes = asBuffer(value);
    return isEncrypted(bytes) ? decryptBuffer(userId, bytes) : value;
  }
  if (Buffer.isBuffer(value)) return decryptBuffer(userId, value);
  if (typeof value !== "string" || !value.startsWith(PREFIX)) return value;

  const [id, hex] = value.slice(PREFIX.length).split(":");
  if (!id || !hex || !/^[0-9a-f]+$/.test(hex)) throw new DecryptError("Encrypted value is malformed");

  const text = open(userId, id, Buffer.from(hex, "hex")).toString("utf8");
  return text[0] === KIND.json ? JSON.parse(text.slice(1)) : text.slice(1);
}

// Files (the JobPilot upload): stay binary, with a marker in front
function encryptBuffer(userId, buffer) {
  if (isEncrypted(buffer)) return buffer;
  const { id, bytes } = seal(userId, buffer);
  return Buffer.concat([BUFFER_MAGIC, Buffer.from(id, "ascii"), bytes]);
}

function decryptBuffer(userId, buffer) {
  if (!isEncrypted(buffer)) return buffer;
  const id = buffer.subarray(BUFFER_MAGIC.length, BUFFER_MAGIC.length + 8).toString("ascii");
  return open(userId, id, buffer.subarray(BUFFER_MAGIC.length + 8));
}

// Whether a stored value was made with an older key (npm run encrypt-data)
function usesOldKey(value) {
  value = asBuffer(value);
  if (typeof value === "string" && value.startsWith(PREFIX)) return value.slice(PREFIX.length, PREFIX.length + 8) !== keyRing().currentId;
  if (Buffer.isBuffer(value) && isEncrypted(value)) return value.subarray(BUFFER_MAGIC.length, BUFFER_MAGIC.length + 8).toString("ascii") !== keyRing().currentId;
  return false;
}

// Tests and key changes: read the environment again
function resetKeys() {
  ring = null;
}

module.exports = {
  encryptValue,
  decryptValue,
  isEncrypted,
  usesOldKey,
  resetKeys,
  parseKey,
  keyRing,
  DecryptError,
  PREFIX
};
