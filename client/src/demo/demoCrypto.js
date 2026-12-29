// Encrypts each demo account's saved data in browser storage, like the
// server encrypts private data (server/services/security/fieldCrypto.js):
// AES-256-GCM with a fresh IV each time, under a key for that account
// derived with HKDF-SHA-256 from one master key.
//
// The master key is made in this browser and kept in IndexedDB as a
// non-extractable CryptoKey: pages can use it, but its bytes can't be read
// out or copied elsewhere. What's in localStorage is unreadable without it.
//
// Where Web Crypto or IndexedDB is missing (an http:// address that isn't
// localhost, some private windows), data is saved as plain JSON, as before.

const PREFIX = "enc1:";
const DB = "uuv-demo-keys";
const STORE = "keys";
const MASTER = "master";
const HKDF_INFO = new TextEncoder().encode("ultraunityverse-field-encryption-v1");

const subtle = globalThis.crypto?.subtle;
let master = null;
const accountKeys = new Map();

function openKeyDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("No IndexedDB"));
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function keyDbRequest(mode, run) {
  return openKeyDb().then((db) => new Promise((resolve, reject) => {
    const request = run(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).finally(() => db.close()));
}

// The browser's master key, made the first time (null without Web Crypto)
function masterKey() {
  if (!subtle) return Promise.resolve(null);
  master ||= (async () => {
    const saved = await keyDbRequest("readonly", (store) => store.get(MASTER));
    if (saved) return saved;
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const key = await subtle.importKey("raw", bytes, "HKDF", false, ["deriveKey"]);
    bytes.fill(0);
    await keyDbRequest("readwrite", (store) => store.add(key, MASTER)).catch(() => null);
    // Another tab may have made one at the same moment: use whichever was kept
    return (await keyDbRequest("readonly", (store) => store.get(MASTER))) || key;
  })().catch(() => null);
  return master;
}

function accountKey(account) {
  if (!accountKeys.has(account)) {
    accountKeys.set(account, masterKey().then((base) => base && subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode(`user:${account}`), info: HKDF_INFO },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    )).catch(() => null));
  }
  return accountKeys.get(account);
}

const toBase64 = (bytes) => {
  let text = "";
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(text);
};
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

export const isSealed = (text) => typeof text === "string" && text.startsWith(PREFIX);

// JSON text to what's stored: "enc1:" + base64(IV + ciphertext + tag)
export async function sealText(account, text) {
  const key = await accountKey(account);
  if (!key) return text;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(account) }, key, new TextEncoder().encode(text)));
  const out = new Uint8Array(iv.length + body.length);
  out.set(iv);
  out.set(body, iv.length);
  return PREFIX + toBase64(out);
}

// What's stored back to JSON text; plain JSON saved before encryption
// passes through. Throws when it can't be opened (the key was cleared).
export async function openText(account, stored) {
  if (!isSealed(stored)) return stored;
  const key = await accountKey(account);
  if (!key) throw new Error("This browser's demo key is missing");
  const bytes = fromBase64(stored.slice(PREFIX.length));
  const plain = await subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: new TextEncoder().encode(account) }, key, bytes.subarray(12));
  return new TextDecoder().decode(plain);
}
