import WATERMARK from "../../server/services/exports/watermark.json";

// The product's names and the wording the pages share, in one place.
// UltraUnityVerse is the platform; Udovra is the intelligence inside it,
// and the parts of Udovra that each do one job are its specialists.
// The server keeps the same names in server/utils/branding.js (its
// messages and the demo's come from there).

export const PLATFORM = "UltraUnityVerse";
export const BRAND = "Udovra";
export const TAGLINE = "Intelligence, Unified.";
export const POWERED_BY = `Powered by ${BRAND}`;

// While Udovra works on something
export const WORKING_TITLE = `${BRAND} is working on it`;
export const LONG_WAIT = "This may take up to a minute.";
export const QUICK_WAIT = "This takes a few seconds.";
export const workingSubtitle = (seconds, wait = LONG_WAIT) => `${seconds}s · ${wait}`;

// Whether Udovra's writing is on, for the status badges
export const brandStatus = (ai) => (ai?.available ? `${BRAND} is on` : `${BRAND} is off: built-in rules only`);
export const BRAND_OFF = `${BRAND} isn't available right now`;

// A reply from the server that names the model or the local setup is said in plain words
export const brandOffline = (ai) => (ai?.available ? "" : BRAND_OFF);

// Where a saved summary came from: older ones were marked "AI · …"
export const originLabel = (origin = "") => String(origin).replace(/^AI · /, `${BRAND} · `);

// A step from "how it was done", said without the inner workings. The
// server keeps the technical wording for its logs; this changes only what
// the page shows. Whole phrases, in order: most specific first.
const STEP_WORDING = [
  [/^Planned in-process \(the Portfolio Designer A2A agent wasn't reachable;[^)]*\)/, "Planned by the built-in designer"],
  [/^The Portfolio Designer agent planned it over A2A \([^)]*\)/, `${BRAND}'s portfolio designer planned it`],
  [/^The Portfolio Designer agent picked the colour over A2A/, `${BRAND}'s portfolio designer picked the colour`],
  [/\(([^;)]*); the A2A agent wasn't reachable\)/, "($1)"],
  [/^The models weren't sure \(([^)]*)\); the language model picked/, `${BRAND} took a closer look and picked`],
  [/^No embedding model running: the chunks are found by keyword \(BM25\) until one is$/, "Passages can be found by their words for now"],
  [/^The embedding model didn't answer: the chunks are found by keyword \(BM25\) for now$/, "Passages can be found by their words for now"],
  [/^Embedded every chunk with .*$/, "Indexed every passage so it can be found by meaning"],
  [/hybrid \(BM25 \+ [^)]*\)/g, "meaning-and-keyword"],
  [/keyword \(BM25\)/g, "keyword"],
  [/ and (\d+) GraphRAG facts/g, " and $1 linked facts"],
  [/^GraphRAG followed /, "Followed "],
  [/^GraphRAG: /, "Knowledge graph: "],
  [/^GraphRAG found /, `${BRAND} found `],
  [/ with the MCP tool \w+/g, ""],
  [/ through MCP\b/g, ""],
  [/\s*\(MCP \w+\)/g, ""],
  [/\s*\(LangChain \+ Ollama\)/g, ""],
  [/^No language model running/, `${BRAND}'s writing was off`],
  [/\b[Tt]he language model's\b/g, `${BRAND}'s`],
  [/\b[Tt]he language model\b/g, BRAND],
  [/\blanguage model\b/g, BRAND],
  [/^The trained models read it as/, `${BRAND} read it as`],
  [/^(trained models|[\w-]+ classifier) (\d+%)/, `${BRAND} read it: $2`],
  [/^NLP: (\w)/, (match, first) => first.toUpperCase()],
  [/\bin-process\b/g, "by the built-in rules"],
  // "(92%; tfidf: entry, nb: entry; intent model v3)" -> "(92%)"
  [/(\d+%)(;[^)]*)\)/g, "$1)"]
];
export const plainStep = (step) => STEP_WORDING.reduce((text, [pattern, to]) => text.replace(pattern, to), String(step || ""));

// The UltraUnityVerse logo. Every page shows it through <BrandLogo />;
// the files live in client/public, the untouched master in client/brand.
export const LOGO_FILE = "uuv-logo.png";
export const LOGO_ALT = `${PLATFORM} logo`;

// The trademark on printed pages, from the same settings the server stamps
// into downloaded PDFs (server/services/exports/watermark.json). Drawn as a
// picture (see PrintMark.jsx), so ATS systems and copy-paste never pick it up.
export const PRINT_MARK = {
  text: WATERMARK.text,
  fontFamily: "Helvetica, Arial, sans-serif",
  fontWeight: 400,
  sizePt: WATERMARK.sizePt,
  color: WATERMARK.color.join(", "),
  opacity: WATERMARK.opacity,
  right: `${WATERMARK.rightIn}in`,
  bottom: "0.12in"
};
