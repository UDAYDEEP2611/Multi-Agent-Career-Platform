import { exportPdf } from "../../api/exportApi";
import { STATIC_SITE } from "../../staticSite";
import { printAs } from "../Resumes/resumeFileName";
import { wantsCleanExport } from "./planStore";
import { openUpgrade } from "./upgradePrompt";

// Exports the document on screen as a PDF. The server makes the file with the
// app's own print styles, so it matches what the page shows, and adds the
// trademark unless the plan allows removing it.
//
// The GitHub Pages demo has no server, so there it opens the browser's print
// dialog instead (with the mark drawn by PrintMark.jsx).

const MAX_INLINE_BYTES = 4 * 1024 * 1024;
const fontCache = new Map();

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

// A same-site file (a font, a picture) as a data: URL; null if it can't be had
async function inline(url) {
  if (fontCache.has(url)) return fontCache.get(url);
  const job = fetch(url, { credentials: "include" })
    .then((response) => (response.ok ? response.blob() : null))
    .then((blob) => (blob && blob.size <= MAX_INLINE_BYTES ? toDataUrl(blob) : null))
    .catch(() => null);
  fontCache.set(url, job);
  const result = await job;
  if (!result) fontCache.delete(url);
  return result;
}

const sameSite = (url) => {
  try {
    return new URL(url).origin === window.location.origin;
  } catch {
    return false;
  }
};

// Every style the page uses, with @imports first (CSS ignores them later on)
// and same-site files (the icon font, pictures) inlined, since the server's
// renderer can't reach this site
async function collectCss() {
  const imports = [];
  const rules = [];

  for (const sheet of document.styleSheets) {
    const base = sheet.href || document.baseURI;
    let cssRules;
    try {
      cssRules = sheet.cssRules;
    } catch {
      // A stylesheet from another site, such as Google Fonts
      if (sheet.href) imports.push(`@import url("${sheet.href}");`);
      continue;
    }
    for (const rule of cssRules) {
      if (rule instanceof CSSImportRule) {
        imports.push(`@import url("${new URL(rule.href, base).href}");`);
      } else {
        rules.push({ text: rule.cssText, base });
      }
    }
  }

  const urlPattern = /url\((['"]?)([^'")]+)\1\)/g;
  const wanted = new Map();
  for (const { text, base } of rules) {
    for (const match of text.matchAll(urlPattern)) {
      const raw = match[2];
      if (raw.startsWith("data:") || raw.startsWith("#")) continue;
      const absolute = new URL(raw, base).href;
      if (sameSite(absolute)) wanted.set(absolute, null);
    }
  }
  await Promise.all([...wanted.keys()].map(async (url) => wanted.set(url, await inline(url))));

  const body = rules.map(({ text, base }) => text.replace(urlPattern, (whole, quote, raw) => {
    if (raw.startsWith("data:") || raw.startsWith("#")) return whole;
    const absolute = new URL(raw, base).href;
    const data = wanted.get(absolute);
    return data ? `url("${data}")` : `url("${absolute}")`;
  }));

  return [...new Set(imports), ...body].join("\n");
}

const attributesOf = (element) =>
  Object.fromEntries([...element.attributes].filter((attribute) => !/^on/i.test(attribute.name)).map((attribute) => [attribute.name, attribute.value]));

// The page as it is now, without scripts or the on-screen trademark, with its
// pictures inlined
async function snapshotBody() {
  const copy = document.body.cloneNode(true);
  copy.querySelectorAll("script, noscript, template, iframe, .uuv-print-mark").forEach((node) => node.remove());

  const images = [...copy.querySelectorAll("img[src]")].filter((image) => !image.getAttribute("src").startsWith("data:"));
  await Promise.all(images.map(async (image) => {
    const absolute = new URL(image.getAttribute("src"), document.baseURI).href;
    const data = sameSite(absolute) ? await inline(absolute) : null;
    if (data) image.setAttribute("src", data);
    image.removeAttribute("srcset");
    image.removeAttribute("loading");
  }));

  return copy.innerHTML;
}

function download(blob, fileName) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${fileName}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// A Blob error body back to its JSON
async function bodyOf(error) {
  const data = error?.response?.data;
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text());
    } catch {
      return null;
    }
  }
  return data || null;
}

// kind: "resume", "cv", "cover-letter" or "portfolio".
// Resolves to { watermark: true|false } or { printed: true } in the demo.
export async function exportDocument({ kind, fileName, template }) {
  if (STATIC_SITE) {
    printAs(fileName);
    return { printed: true };
  }

  try {
    const [html, css] = await Promise.all([snapshotBody(), collectCss()]);
    const response = await exportPdf({
      kind,
      fileName,
      removeWatermark: wantsCleanExport(),
      ...(template ? { template } : {}),
      html,
      css,
      htmlAttributes: attributesOf(document.documentElement),
      bodyAttributes: attributesOf(document.body)
    });
    download(response.data, fileName);
    return { watermark: response.headers["x-watermark"] !== "off" };
  } catch (error) {
    const body = await bodyOf(error);
    // A Pro design (or a removed watermark) on Free: the server said no
    if (error?.response?.status === 403 && body?.code === "PRO_REQUIRED") openUpgrade(body.entitlement || "premiumTemplates");
    throw new Error(body?.message || "We couldn't make the PDF. Please try again.", { cause: error });
  }
}
