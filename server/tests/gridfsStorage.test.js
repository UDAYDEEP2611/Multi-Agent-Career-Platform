const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

// FILE_STORAGE=gridfs keeps uploads in MongoDB, for hosts whose disk is
// wiped on restart: saved, shown, downloaded and deleted like files on disk.
process.env.NODE_ENV = "test";
process.env.FILE_STORAGE = "gridfs";

let mongoServer;
let storage;
let app;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  storage = require("../storage/fileStorage");

  app = express();
  app.get("/view/:folder/:name", async (req, res) => {
    const sent = await storage.sendStoredFile(res, `${req.params.folder}/${req.params.name}`);
    if (!sent && !res.headersSent) res.status(404).json({ success: false });
  });
  app.get("/download/:folder/:name", async (req, res) => {
    const sent = await storage.sendStoredFile(res, `${req.params.folder}/${req.params.name}`, { downloadName: "My report.pdf" });
    if (!sent && !res.headersSent) res.status(404).json({ success: false });
  });
});

after(async () => {
  delete process.env.FILE_STORAGE;
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(300 * 1024, 7)]);

test("a file saved to GridFS is shown and downloaded byte for byte, then deleted", async () => {
  const key = await storage.saveFile("experience-media", pdf, "application/pdf");
  assert.match(key, /^experience-media\/[0-9a-f-]{36}\.pdf$/);

  const stored = await mongoose.connection.db.collection("uploads.files").findOne({ filename: key });
  assert.equal(stored.length, pdf.length);

  const shown = await request(app).get(`/view/${key}`).buffer(true).parse((res, done) => {
    const chunks = [];
    res.on("data", (chunk) => chunks.push(chunk));
    res.on("end", () => done(null, Buffer.concat(chunks)));
  }).expect(200);
  assert.ok(Buffer.compare(shown.body, pdf) === 0, "the same bytes come back");
  assert.equal(shown.headers["content-length"], String(pdf.length));

  const downloaded = await request(app).get(`/download/${key}`).expect(200);
  assert.match(downloaded.headers["content-disposition"], /attachment; filename="My report\.pdf"/);

  await storage.deleteFile(key);
  assert.equal(await mongoose.connection.db.collection("uploads.files").countDocuments({ filename: key }), 0);
  assert.equal(await mongoose.connection.db.collection("uploads.chunks").countDocuments(), 0, "its chunks go too");
  await request(app).get(`/view/${key}`).expect(404);
});

test("unknown and malformed keys are 404, and deleting them is harmless", async () => {
  await request(app).get("/view/experience-media/00000000-0000-0000-0000-000000000000.pdf").expect(404);
  await request(app).get("/view/..%2F..%2Fetc/passwd").expect(404);
  await storage.deleteFile("not a key");
  await storage.deleteFile("");
});
