const { AsyncLocalStorage } = require("node:async_hooks");
const multer = require("multer");
const { DOCX, PPTX, detectMimeType, textDocumentType } = require("../utils/fileType");

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

const typeLabels = {
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
  "application/pdf": "PDF",
  [DOCX]: "DOCX",
  [PPTX]: "PPTX"
};

const IMAGE_AND_PDF_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf"
];

const DOCUMENT_TYPES = [...IMAGE_AND_PDF_TYPES, DOCX, PPTX];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 10 }
});

function listTypes(types) {
  const labels = types.map((type) => typeLabels[type]);
  return `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

// Accepts one file in the "file" field (plus text fields) and sets
// req.file.detectedType. Rejects files whose contents are not in allowedTypes.
function singleFileUpload(allowedTypes) {
  return (req, res, nextInRequest) => {
    // Multer finishes from the upload stream's events, outside this
    // request's context; bind next so the handler still uses the user's
    // database (see utils/userDatabase.js)
    const next = AsyncLocalStorage.bind(nextInRequest);

    upload.single("file")(req, res, async (error) => {
      if (error) {
        const message = error.code === "LIMIT_FILE_SIZE"
          ? "File is too large (maximum 10 MB)"
          : "Unable to read uploaded file";

        return res.status(400).json({ success: false, message });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "No file uploaded"
        });
      }

      const detectedType = await detectMimeType(req.file.buffer);

      if (!allowedTypes.includes(detectedType)) {
        return res.status(400).json({
          success: false,
          message: `Only ${listTypes(allowedTypes)} files are allowed`
        });
      }

      req.file.detectedType = detectedType;
      next();
    });
  };
}

// A document to read the text of (a resume to compare with a job, a
// document for the agents' knowledge): PDF, DOCX, RTF or plain text (.txt,
// .md). Old binary Word files (.doc) can't be read reliably, so they get a
// clear message. Sets req.file.detectedType like singleFileUpload.
const textFileUpload = (what) => function textFileUploadFor(req, res, nextInRequest) {
  const next = AsyncLocalStorage.bind(nextInRequest);

  upload.single("file")(req, res, async (error) => {
    if (error) {
      const message = error.code === "LIMIT_FILE_SIZE" ? "File is too large (maximum 10 MB)" : "Unable to read uploaded file";
      return res.status(400).json({ success: false, message });
    }
    if (!req.file) return res.status(400).json({ success: false, message: "No file uploaded" });

    const found = await textDocumentType(req.file.buffer, req.file.originalname || "", what);
    if (found.error) return res.status(400).json({ success: false, message: found.error });
    req.file.detectedType = found.type;
    return next();
  });
};

module.exports = {
  uploadSingleFile: singleFileUpload(IMAGE_AND_PDF_TYPES),
  uploadDocumentFile: singleFileUpload(DOCUMENT_TYPES),
  // A resume kept as sent (the Job Tracker): PDF or DOCX
  uploadResumeAttachment: singleFileUpload(["application/pdf", DOCX]),
  uploadResumeFile: textFileUpload("the resume"),
  uploadTextDocument: textFileUpload("the document")
};
