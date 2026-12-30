const dns = require("dns");
const http = require("http");
const https = require("https");
const net = require("net");
const zlib = require("zlib");
const { checkJobUrl, jobApiUrl, jobFromHtml, jobFromApi } = require("./jobPage");

// Fetches a job posting's page for jobPage.js to read. The link comes from
// the user, so the server never connects to a private, loopback, link-local
// (cloud metadata) or other non-public address: every connection's address is
// checked as it's made (DNS can't hand over a different one after the check),
// and every redirect is checked again.

const TIMEOUT_MS = 10000;
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 4;

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]
]) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64], ["2001:db8::", 32], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8], ["2002::", 16]
]) blocked.addSubnet(address, prefix, "ipv6");

// True for any address a public web page can't have
function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (!family) return true;
  if (family === 6) {
    // IPv4 written as IPv6 (::ffff:10.0.0.1) is checked as IPv4
    const mapped = address.match(/^::ffff:(?:0:)?(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return blocked.check(mapped[1], "ipv4");
    if (/^::ffff:/i.test(address)) return true;
    return blocked.check(address, "ipv6");
  }
  return blocked.check(address, "ipv4");
}

// dns.lookup, refusing private addresses: used for the connection itself
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const usable = addresses.filter((entry) => !isPrivateAddress(entry.address));
    if (!usable.length || usable.length !== addresses.length) {
      const refused = new Error("That address isn't a public web site.");
      refused.code = "PRIVATE_ADDRESS";
      return callback(refused);
    }
    return options.all ? callback(null, usable) : callback(null, usable[0].address, usable[0].family);
  });
}

class PageError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.status = status;
  }
}

// One request, no redirects followed: { status, headers, body }
function requestOnce(url, accept, lookup) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const client = target.protocol === "https:" ? https : http;
    const request = client.get(target, {
      lookup,
      timeout: TIMEOUT_MS,
      headers: {
        Accept: accept,
        "Accept-Encoding": "gzip, deflate, br",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": "Mozilla/5.0 (compatible; UltraUnityVerse job reader)"
      }
    }, (response) => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400) {
        response.resume();
        return resolve({ status, headers: response.headers, body: "" });
      }
      const type = String(response.headers["content-type"] || "");
      if (status < 400 && type && !/html|json|text\/plain|xml/i.test(type)) {
        response.destroy();
        return reject(new PageError("That link isn't a web page (it may be a file). Open it and paste the job description instead."));
      }
      const encoding = String(response.headers["content-encoding"] || "").toLowerCase();
      const stream = encoding === "gzip" ? response.pipe(zlib.createGunzip())
        : encoding === "deflate" ? response.pipe(zlib.createInflate())
          : encoding === "br" ? response.pipe(zlib.createBrotliDecompress())
            : response;
      const chunks = [];
      let size = 0;
      stream.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          response.destroy();
          stream.destroy();
          reject(new PageError("That page is too large to read. Paste the job description instead."));
          return;
        }
        chunks.push(chunk);
      });
      stream.on("end", () => resolve({ status, headers: response.headers, body: Buffer.concat(chunks).toString("utf8") }));
      stream.on("error", () => reject(new PageError("The page couldn't be read. Paste the job description instead.")));
      return undefined;
    });
    request.on("timeout", () => request.destroy(new PageError("The job site took too long to answer. Try again, or paste the job description.", 504)));
    request.on("error", (error) => {
      if (error instanceof PageError) return reject(error);
      if (error.code === "PRIVATE_ADDRESS") return reject(new PageError("Only public job sites can be read."));
      if (error.code === "ENOTFOUND" || error.code === "EAI_AGAIN") return reject(new PageError("That site couldn't be found. Check the link."));
      return reject(new PageError("The job site couldn't be reached. Try again, or paste the job description.", 502));
    });
  });
}

// Follows up to MAX_REDIRECTS redirects, checking each new link
async function fetchText(startUrl, accept, lookup) {
  let url = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const reply = await requestOnce(url, accept, lookup);
    if (reply.status >= 300 && reply.status < 400) {
      const next = checkJobUrl(new URL(String(reply.headers.location || ""), url).href);
      if (next.error) throw new PageError(next.error);
      url = next.url;
      continue;
    }
    if (reply.status === 404 || reply.status === 410) throw new PageError("That posting wasn't found. It may have been taken down.", 404);
    if (reply.status === 401 || reply.status === 403 || reply.status === 429 || reply.status === 999) {
      throw new PageError("That job site doesn't let other apps read its pages. Copy the job description from the page and paste it instead.");
    }
    if (reply.status >= 400) throw new PageError("The job site couldn't send the page. Try again, or paste the job description.", 502);
    return { url, body: reply.body };
  }
  throw new PageError("That link redirects too many times.");
}

// { job: { jobTitle, company, location, employmentType, datePosted, salary,
//   jobDescription, source }, url } or throws a PageError (.status, .message)
async function fetchJobPage(link, { lookup = publicLookup } = {}) {
  const checked = checkJobUrl(link);
  if (checked.error) throw new PageError(checked.error, 400);

  const api = jobApiUrl(checked.url);
  if (api) {
    try {
      const { body } = await fetchText(api.url, "application/json", lookup);
      const read = jobFromApi(api.kind, JSON.parse(body), api);
      if (read.job) return { job: read.job, url: checked.url };
    } catch {
      // The posting's page is read instead
    }
  }

  const { url, body } = await fetchText(checked.url, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", lookup);
  const read = jobFromHtml(body, url);
  if (read.error) throw new PageError(read.error);
  return { job: read.job, url: checked.url };
}

// Any public web page's HTML, with the same checks (Career Prep reads
// interview-question articles with it)
async function fetchPublicPage(link, { lookup = publicLookup } = {}) {
  const checked = checkJobUrl(link);
  if (checked.error) throw new PageError(checked.error, 400);
  return (await fetchText(checked.url, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", lookup)).body;
}

module.exports = { fetchJobPage, fetchPublicPage, isPrivateAddress, publicLookup, PageError };
