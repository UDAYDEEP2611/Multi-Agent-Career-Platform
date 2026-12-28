import { detectMimeType } from "../../../server/utils/fileType";

// The Job Tracker's resume files in the demo: the server's
// /api/applications/:id/resume-file (controllers/jobApplicationController.js),
// with the same checks. The card keeps the file's details, as on the server;
// the file itself is kept in this browser's IndexedDB, since localStorage is
// too small for it.

const DB = "uuv-demo-files";
const FILES = "files";
const MAX_BYTES = 10 * 1024 * 1024;
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ALLOWED = ["application/pdf", DOCX];

const ok = (body) => ({ status: 200, body: { success: true, ...body } });
const fail = (status, message) => ({ status, body: { success: false, message } });

let opening = null;
function database() {
  opening ||= new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("No IndexedDB"));
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(FILES);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

async function run(mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(FILES, mode);
    const request = action(transaction.objectStore(FILES));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

const keyOf = (account, applicationId) => `${account}/${applicationId}`;

// When a card, or a whole demo account, is deleted
export const forgetFile = (account, applicationId) => run("readwrite", (files) => files.delete(keyOf(account, applicationId))).catch(() => {});
export const forgetAccountFiles = (account) =>
  run("readwrite", (files) => files.delete(IDBKeyRange.bound(`${account}/`, `${account}/￿`))).catch(() => {});

// { status, body } for POST, GET and DELETE .../resume-file
export async function resumeFileReply(store, account, method, applicationId, data) {
  const application = (store["/api/applications"]?.applications || []).find((item) => item._id === applicationId);
  if (!application) return fail(404, "Application not found");

  if (method === "get") {
    if (!application.file) return fail(404, "No file attached");
    const found = await run("readonly", (files) => files.get(keyOf(account, applicationId))).catch(() => null);
    return found ? { status: 200, body: found } : fail(404, "File not found");
  }

  if (method === "delete") {
    application.file = null;
    await forgetFile(account, applicationId);
    return ok({ application });
  }

  if (method !== "post") return null;
  const file = typeof FormData !== "undefined" && data instanceof FormData ? data.get("file") : null;
  if (!file || typeof file.arrayBuffer !== "function") return fail(400, "No file uploaded");
  if (file.size > MAX_BYTES) return fail(400, "File is too large (maximum 10 MB)");
  const type = await detectMimeType(new Uint8Array(await file.arrayBuffer()));
  if (!ALLOWED.includes(type)) return fail(400, "Only PDF and DOCX files are allowed");

  try {
    await run("readwrite", (files) => files.put(new Blob([file], { type }), keyOf(account, applicationId)));
  } catch {
    return fail(507, "This browser couldn't keep the file. Try a smaller one, or the full app.");
  }
  application.file = { key: `job-applications/${applicationId}`, originalName: String(file.name || "resume").slice(0, 255), mimeType: type, size: file.size };
  application.updatedAt = new Date().toISOString();
  return ok({ application });
}
