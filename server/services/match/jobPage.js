const { jobInfoOf } = require("./jobInfo");

// A job posting read from its page: title, company, location, pay and the
// description, for the Cover Letter Writer, JobPilot, CV Maker and the Job
// Tracker. Job boards put the posting in schema.org JobPosting data (JSON-LD)
// for search engines, so that's read first; Greenhouse and Lever links are
// read from their public posting APIs; any other page falls back to its text.
// No fetching here: the server (fetchJobPage.js) and the demo (through the
// AI proxy) fetch, and both read the result with this file.

const MAX_URL = 2000;
const MAX_DESCRIPTION = 20000;
const MIN_TEXT = 200;

// "https://jobs.example.com/123" -> { url } or { error }. Only web pages on
// the usual ports, without a user name or password in the link.
function checkJobUrl(value) {
  const text = String(value || "").trim();
  if (!text) return { error: "Paste the link to the job posting." };
  if (text.length > MAX_URL) return { error: "That link is too long." };
  let url;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return { error: "That doesn't look like a link. Paste the job posting's address, starting with https://" };
  }
  if (!["http:", "https:"].includes(url.protocol)) return { error: "Only http and https links can be read." };
  if (url.username || url.password) return { error: "Links with a user name or password can't be read." };
  if (url.port && !["80", "443"].includes(url.port)) return { error: "Links on other ports can't be read." };
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || /^\[|^\d+(\.\d+){3}$|^0x/i.test(host) || /(^|\.)(localhost|local|internal|intranet|home|lan|corp)$/.test(host)) {
    return { error: "Only public job sites can be read." };
  }
  url.hash = "";
  return { url: url.href };
}

// Greenhouse and Lever postings: their public API gives the whole posting
function jobApiUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (/(^|\.)greenhouse\.io$/.test(url.hostname) && parts[1] === "jobs" && /^\d+$/.test(parts[2] || "")) {
    return { kind: "greenhouse", url: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(parts[0])}/jobs/${parts[2]}` };
  }
  if (url.hostname === "jobs.lever.co" && parts.length >= 2 && /^[\w-]{20,}$/.test(parts[1])) {
    return { kind: "lever", url: `https://api.lever.co/v0/postings/${encodeURIComponent(parts[0])}/${parts[1]}`, company: parts[0] };
  }
  return null;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", middot: "·", trade: "™", reg: "®", copy: "©", eacute: "é" };

