const User = require("../models/User");
const { mustWatermark, hasEntitlement, isPremiumTemplate } = require("../services/billing/plans");
const { proRequired } = require("../services/billing/accountPlan");

// The designs a page says it shows: the template sent, plus every
// data-uuv-design="portfolio:aurora" marker in its HTML (the designs render
// one on their root), so leaving the field out doesn't skip the check
const DESIGN_MARKER = /data-uuv-design\s*=\s*["']?(portfolio|resume):([a-z0-9-]{1,40})/gi;
function designsIn(body) {
  const found = [];
  const template = body?.template;
  if (template && typeof template === "object" && typeof template.kind === "string" && typeof template.id === "string") found.push([template.kind, template.id]);
  if (typeof body?.html === "string") for (const match of body.html.matchAll(DESIGN_MARKER)) found.push([match[1].toLowerCase(), match[2].toLowerCase()]);
  return found;
}
const usesPremiumDesign = (body) => designsIn(body).some(([kind, id]) => isPremiumTemplate(kind, id));
const { renderPdf, ExportBusyError, MAX_PAGES } = require("../services/exports/pdfRenderer");
const { finishPdf } = require("../services/exports/pdfWatermark");

const KINDS = ["resume", "cv", "cover-letter", "portfolio"];
const MAX_HTML = 12 * 1024 * 1024;
const MAX_CSS = 4 * 1024 * 1024;
const ATTRIBUTE_NAME = /^[a-z][a-z0-9:-]{0,40}$/i;

const escapeAttribute = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// <html> and <body> attributes the page had (its theme, classes), as name="value"
function attributes(map) {
  if (!map || typeof map !== "object" || Array.isArray(map)) return "";
  return Object.entries(map)
    .filter(([name, value]) => ATTRIBUTE_NAME.test(name) && !/^on/i.test(name) && typeof value === "string" && value.length < 2000)
    .slice(0, 20)
    .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
    .join("");
}

// A file name without anything a header or file system would choke on
const safeFileName = (name) =>
  String(name || "document").replace(/\.pdf$/i, "").replace(/[^\p{L}\p{N} ._-]+/gu, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "document";

function readExport(body) {
  const { kind, html, css, htmlAttributes, bodyAttributes, fileName, removeWatermark } = body || {};
  if (!KINDS.includes(kind)) return { error: "Choose what to export: a resume, CV, cover letter or portfolio." };
  if (typeof html !== "string" || !html.trim()) return { error: "There's nothing on the page to export." };
  if (html.length > MAX_HTML) return { error: "This page is too large to export. Try removing large pictures." };
  if (typeof css !== "string" || css.length > MAX_CSS) return { error: "The page's styles couldn't be read. Please reload and try again." };

  // </style> inside the CSS would end the style block early
  const style = css.replace(/<\/style/gi, "<\\/style");
  const page = `<!doctype html><html${attributes(htmlAttributes)}><head><meta charset="utf-8"><style>${style}</style></head><body${attributes(bodyAttributes)}>${html}</body></html>`;
  return { kind, page, fileName: safeFileName(fileName), removeWatermark: removeWatermark === true };
}

// POST /api/exports/pdf: the document on screen, as a PDF. The plan is read
// from the database, never from the request: a Free plan always gets the mark.
const exportPdf = async (req, res) => {
  const request = readExport(req.body);
  if (request.error) return res.status(400).json({ success: false, message: request.error });

  try {
    const user = await User.findById(req.session.userId).select("subscription").lean();
    // Premium designs export on Pro only
    if (usesPremiumDesign(req.body) && !hasEntitlement(user?.subscription, "premiumTemplates")) return proRequired(res, "premiumTemplates");
    const watermark = mustWatermark(user?.subscription, request.removeWatermark);

    const { pdf, chromeVersion } = await renderPdf(request.page);
    const file = await finishPdf(pdf, { watermark, title: request.fileName, chromeVersion, maxPages: MAX_PAGES });

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${request.fileName}.pdf"; filename*=UTF-8''${encodeURIComponent(request.fileName)}.pdf`,
      "Content-Length": file.length,
      "Cache-Control": "no-store",
      // So the page can say which kind of file it got
      "X-Watermark": watermark ? "on" : "off",
      "Access-Control-Expose-Headers": "X-Watermark, Content-Disposition"
    });
    return res.send(file);
  } catch (error) {
    if (error instanceof ExportBusyError) {
      return res.status(503).json({ success: false, message: "Several documents are being exported right now. Please try again in a moment." });
    }
    if (error.tooLong) {
      return res.status(413).json({ success: false, message: `This document is longer than ${MAX_PAGES} pages, so it can't be exported.` });
    }
    console.error("PDF export error:", error);
    return res.status(500).json({ success: false, message: "We couldn't make the PDF. Please try again." });
  }
};

module.exports = { exportPdf, readExport, designsIn, usesPremiumDesign, KINDS };
