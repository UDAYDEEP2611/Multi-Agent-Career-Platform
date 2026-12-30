// Turns the PDF trademark text into vector outlines, written to
// services/exports/watermarkGlyphs.js. Outlines, not text: a PDF reader or ATS
// can't pick them up when it extracts the document's words.
// Run again after changing PRINT_MARK.text:
//   node scripts/makeWatermarkGlyphs.mjs [path/to/regular-sans.ttf]
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import opentype from "opentype.js";

const require = createRequire(import.meta.url);
const { WATERMARK } = require("../services/exports/watermarkConfig.js");

const fontFile = process.argv[2] || "/System/Library/Fonts/Supplemental/Arial.ttf";
const font = opentype.parse(readFileSync(fontFile));
// Drawn 1000 units tall, so the server can scale it to any point size
const SIZE = 1000;
const path = font.getPath(WATERMARK.text, 0, 0, SIZE);
const width = font.getAdvanceWidth(WATERMARK.text, SIZE);

const out = `// Made by scripts/makeWatermarkGlyphs.mjs from "${WATERMARK.text}"; don't edit by hand.
// An SVG path for the text at a 1000-unit font size, baseline at y = 0.
module.exports = {
  text: ${JSON.stringify(WATERMARK.text)},
  size: ${SIZE},
  width: ${Math.round(width)},
  path: ${JSON.stringify(path.toPathData(1))}
};
`;
writeFileSync(new URL("../services/exports/watermarkGlyphs.js", import.meta.url), out);
console.log(`Wrote ${WATERMARK.text}: ${Math.round(width)} units wide, ${path.toPathData(1).length} characters of path`);