function decodeEntities(text) {
  return String(text || "").replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] === "#") {
      const number = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return number > 0 && number < 0x110000 ? String.fromCodePoint(number) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

// HTML to plain text, keeping paragraphs and list points
function htmlToText(html) {
  return decodeEntities(String(html || "")
    .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|section|article|tr|header|footer|blockquote)\s*>/gi, "\n")
    .replace(/<(p|div|h[1-6]|ul|ol|section|article|tr|table)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n(- )?\n(?=- )/g, "\n")
    .replace(/^- *$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const oneLine = (text) => decodeEntities(String(text || "")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// "$120,000 – $150,000 a year" -> { min, max, period, currency }
const PERIODS = { year: "year", yr: "year", annual: "year", annually: "year", annum: "year", hour: "hour", hr: "hour", hourly: "hour", month: "month", mo: "month", week: "week", day: "day" };
function salaryFromText(text) {
  const found = String(text || "").match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?([kK])?\s*(?:-|–|—|to)\s*\$?\s?(\d[\d,]*(?:\.\d+)?)\s?([kK])?(?:\s*(?:\/|per|an?|USD)\s*)*\s*(year|yr|annual(?:ly)?|annum|hour(?:ly)?|hr|month|mo|week|day)?/);
  if (!found) return null;
  const amount = (digits, thousand) => Number(digits.replace(/,/g, "")) * (thousand ? 1000 : 1);
  const min = amount(found[1], found[2]);
  const max = amount(found[3], found[4] || found[2]);
  if (!min || !max || max < min) return null;
  const unit = (found[5] || "").toLowerCase();
  // Unnamed: an hourly rate is small, a salary large
  const period = PERIODS[unit] || PERIODS[unit.replace(/ly$/, "")] || (max < 500 ? "hour" : max >= 10000 ? "year" : "");
  return period ? { min, max, period, currency: "USD" } : null;
}

function salaryFromSchema(base) {
  const salary = Array.isArray(base) ? base[0] : base;
  if (!salary || typeof salary !== "object") return null;
  const value = salary.value && typeof salary.value === "object" ? salary.value : { value: salary.value };
  const min = Number(value.minValue ?? value.value);
  const max = Number(value.maxValue ?? value.value ?? value.minValue);
  const unit = String(value.unitText || salary.unitText || "").toLowerCase();
  const period = { year: "year", hour: "hour", month: "month", week: "week", day: "day" }[unit] || "";
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || !period) return null;
  return { min, max: Math.max(min, max), period, currency: String(salary.currency || value.currency || "USD").toUpperCase() };
}

// Every JSON-LD object on the page, through @graph and arrays
function jsonLdObjects(html) {
  const objects = [];
  for (const [, raw] of String(html).matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    let data;
    try {
      data = JSON.parse(raw.trim().replace(/^<!\[CDATA\[|\]\]>$/g, ""));
    } catch {
      continue;
    }
    const queue = [data];
    while (queue.length && objects.length < 200) {
      const item = queue.shift();
      if (Array.isArray(item)) queue.push(...item);
      else if (item && typeof item === "object") {
        objects.push(item);
        if (item["@graph"]) queue.push(item["@graph"]);
      }
    }
  }
  return objects;
}

const isJobPosting = (item) => [].concat(item["@type"] || []).some((type) => /JobPosting$/i.test(String(type)));

function placeText(location) {
  const place = Array.isArray(location) ? location : [location];
  const names = place.filter(Boolean).map((item) => {
    if (typeof item === "string") return item;
    const address = item.address && typeof item.address === "object" ? item.address : {};
    const country = typeof address.addressCountry === "object" ? address.addressCountry?.name : address.addressCountry;
    return [address.addressLocality, address.addressRegion, country].filter(Boolean).map(oneLine).join(", ") || oneLine(item.name);
  }).filter(Boolean);
  return [...new Set(names)].slice(0, 3).join(" · ");
}

function finish(job, source) {
  // Lines trimmed, at most one blank line between paragraphs
  const jobDescription = String(job.jobDescription || "").split("\n").map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_DESCRIPTION);
  const info = jobInfoOf(jobDescription);
  const salary = job.salary || salaryFromText(jobDescription);
  return {
    jobTitle: oneLine(job.jobTitle || info.title).slice(0, 150),
    company: oneLine(job.company || info.company).slice(0, 120),
    location: oneLine(job.location).slice(0, 120),
    employmentType: oneLine(job.employmentType).slice(0, 60),
    datePosted: /^\d{4}-\d{2}-\d{2}/.test(job.datePosted || "") ? job.datePosted.slice(0, 10) : "",
    salary: salary && salary.currency === "USD" ? salary : null,
    jobDescription,
    source
  };
}

