// Turns a document page into a PDF with headless Chrome. The browser sends the
// page as it shows it (HTML and CSS, images already inlined); Chrome prints it
// with the app's own print styles, so the PDF matches Save as PDF.
//
// The HTML comes from the user, so Chrome treats it as untrusted:
// - JavaScript is off;
// - every request is refused except the page itself, data: URLs and Google
//   Fonts (the fonts the designs use), so it can't reach the server's network;
// - each export gets its own private browser context, closed afterwards.
// One export runs at a time; a few more can wait. Chrome closes when idle, so
// the memory is only used while exporting.

const PAGE_URL = "https://export.ultraunityverse.invalid/document";
const ALLOWED_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);
const IDLE_CLOSE_MS = 60 * 1000;
const MAX_WAITING = 4;
const LOAD_TIMEOUT_MS = 20 * 1000;
const PRINT_TIMEOUT_MS = 45 * 1000;
const MAX_PAGES = 40;

class ExportBusyError extends Error {}
class ExportTooLongError extends Error {}

let browserPromise = null;
let idleTimer = null;
let queue = Promise.resolve();
let waiting = 0;

const isAllowed = (url) => {
  if (url === PAGE_URL || url.startsWith("data:")) return true;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && ALLOWED_HOSTS.has(hostname);
  } catch {
    return false;
  }
};

async function launch() {
  const puppeteer = require("puppeteer");
  const browser = await puppeteer.launch({
    headless: "shell",
    executablePath: process.env.PDF_CHROME_PATH || undefined,
    args: [
      // Hosts like Render run without the kernel features Chrome's sandbox needs;
      // the page can't run scripts or reach the network, which is the protection here
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--disable-extensions",
      "--no-first-run",
      "--mute-audio"
    ]
  });
  browser.on("disconnected", () => {
    browserPromise = null;
  });
  return browser;
}

function getBrowser() {
  if (!browserPromise) {
    browserPromise = launch().catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  return browserPromise;
}

function closeWhenIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    if (waiting > 0 || !browserPromise) return;
    const browser = await browserPromise.catch(() => null);
    browserPromise = null;
    await browser?.close().catch(() => {});
  }, IDLE_CLOSE_MS);
  idleTimer.unref?.();
}

async function printPage(html) {
  const browser = await getBrowser();
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const url = request.url();
      if (url === PAGE_URL) {
        request.respond({ status: 200, contentType: "text/html; charset=utf-8", body: html });
      } else if (isAllowed(url)) {
        request.continue();
      } else {
        request.abort("blockedbyclient");
      }
    });

    await page.emulateMediaType("print");
    await page.goto(PAGE_URL, { waitUntil: "load", timeout: LOAD_TIMEOUT_MS });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, timeout: PRINT_TIMEOUT_MS });
    return { pdf: Buffer.from(pdf), chromeVersion: await browser.version() };
  } finally {
    await context.close().catch(() => {});
  }
}

// Renders one document; refuses when too many are already waiting
function renderPdf(html) {
  if (waiting >= MAX_WAITING) return Promise.reject(new ExportBusyError("Too many exports are waiting"));
  waiting += 1;
  clearTimeout(idleTimer);

  const job = queue.then(() => printPage(html));
  queue = job.catch(() => {}).finally(() => {
    waiting -= 1;
    if (waiting === 0) closeWhenIdle();
  });
  return job;
}

async function closeRenderer() {
  clearTimeout(idleTimer);
  const browser = await browserPromise?.catch(() => null);
  browserPromise = null;
  await browser?.close().catch(() => {});
}

module.exports = { renderPdf, closeRenderer, isAllowed, ExportBusyError, ExportTooLongError, MAX_PAGES, PAGE_URL };
