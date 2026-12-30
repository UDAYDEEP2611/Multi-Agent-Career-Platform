const { PDFDocument, PDFName, drawSvgPath, rgb } = require("pdf-lib");
const { WATERMARK } = require("./watermarkConfig");
const glyphs = require("./watermarkGlyphs");

const POINTS_PER_INCH = 72;
// The name of the mark's transparency setting in each page's resources;
// tests look for it to tell a stamped page from a clean one
const MARK_STATE = "UUVMark";

// Draws the trademark in the bottom-right corner of every page, into the
// page's own content, as vector outlines: faint, and invisible to text
// extraction, so ATS parsing and copy-paste are unaffected.
function stampPages(pdf) {
  const state = pdf.context.register(pdf.context.obj({ Type: "ExtGState", ca: WATERMARK.opacity, CA: WATERMARK.opacity }));
  const scale = WATERMARK.sizePt / glyphs.size;
  const width = glyphs.width * scale;

  for (const page of pdf.getPages()) {
    const box = page.getMediaBox();
    page.node.setExtGState(PDFName.of(MARK_STATE), state);
    page.pushOperators(...drawSvgPath(glyphs.path, {
      x: box.x + box.width - WATERMARK.rightIn * POINTS_PER_INCH - width,
      y: box.y + WATERMARK.bottomIn * POINTS_PER_INCH,
      scale,
      color: rgb(...WATERMARK.color),
      graphicsState: MARK_STATE
    }));
  }
}

// Finishes an exported PDF: the mark when the plan requires it, and honest
// metadata either way (the app made it, from Chrome's output, with pdf-lib)
async function finishPdf(bytes, { watermark, title, chromeVersion, maxPages = Infinity }) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  if (pdf.getPageCount() > maxPages) {
    const error = new Error(`The document has ${pdf.getPageCount()} pages`);
    error.tooLong = true;
    throw error;
  }
  if (watermark) stampPages(pdf);

  if (title) pdf.setTitle(title, { showInWindowTitleBar: true });
  pdf.setCreator("UltraUnityVerse");
  pdf.setProducer(`UltraUnityVerse PDF export (${chromeVersion ? `${chromeVersion}, ` : ""}Skia/PDF, pdf-lib)`);
  pdf.setModificationDate(new Date());

  return Buffer.from(await pdf.save());
}

// Whether a PDF's pages carry the mark (for tests and checks)
async function isStamped(bytes) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  return pdf.getPages().map((page) => {
    const states = page.node.Resources()?.lookup(PDFName.of("ExtGState"));
    return Boolean(states?.get(PDFName.of(MARK_STATE)));
  });
}

module.exports = { finishPdf, isStamped, MARK_STATE };