// The JobPosting a page describes, or the page's own text. { job } or { error }
function jobFromHtml(html, pageUrl = "") {
  const posting = jsonLdObjects(html).find(isJobPosting);
  if (posting) {
    const organization = posting.hiringOrganization;
    const remote = /TELECOMMUTE/i.test(String(posting.jobLocationType || ""));
    const description = htmlToText(decodeEntities(posting.description).includes("<") ? decodeEntities(posting.description) : posting.description);
    const title = oneLine(posting.title);
    const company = oneLine(typeof organization === "string" ? organization : organization?.name);
    const location = [placeText(posting.jobLocation), remote ? "Remote" : ""].filter(Boolean).join(" · ");
    if (description.length >= 50) {
      // The header the posting leaves out of its description, for the matching
      const header = [title, company && `Company: ${company}`, location && `Location: ${location}`].filter(Boolean).join("\n");
      return {
        job: finish({
          jobTitle: title,
          company,
          location,
          employmentType: [].concat(posting.employmentType || []).join(", ").replace(/_/g, " ").toLowerCase(),
          datePosted: String(posting.datePosted || ""),
          salary: salaryFromSchema(posting.baseSalary || posting.estimatedSalary),
          jobDescription: `${header}\n\n${description}`
        }, "structured")
      };
    }
  }

  // No structured posting: the page's main text
  const meta = (name) => oneLine(String(html).match(new RegExp(`<meta\\b[^>]*(?:property|name)\\s*=\\s*["']${name}["'][^>]*content\\s*=\\s*["']([^"']*)["']`, "i"))?.[1]
    || String(html).match(new RegExp(`<meta\\b[^>]*content\\s*=\\s*["']([^"']*)["'][^>]*(?:property|name)\\s*=\\s*["']${name}["']`, "i"))?.[1]);
  const body = String(html).replace(/<(nav|header|footer|aside|form)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const main = body.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i)?.[1] || body.match(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/i)?.[1] || body.match(/<body\b[^>]*>([\s\S]*)<\/body\s*>/i)?.[1] || body;
  const text = htmlToText(main);
  if (text.length < MIN_TEXT) {
    let site = "";
    try {
      site = new URL(pageUrl).hostname.replace(/^www\./, "");
    } catch {
      // No page address
    }
    return { error: `${site ? `${site} didn't` : "The page didn't"} show the posting to a reader (it may need you to sign in, or load it with scripts). Copy the job description from the page and paste it instead.` };
  }
  // The title: the page's heading, else what the text says, else the tab's
  // title without the site's name ("Data Engineer - Acme Careers")
  const pageTitle = (meta("og:title") || oneLine(String(html).match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1])).split(/\s+[-–—|·]\s+/)[0];
  const heading = oneLine(main.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i)?.[1]);
  const info = jobInfoOf(text);
  return {
    job: finish({
      jobTitle: (heading && heading.split(/\s+/).length <= 10 ? heading : "") || info.title || pageTitle,
      company: info.company || meta("og:site_name"),
      jobDescription: text
    }, "page")
  };
}

// A Greenhouse or Lever API reply. { job } or { error }
function jobFromApi(kind, data, { company = "" } = {}) {
  if (!data || typeof data !== "object") return { error: "The job site didn't send the posting." };
  if (kind === "greenhouse") {
    const description = htmlToText(decodeEntities(data.content));
    const title = oneLine(data.title);
    const location = oneLine(data.location?.name);
    const name = oneLine(data.company_name);
    return {
      job: finish({
        jobTitle: title,
        company: name,
        location,
        datePosted: String(data.updated_at || ""),
        salary: null,
        jobDescription: [title, name && `Company: ${name}`, location && `Location: ${location}`].filter(Boolean).join("\n") + `\n\n${description}`
      }, "greenhouse")
    };
  }
  if (kind === "lever") {
    const lists = (data.lists || []).map((list) => `${oneLine(list.text)}\n${htmlToText(`<ul>${list.content || ""}</ul>`)}`).join("\n\n");
    const title = oneLine(data.text);
    const categories = data.categories || {};
    const name = company ? company.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : "";
    const range = data.salaryRange;
    const period = { "per-year-salary": "year", "per-hour-wage": "hour", "per-month-salary": "month" }[range?.interval] || "";
    return {
      job: finish({
        jobTitle: title,
        company: name,
        location: oneLine(categories.location || (data.workplaceType === "remote" ? "Remote" : "")),
        employmentType: oneLine(categories.commitment),
        datePosted: data.createdAt ? new Date(data.createdAt).toISOString() : "",
        salary: range && period && range.min ? { min: range.min, max: range.max || range.min, period, currency: range.currency || "USD" } : null,
        jobDescription: [title, name && `Company: ${name}`, categories.location && `Location: ${oneLine(categories.location)}`].filter(Boolean).join("\n")
          + `\n\n${[data.descriptionPlain || htmlToText(data.description), lists, data.additionalPlain || htmlToText(data.additional)].filter(Boolean).join("\n\n")}`
      }, "lever")
    };
  }
  return { error: "Unknown job site." };
}

module.exports = { checkJobUrl, jobApiUrl, jobFromHtml, jobFromApi, htmlToText, salaryFromText, MAX_DESCRIPTION };
