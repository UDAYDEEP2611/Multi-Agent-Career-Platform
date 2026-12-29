const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";

const { checkJobUrl, jobApiUrl, jobFromHtml, jobFromApi, htmlToText, salaryFromText } = require("../services/match/jobPage");
const { isPrivateAddress, publicLookup } = require("../services/match/fetchJobPage");

let mongoServer;
let app;
let agent;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });
  const password = "a-long-test-password";
  await request(app).post("/api/auth/register").send({ username: "link_reader", email: "link_reader@example.com", password, confirmPassword: password }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "link_reader", password }).expect(200);
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

const DESCRIPTION = "<p>We build data tools.</p><h3>What you'll do</h3><ul><li>Build Spark pipelines</li><li>Own &amp; run Airflow</li></ul><p>Pay: $140,000 &ndash; $170,000</p>";

test("links are checked before anything is fetched", () => {
  assert.equal(checkJobUrl("jobs.example.com/123").url, "https://jobs.example.com/123");
  assert.equal(checkJobUrl("https://jobs.example.com/1#apply").url, "https://jobs.example.com/1");
  for (const [link, reason] of [
    ["", /Paste/],
    ["ftp://jobs.example.com/1", /http/],
    ["javascript:alert(1)", /http/],
    ["https://user:pw@jobs.example.com/", /user name/],
    ["https://jobs.example.com:8080/", /ports/],
    ["http://localhost/", /public/],
    ["http://127.0.0.1/", /public/],
    ["http://169.254.169.254/latest/meta-data", /public/],
    ["http://[::1]/", /public/],
    ["http://0x7f000001/", /public/],
    ["http://printer.local/", /public/],
    ["http://intranet/", /public/],
    [`https://jobs.example.com/${"x".repeat(2001)}`, /too long/]
  ]) assert.match(checkJobUrl(link).error, reason, link);
});

test("only public addresses are connected to, IPv4 written as IPv6 included", async () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:127.0.0.1", "not an ip"]) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ["93.184.216.34", "8.8.8.8", "2606:4700::6810:84e5", "::ffff:8.8.8.8"]) {
    assert.equal(isPrivateAddress(address), false, address);
  }
  // A public name that points at a private address is refused when connecting
  const dns = require("dns");
  const realLookup = dns.lookup;
  dns.lookup = (host, options, callback) => callback(null, [{ address: "127.0.0.1", family: 4 }]);
  try {
    const error = await new Promise((resolve) => publicLookup("sneaky.example.com", {}, resolve));
    assert.equal(error.code, "PRIVATE_ADDRESS");
  } finally {
    dns.lookup = realLookup;
  }
});

test("Greenhouse and Lever links are read through their posting APIs", () => {
  assert.deepEqual(jobApiUrl("https://job-boards.greenhouse.io/acme/jobs/4461450008?gh_src=x"), { kind: "greenhouse", url: "https://boards-api.greenhouse.io/v1/boards/acme/jobs/4461450008" });
  assert.equal(jobApiUrl("https://jobs.lever.co/acme/6ed76ce8-4156-4b60-b120-403538bd66cd/apply").url, "https://api.lever.co/v0/postings/acme/6ed76ce8-4156-4b60-b120-403538bd66cd");
  assert.equal(jobApiUrl("https://example.com/jobs/1"), null);

  const greenhouse = jobFromApi("greenhouse", { title: "Data Engineer", company_name: "Acme", location: { name: "Remote" }, content: DESCRIPTION.replace(/</g, "&lt;").replace(/>/g, "&gt;") }).job;
  assert.equal(greenhouse.jobTitle, "Data Engineer");
  assert.equal(greenhouse.company, "Acme");
  assert.match(greenhouse.jobDescription, /^Data Engineer\nCompany: Acme\nLocation: Remote\n\nWe build data tools\.\n/);
  assert.match(greenhouse.jobDescription, /- Own & run Airflow/);
  assert.deepEqual(greenhouse.salary, { min: 140000, max: 170000, period: "year", currency: "USD" });

  const lever = jobFromApi("lever", {
    text: "ML Engineer", categories: { location: "Austin, TX", commitment: "Full-time" }, descriptionPlain: "Join us.",
    lists: [{ text: "Requirements", content: "<li>Python</li><li>PyTorch</li>" }], salaryRange: { min: 60, max: 75, currency: "USD", interval: "per-hour-wage" }
  }, { company: "big-co" }).job;
  assert.equal(lever.company, "Big Co");
  assert.equal(lever.employmentType, "Full-time");
  assert.match(lever.jobDescription, /Requirements\n- Python\n- PyTorch/);
  assert.deepEqual(lever.salary, { min: 60, max: 75, period: "hour", currency: "USD" });
});

