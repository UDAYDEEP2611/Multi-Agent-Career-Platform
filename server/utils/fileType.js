const JSZip = require("jszip");

// What a file really is, from its bytes rather than its name or the type the
// browser sent. Works on a Node Buffer or a browser Uint8Array, so the demo
// reads uploads with the same checks (client/src/demo/agents/agentReplies.js).

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const startsWith = (bytes, signature, offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);
const ascii = (text) => [...text].map((char) => char.charCodeAt(0));

// DOCX/PPTX are ZIP archives; tell them apart by their required entries.
// Only the archive's directory is read, nothing is decompressed.
async function detectOfficeType(bytes) {
  try {
    const zip = await JSZip.loadAsync(bytes);

    if (!zip.file("[Content_Types].xml")) return null;
    if (zip.file("word/document.xml")) return DOCX;
    if (zip.file("ppt/presentation.xml")) return PPTX;
  } catch {
    // Not a readable ZIP archive
  }

  return null;
}

async function detectMimeType(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  if (startsWith(bytes, ascii("%PDF-"))) return "application/pdf";
  if (startsWith(bytes, ascii("PK\u0003\u0004"))) return detectOfficeType(bytes);
  return null;
}

const TEXT_DOCUMENT_TYPES = ["application/pdf", DOCX, "application/rtf", "text/plain"];

// A document to read the text of (a resume, a knowledge document): PDF,
// DOCX, RTF or plain text (.txt, .md). { type } or { error } for the user.
// Old binary Word files (.doc) can't be read reliably, so they get a clear
// message.
async function textDocumentType(bytes, fileName = "", what = "the document") {
  let type = await detectMimeType(bytes);
  if (!type && startsWith(bytes, ascii("{\\rtf"))) type = "application/rtf";
  if (!type && startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    return { error: "Old Word files (.doc) can't be read. Save it as DOCX or PDF and upload that." };
  }
  // Plain text: a .txt/.md name and no binary bytes
  if (!type && /\.(txt|md|text)$/i.test(fileName) && !bytes.subarray(0, 4096).includes(0)) type = "text/plain";
  if (!TEXT_DOCUMENT_TYPES.includes(type)) return { error: `Upload ${what} as PDF, DOCX, RTF or TXT` };
  return { type };
}

module.exports = { DOCX, PPTX, detectMimeType, textDocumentType, TEXT_DOCUMENT_TYPES };
