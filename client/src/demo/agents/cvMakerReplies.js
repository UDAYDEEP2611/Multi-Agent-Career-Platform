import { generateCv, parseOptions, parseRevision, pickSource, rescoreMatch, reviseCv } from "../../../../server/services/resume/cvMaker";
import { refitSummary } from "../../../../server/services/resume/summaryFit";
import { parseLetterRequest, writeCoverLetter } from "../../../../server/services/resume/coverLetter";
import { gather, saveStore } from "../demoStore";
import { recordGenerated } from "../demoKeeping";
import { openAccount } from "./current";
import { createOllamaLlm, ollamaStatus } from "./shims/ollama";

// CV Maker in the demo: the server's own steps (services/resume/cvMaker.js) on
// the demo person's data, with the AI proxy as the language model when it's
// available.

const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// The AI as CV Maker shows it
async function aiStatus() {
  const status = await ollamaStatus();
  return status.available
    ? { available: true, model: status.model, message: "" }
    : { available: false, model: "", message: "The AI isn't available right now, so the resume is built from your portfolio as written." };
}

// GET /api/resume/sources, POST /api/resume/summary-fit and /match, and the
// Cover Letter Writer (POST /api/cover-letter): { status, body } or null
export async function cvMakerReply(store, account, method, path, body) {
  openAccount(account, store);
  if (method === "get" && path === "/api/resume/sources") return { status: 200, body: { success: true, sources: gather(store, "resume"), ai: await aiStatus() } };
  if (method === "post" && path === "/api/resume/summary-fit") {
    const { resume, summary, targetWords, feedback } = body || {};
    const words = Number(targetWords);
    if (!resume || typeof summary !== "string" || !summary.trim() || !Number.isInteger(words) || words < 30 || words > 160) {
      return { status: 400, body: { success: false, message: "Send the summary to rephrase" } };
    }
    if (!(await aiStatus()).available) return { status: 503, body: { success: false, message: "The AI isn't available right now." } };
    const result = await refitSummary({ llm: createOllamaLlm(), resume, summary: summary.trim(), targetWords: words, feedback: typeof feedback === "string" ? feedback.slice(0, 300) : "" });
    return result.error ? { status: 422, body: { success: false, message: result.error } } : { status: 200, body: { success: true, summary: result.summary } };
  }
  if (method === "post" && path === "/api/cover-letter") {
    const request = parseLetterRequest(body);
    if (request.error) return { status: 400, body: { success: false, message: request.error } };
    const ai = request.useAi ? await aiStatus() : { available: false, model: "", message: "The AI is off for this letter." };
    if (!ai.available && request.useAi) ai.message = "The AI isn't available right now, so the letter is written from your portfolio by rules.";
    const result = await writeCoverLetter({ source: gather(store, "resume"), request, llm: ai.available ? createOllamaLlm() : null });
    // Kept as a temporary document, as on the server
    const document = recordGenerated(store, account, "cover-letter", result, { title: result.job?.jobTitle || request.jobTitle, company: result.job?.company || request.company, applicationId: body?.applicationId });
    return { status: 200, body: { success: true, ...result, ai, document } };
  }
  if (method === "post" && path === "/api/resume/match") {
    const { match, error } = await rescoreMatch(body);
    return error ? { status: 400, body: { success: false, message: error } } : { status: 200, body: { success: true, match } };
  }
  return null;
}

// POST /api/resume/generate and /revise: a Response streaming the same events
// as the server ("progress", then "result", "clarify" or "error")
export async function cvMakerStream(store, account, path, body, signal) {
  openAccount(account, store);
  const { options, ids, error } = parseOptions(body);
  if (error) return json(400, { success: false, message: error });
  const revising = path.endsWith("/revise");
  const revision = revising ? parseRevision(body) : null;
  if (revision?.error) return json(400, { success: false, message: revision.error });
  const ai = await aiStatus();
  if ((revising || options.useAi) && !ai.available) return json(503, { success: false, message: ai.message });

  const source = pickSource(gather(store, "resume"), options, ids);
  const llm = revising || options.useAi ? createOllamaLlm() : null;
  const encoder = new TextEncoder();

  return new Response(new ReadableStream({
    async start(controller) {
      const write = (event, data) => controller.enqueue(encoder.encode(sse(event, data)));
      // The built resume is kept as a temporary document, as on the server
      const send = (event, data) => {
        write(event, data);
        if (event !== "result") return;
        const document = recordGenerated(store, account, "resume", data, { title: body.targetTitle, company: body.company, applicationId: body.applicationId });
        saveStore(account);
        write("document", document);
      };
      try {
        if (revising) await reviseCv({ source, options, revision, llm, signal, send });
        else await generateCv({ source, options, llm, signal, send });
      } catch (buildError) {
        if (!signal?.aborted) {
          console.error("Demo CV Maker error:", buildError);
          send("error", { message: `Unable to ${revising ? "revise" : "build"} the resume. Please try again.` });
        }
      } finally {
        controller.close();
      }
    }
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}