test("a page's schema.org JobPosting is read, inside @graph too", () => {
  const posting = {
    "@type": "JobPosting", title: "Senior Data Engineer", description: DESCRIPTION, datePosted: "2026-12-01T00:00:00Z", employmentType: ["FULL_TIME"],
    hiringOrganization: { "@type": "Organization", name: "Globex" },
    jobLocation: [{ "@type": "Place", address: { addressLocality: "Denver", addressRegion: "CO", addressCountry: "US" } }],
    jobLocationType: "TELECOMMUTE",
    baseSalary: { "@type": "MonetaryAmount", currency: "USD", value: { "@type": "QuantitativeValue", minValue: 150000, maxValue: 180000, unitText: "YEAR" } }
  };
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": [{ "@type": "WebPage" }, posting] })}</script></head><body>Apply</body></html>`;
  const { job } = jobFromHtml(html, "https://careers.globex.com/1");
  assert.equal(job.source, "structured");
  assert.equal(job.jobTitle, "Senior Data Engineer");
  assert.equal(job.company, "Globex");
  assert.equal(job.location, "Denver, CO, US · Remote");
  assert.equal(job.employmentType, "full time");
  assert.equal(job.datePosted, "2026-12-01");
  // The structured pay wins over the pay in the text
  assert.deepEqual(job.salary, { min: 150000, max: 180000, period: "year", currency: "USD" });
  assert.match(job.jobDescription, /^Senior Data Engineer\nCompany: Globex\nLocation: Denver, CO, US · Remote\n\nWe build data tools\.\n\nWhat you'll do\n\n- Build Spark pipelines\n- Own & run Airflow/);

  // Pay in another currency isn't put in the dollar fields
  const euros = html.replace('"currency":"USD"', '"currency":"EUR"');
  assert.equal(jobFromHtml(euros).job.salary, null);
});

test("without structured data the page's main text is used, and an empty page explains why", () => {
  const filler = "You will design reliable batch and streaming pipelines for our analytics teams. ".repeat(4);
  const html = `<html><head><title>Staff Analytics Engineer - Initech Careers</title><meta property="og:site_name" content="Initech"></head>
    <body><nav>Home Jobs Login</nav><main><h1>Staff Analytics Engineer</h1><p>${filler}</p><ul><li>dbt</li><li>SQL</li></ul><p>$80 - $95 per hour</p></main><footer>© Initech</footer></body></html>`;
  const { job } = jobFromHtml(html, "https://initech.example/jobs/9");
  assert.equal(job.source, "page");
  assert.equal(job.jobTitle, "Staff Analytics Engineer");
  assert.doesNotMatch(job.jobDescription, /Home Jobs Login|© Initech/);
  assert.match(job.jobDescription, /- dbt\n- SQL/);
  assert.deepEqual(job.salary, { min: 80, max: 95, period: "hour", currency: "USD" });

  assert.match(jobFromHtml("<html><body><div id=root></div><script>app()</script></body></html>", "https://www.example.com/x").error, /example\.com didn't show the posting/);
});

test("text helpers: entities, lists and pay ranges", () => {
  assert.equal(htmlToText("<p>R&amp;D &#8211; AI&nbsp;team</p><ul><li>One</li><li>Two</li></ul>"), "R&D – AI team\n\n- One\n- Two");
  assert.deepEqual(salaryFromText("$120k-$150k/yr"), { min: 120000, max: 150000, period: "year", currency: "USD" });
  assert.deepEqual(salaryFromText("$45.50 to $60 hourly"), { min: 45.5, max: 60, period: "hour", currency: "USD" });
  assert.equal(salaryFromText("$5,000 – $4,000"), null);
  assert.equal(salaryFromText("no pay listed"), null);
});

test("POST /api/resume/job-from-url needs sign-in and refuses unsafe links without fetching", async () => {
  await request(app).post("/api/resume/job-from-url").send({ url: "https://jobs.example.com/1" }).expect(401);
  const refused = await agent.post("/api/resume/job-from-url").send({ url: "http://169.254.169.254/latest/meta-data" }).expect(400);
  assert.match(refused.body.message, /public job sites/);
  await agent.post("/api/resume/job-from-url").send({ url: 42 }).expect(400);
});
