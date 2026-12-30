// The trademark stamped on Free plan PDFs. The values live in watermark.json,
// which the browser's own print fallback reads too (client/src/branding.js).
const settings = require("./watermark.json");

const WATERMARK = {
  ...settings,
  // pdf-lib wants each colour channel from 0 to 1
  color: settings.color.map((channel) => channel / 255)
};

module.exports = { WATERMARK };
