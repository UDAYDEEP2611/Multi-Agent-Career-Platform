const { join } = require("path");

// PDF exports (services/exports/pdfRenderer.js) only need Chrome's small
// headless shell, not the full browser. It lives inside the project, so hosts
// that only ship the build folder (Render) still have it at run time.
module.exports = {
  cacheDirectory: join(__dirname, ".cache", "puppeteer"),
  chrome: { skipDownload: true },
  "chrome-headless-shell": { skipDownload: false }
};
