const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { pipeline } = require("stream/promises");
const mongoose = require("mongoose");

// Where uploaded files are kept. Callers use saveFile, sendStoredFile and
// deleteFile, so the backend can change without them knowing.
//
//   FILE_STORAGE=disk    (default) files under UPLOAD_DIR, or server/uploads
//   FILE_STORAGE=gridfs  files in MongoDB GridFS ("uploads" bucket in the
//                        main database), for hosts whose disk is wiped on
//                        restart, such as Render's free plan
//
// UPLOAD_DIR lets tests write to a temporary folder instead.
const UPLOAD_ROOT = path.resolve(
  process.env.UPLOAD_DIR || path.join(__dirname, "..", "uploads")
);
const BUCKET = "uploads";

const extensions = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx"
};

const useGridFs = () => process.env.FILE_STORAGE === "gridfs";

// GridFS on the main database's connection (config/db.js)
function bucket() {
  if (!mongoose.connection.db) throw new Error("The database isn't connected");
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET });
}

// Keys look like "experience-media/<random>.<ext>" and never come from user input
function resolveKey(key) {
  const fullPath = path.resolve(UPLOAD_ROOT, key);

  if (!fullPath.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error("Invalid file key");
  }

  return fullPath;
}

const isKey = (key) => typeof key === "string" && /^[a-z0-9_-]+\/[0-9a-f-]{36}\.[a-z]+$/.test(key);

async function saveFile(folder, buffer, mimeType) {
  const key = `${folder}/${crypto.randomUUID()}${extensions[mimeType]}`;

  if (useGridFs()) {
    const upload = bucket().openUploadStream(key, { metadata: { mimeType } });
    upload.end(buffer);
    await new Promise((resolve, reject) => {
      upload.once("finish", resolve);
      upload.once("error", reject);
    });
    return key;
  }

  const fullPath = resolveKey(key);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  return key;
}

// Sends a stored file as the response: shown inline, or as a download when
// downloadName is given. Resolves false if there's no such file, so the
// caller can answer 404 (nothing has been sent then).
async function sendStoredFile(res, key, { downloadName } = {}) {
  if (useGridFs()) {
    if (!isKey(key)) return false;
    const files = bucket();
    const found = await files.find({ filename: key }).limit(1).next();
    if (!found) return false;
    if (downloadName) res.attachment(downloadName);
    res.set("Content-Length", String(found.length));
    await pipeline(files.openDownloadStream(found._id), res);
    return true;
  }

  const fullPath = resolveKey(key);
  return new Promise((resolve) => {
    const done = (error) => resolve(!error);
    if (downloadName) res.download(fullPath, downloadName, done);
    else res.sendFile(fullPath, done);
  });
}

// The file's path on disk (disk storage only)
function getFilePath(key) {
  return resolveKey(key);
}

async function deleteFile(key) {
  if (!key) return;

  try {
    if (useGridFs()) {
      if (!isKey(key)) return;
      const files = bucket();
      for await (const file of files.find({ filename: key })) await files.delete(file._id);
      return;
    }
    await fs.unlink(resolveKey(key));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Delete file error:", error);
    }
  }
}

module.exports = {
  allowedMimeTypes: Object.keys(extensions),
  saveFile,
  sendStoredFile,
  getFilePath,
  deleteFile
};
