import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, Badge, Button, ButtonGroup, Card, Col, Form, Row, Spinner, ToggleButton } from "react-bootstrap";
import { writeCoverLetter } from "../../api/coverLetterApi";
import { getJobInfo } from "../../api/resumeApi";
import { getApplications } from "../../api/jobApplicationApi";
import { CoverLetterIcon } from "../Layout/FeatureIcons";
import JobLinkImport from "../Common/JobLinkImport";
import { STATIC_SITE } from "../../staticSite";
import demoJobs from "../../demo/demoJobs.json";
import { demoAccount } from "../../demo/demoMode";
import "./coverLetter.css";
import { BRAND_OFF } from "../../branding";
import usePdfExport from "../Billing/usePdfExport";
import WatermarkSwitch from "../Billing/WatermarkSwitch";
import ExportError from "../Billing/ExportError";
import SaveForReview from "../Billing/SaveForReview";
import DocumentVersions from "../Billing/DocumentVersions";
import { promptIfProRequired } from "../Billing/upgradePrompt";
import { getDocument } from "../../api/documentsApi";

const JOB_DESCRIPTION_MAX = 8000;
const JOB_DESCRIPTION_MIN = 50;
const LENGTHS = [
  { id: "short", label: "Short", hint: "3 paragraphs, about 180 words" },
  { id: "medium", label: "Medium", hint: "4 paragraphs, about 275 words" },
  { id: "long", label: "Long", hint: "5 paragraphs, about 385 words" }
];
// The last letter stays while the tab is open, so a refresh doesn't lose edits
const SAVED = "uuv-cover-letter";

const today = () => new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

const savedLetter = () => {
  try {
    return JSON.parse(sessionStorage.getItem(SAVED)) || null;
  } catch {
    return null;
  }
};

// The whole letter as plain text, for Copy
const letterText = (letter) => [
  letter.name,
  letter.contact.join(" · "),
  "",
  letter.date,
  "",
  ...letter.recipient,
  ...(letter.recipient.length ? [""] : []),
  letter.greeting,
  "",
  letter.paragraphs.join("\n\n"),
  "",
  letter.closing,
  letter.signature
].join("\n").replace(/\n{3,}/g, "\n\n").trim();

// A text box that grows with its text and reads like the paper around it
function PaperText({ value, onChange, label, className = "" }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      className={`cl-edit ${className}`.trim()}
      value={value}
      rows={1}
      aria-label={label}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

// Paste a job description; get a letter written from the portfolio
export default function CoverLetter() {
  const pdf = usePdfExport("cover-letter");
  const [searchParams] = useSearchParams();
  const fromApplication = searchParams.get("application");
  const [restored] = useState(savedLetter);

  const [jobDescription, setJobDescription] = useState(restored?.form?.jobDescription || "");
  const [details, setDetails] = useState(restored?.form?.details || { company: "", jobTitle: "", hiringManager: "" });
  const [edited, setEdited] = useState({ company: Boolean(restored?.form?.details?.company), jobTitle: Boolean(restored?.form?.details?.jobTitle) });
  const [length, setLength] = useState(restored?.form?.length || "medium");
  const [useAi, setUseAi] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(restored?.result || null);
  const [letter, setLetter] = useState(restored?.letter || null);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  // The letter as a kept document (temporary until saved), and what it was when saved
  const [doc, setDoc] = useState(restored?.doc || null);
  const [savedJson, setSavedJson] = useState(restored?.savedJson || null);
  const openDocumentId = searchParams.get("document");
  const abortRef = useRef(null);

  // From the Job Tracker: that job's description, company and role
  useEffect(() => {
    if (!fromApplication) return undefined;
    let active = true;
    getApplications()
      .then(({ data }) => {
        const job = data.applications.find((item) => item._id === fromApplication);
        if (!active) return;
        if (!job) {
          setNotice("That Job Tracker card wasn't found. Paste the job description below.");
          return;
        }
        setDetails((current) => ({ ...current, company: job.company, jobTitle: job.role }));
        setEdited({ company: true, jobTitle: true });
        // Another job's description mustn't stay behind
        setJobDescription((job.jobDescription || "").slice(0, JOB_DESCRIPTION_MAX));
        setNotice(job.jobDescription
          ? `Filled in from your Job Tracker card: ${job.role} at ${job.company}.`
          : `${job.role} at ${job.company} has no job description saved. Paste it below.`);
      })
      .catch(() => active && setNotice("The Job Tracker couldn't be read. Paste the job description below."));
    return () => {
      active = false;
    };
  }, [fromApplication]);

  // Company and job title: read from the job description until the user types them
  useEffect(() => {
    if (jobDescription.trim().length < JOB_DESCRIPTION_MIN || (edited.company && edited.jobTitle)) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      getJobInfo(jobDescription, controller.signal)
        .then(({ data }) => setDetails((current) => ({
          ...current,
          company: edited.company ? current.company : data.company || "",
          jobTitle: edited.jobTitle ? current.jobTitle : data.title || ""
        })))
        .catch(() => {});
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [jobDescription, edited.company, edited.jobTitle]);

  // Keep the letter and its edits for this tab
  useEffect(() => {
    if (!letter) return;
    sessionStorage.setItem(SAVED, JSON.stringify({ letter, result, doc, savedJson, form: { jobDescription, details, length } }));
  }, [letter, result, doc, savedJson, jobDescription, details, length]);

  // A kept letter from Saved Items, or a restored version
  const openSaved = (content, document) => {
    if (!content?.letter) return;
    const job = content.job || {};
    setResult({ job, match: content.match, aiUsed: content.aiUsed, ai: content.ai, notes: content.notes || [], length: content.length || "medium" });
    setLetter(content.letter);
    setDoc(document);
    setSavedJson(document?.saved ? JSON.stringify(content.letter) : null);
    setEditing(false);
  };

  useEffect(() => {
    if (!openDocumentId) return;
    getDocument(openDocumentId)
      .then(({ data }) => openSaved(data.content, data.document))
      .catch((err) => setError(err.response?.data?.message || "That letter couldn't be opened. It may have expired."));
  }, [openDocumentId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const editDetail = (field, value) => {
    setDetails((current) => ({ ...current, [field]: value }));
    if (field !== "hiringManager") setEdited((current) => ({ ...current, [field]: Boolean(value.trim()) }));
  };

  const write = async (event) => {
    event?.preventDefault();
    setError("");
    setLoading(true);
    setEditing(false);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const { data } = await writeCoverLetter({
        jobDescription: jobDescription.trim(),
        company: details.company.trim(),
        jobTitle: details.jobTitle.trim(),
        hiringManager: details.hiringManager.trim(),
        applicationId: fromApplication || undefined,
        length,
        useAi
      }, controller.signal);
      setResult({ job: data.job, match: data.match, aiUsed: data.aiUsed, ai: data.ai, notes: data.notes || [], length });
      setLetter({ ...data.letter, date: today() });
      setDoc(data.document || null);
      setSavedJson(null);
    } catch (err) {
      if (!controller.signal.aborted && !promptIfProRequired(err)) setError(err.response?.data?.message || "Unable to write the cover letter.");
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  const change = (field, value) => setLetter((current) => ({ ...current, [field]: value }));
  const changeParagraph = (index, value) => setLetter((current) => ({ ...current, paragraphs: current.paragraphs.map((text, at) => (at === index ? value : text)) }));
  const removeParagraph = (index) => setLetter((current) => ({ ...current, paragraphs: current.paragraphs.filter((_, at) => at !== index) }));
  const addParagraph = () => setLetter((current) => ({ ...current, paragraphs: [...current.paragraphs, ""] }));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(letterText(letter));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copying isn't allowed here. Select the letter and copy it instead.");
    }
  };

  // Download as PDF, named "{name} - Cover Letter - {company}"; edit mode ends first
  const exportPdf = () => {
    setEditing(false);
    const company = result?.job?.company;
    const name = [letter.name, "Cover Letter", company].filter(Boolean).join(" - ");
    return pdf.run(name, () => new Promise((resolve) => setTimeout(resolve, 50)));
  };

  const clear = () => {
    sessionStorage.removeItem(SAVED);
    setLetter(null);
    setResult(null);
    setDoc(null);
    setSavedJson(null);
    setEditing(false);
  };

  const sampleJobs = STATIC_SITE ? (demoJobs[demoAccount()] || Object.values(demoJobs).flat()) : [];
  const tooShort = jobDescription.trim().length < JOB_DESCRIPTION_MIN;

  return (
    <div className="cl-page">
      <div className="mb-4">
        <h2 className="mb-1"><CoverLetterIcon className="me-2" />Cover Letter</h2>
        <p className="text-muted mb-0">
          Paste a job description and get a letter written from your real experience and projects. It uses the same matching as JobPilot, so every claim comes from your portfolio.
        </p>
      </div>

      {notice && <Alert variant="info" dismissible onClose={() => setNotice("")}>{notice}</Alert>}

      <Card className="shadow-sm mb-4">
        <Card.Body>
          <Form onSubmit={write}>
            <Row className="g-3">
              <Col lg={7}>
                <JobLinkImport
                  id="cl-job-link"
                  className="mb-2"
                  onJob={(job) => {
                    setJobDescription(job.jobDescription.slice(0, JOB_DESCRIPTION_MAX));
                    setDetails((current) => ({ ...current, company: job.company || current.company, jobTitle: job.jobTitle || current.jobTitle }));
                    setEdited({ company: Boolean(job.company), jobTitle: Boolean(job.jobTitle) });
                  }}
                />
                {sampleJobs.length > 0 && (
                  <Form.Group controlId="cl-sample-job" className="mb-2">
                    <Form.Label className="small fw-semibold">Try a sample job</Form.Label>
                    <Form.Select defaultValue="" onChange={(event) => {
                      if (!event.target.value) return;
                      setJobDescription(event.target.value);
                      setDetails((current) => ({ ...current, company: "", jobTitle: "" }));
                      setEdited({ company: false, jobTitle: false });
                    }}>
                      <option value="">Choose one, or paste your own</option>
                      {sampleJobs.map((job) => <option key={job.label} value={job.description}>{job.label}</option>)}
                    </Form.Select>
                  </Form.Group>
                )}
                <Form.Group controlId="cl-job-description">
                  <Form.Label className="small fw-semibold">Job description</Form.Label>
                  <Form.Control
                    as="textarea"
                    rows={11}
                    value={jobDescription}
                    maxLength={JOB_DESCRIPTION_MAX}
                    placeholder="Paste the full job post: the role, responsibilities and requirements"
                    onChange={(event) => setJobDescription(event.target.value)}
                  />
                  <Form.Text>{jobDescription.length.toLocaleString("en-US")} / {JOB_DESCRIPTION_MAX.toLocaleString("en-US")} characters</Form.Text>
                </Form.Group>
              </Col>
              <Col lg={5}>
                <Form.Group controlId="cl-company" className="mb-2">
                  <Form.Label className="small fw-semibold">Company <span className="fw-normal text-muted">(optional)</span></Form.Label>
                  <Form.Control value={details.company} maxLength={120} placeholder="Read from the job description" onChange={(event) => editDetail("company", event.target.value)} />
                </Form.Group>
                <Form.Group controlId="cl-job-title" className="mb-2">
                  <Form.Label className="small fw-semibold">Job title <span className="fw-normal text-muted">(optional)</span></Form.Label>
                  <Form.Control value={details.jobTitle} maxLength={150} placeholder="Read from the job description" onChange={(event) => editDetail("jobTitle", event.target.value)} />
                </Form.Group>
                <Form.Group controlId="cl-hiring-manager" className="mb-3">
                  <Form.Label className="small fw-semibold">Hiring manager <span className="fw-normal text-muted">(optional)</span></Form.Label>
                  <Form.Control value={details.hiringManager} maxLength={80} placeholder="e.g. Ms. Rivera" onChange={(event) => editDetail("hiringManager", event.target.value)} />
                  <Form.Text>Used in the greeting. Without it: "Dear (company) Hiring Team".</Form.Text>
                </Form.Group>

                <div className="small fw-semibold mb-1" id="cl-length-label">Length</div>
                <ButtonGroup className="w-100 mb-1" aria-labelledby="cl-length-label">
                  {LENGTHS.map((option) => (
                    <ToggleButton
                      key={option.id}
                      id={`cl-length-${option.id}`}
                      type="radio"
                      name="cl-length"
                      variant="outline-primary"
                      value={option.id}
                      checked={length === option.id}
                      onChange={() => setLength(option.id)}
                    >
                      {option.label}
                    </ToggleButton>
                  ))}
                </ButtonGroup>
                <Form.Text className="d-block mb-3">{LENGTHS.find((option) => option.id === length).hint}</Form.Text>

                <Form.Check
                  type="switch"
                  id="cl-use-ai"
                  className="mb-3"
                  checked={useAi}
                  onChange={(event) => setUseAi(event.target.checked)}
                  label={<span className="small">Write with Udovra when it's available <span className="text-muted">(otherwise, by rules from your portfolio)</span></span>}
                />

                <Button type="submit" className="w-100" disabled={loading || tooShort}>
                  {loading ? <><Spinner size="sm" className="me-2" />Writing your letter…</> : <><i className="bi bi-pen me-2" aria-hidden="true" />{letter ? "Write a new letter" : "Write the letter"}</>}
                </Button>
                {tooShort && <Form.Text className="d-block mt-1">Paste at least {JOB_DESCRIPTION_MIN} characters of the job description.</Form.Text>}
              </Col>
            </Row>
          </Form>
        </Card.Body>
      </Card>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}

      {letter && result && (
        <Row className="g-4">
          <Col xl={8}>
            <div className="cl-toolbar d-flex flex-wrap align-items-center gap-2 mb-2">
              <Badge bg={result.aiUsed ? "primary" : "secondary"} className="me-auto">
                <i className={`bi ${result.aiUsed ? "bi-stars" : "bi-gear"} me-1`} aria-hidden="true" />
                {result.aiUsed ? "Written by Udovra, checked against your portfolio" : "Written by rules from your portfolio"}
              </Badge>
              <Button size="sm" variant={editing ? "primary" : "outline-primary"} onClick={() => setEditing((on) => !on)}>
                <i className={`bi ${editing ? "bi-check2" : "bi-pencil"} me-1`} aria-hidden="true" />{editing ? "Done" : "Edit"}
              </Button>
              <Button size="sm" variant="outline-secondary" onClick={copy}>
                <i className={`bi ${copied ? "bi-clipboard-check" : "bi-clipboard"} me-1`} aria-hidden="true" />{copied ? "Copied" : "Copy"}
              </Button>
              <Button size="sm" variant="outline-secondary" onClick={exportPdf} disabled={pdf.busy}>
                <i className={`bi ${pdf.busy ? "bi-hourglass-split" : "bi-filetype-pdf"} me-1`} aria-hidden="true" />{pdf.busy ? "Making PDF…" : "Export PDF"}
              </Button>
              <Button size="sm" variant="outline-danger" onClick={clear} aria-label="Clear the letter">
                <i className="bi bi-x-lg" aria-hidden="true" />
              </Button>
              <div className="w-100 d-flex flex-wrap align-items-center gap-2">
                <SaveForReview
                  kind="document"
                  id={doc?.id}
                  saved={doc?.saved}
                  expiresAt={doc?.expiresAt}
                  dirty={Boolean(doc?.saved && savedJson !== null && savedJson !== JSON.stringify(letter))}
                  getContent={() => ({ ...result, letter })}
                  onSaved={(data) => {
                    setDoc(data.document || { ...doc, saved: true, expiresAt: null });
                    setSavedJson(JSON.stringify(letter));
                  }}
                />
                <DocumentVersions kind="cover-letter" current={doc} onRestore={openSaved} className="btn-sm" />
                <div className="ms-auto"><WatermarkSwitch /></div>
              </div>
            </div>
            <ExportError message={pdf.error} onClose={pdf.clearError} />

            <article className={`cl-paper${editing ? " cl-editing" : ""}`} aria-label="Your cover letter">
              <header className="cl-head">
                {editing ? <PaperText className="cl-name" value={letter.name} label="Your name" onChange={(value) => change("name", value)} /> : <h1 className="cl-name">{letter.name}</h1>}
                {editing
                  ? <PaperText className="cl-contact" value={letter.contact.join(" · ")} label="Contact details" onChange={(value) => change("contact", value.split(/\s*·\s*/))} />
                  : letter.contact.length > 0 && <div className="cl-contact">{letter.contact.join(" · ")}</div>}
              </header>

              {editing ? <PaperText value={letter.date} label="Date" onChange={(value) => change("date", value)} /> : <p className="cl-date">{letter.date}</p>}
              {editing
                ? <PaperText value={letter.recipient.join("\n")} label="Recipient" onChange={(value) => change("recipient", value.split("\n"))} />
                : letter.recipient.length > 0 && <p className="cl-recipient">{letter.recipient.map((line, index) => <span key={index}>{line}<br /></span>)}</p>}

              {editing ? <PaperText value={letter.greeting} label="Greeting" onChange={(value) => change("greeting", value)} /> : <p>{letter.greeting}</p>}

              {letter.paragraphs.map((text, index) => (editing ? (
                <div key={index} className="cl-edit-paragraph">
                  <PaperText value={text} label={`Paragraph ${index + 1}`} onChange={(value) => changeParagraph(index, value)} />
                  <button type="button" className="cl-remove" onClick={() => removeParagraph(index)} aria-label={`Remove paragraph ${index + 1}`} title="Remove this paragraph">
                    <i className="bi bi-x" aria-hidden="true" />
                  </button>
                </div>
              ) : text.trim() && <p key={index} className="cl-body">{text}</p>))}
              {editing && (
                <button type="button" className="btn btn-sm btn-link p-0 mb-3 cl-add" onClick={addParagraph}>
                  <i className="bi bi-plus-lg me-1" aria-hidden="true" />Add a paragraph
                </button>
              )}

              {editing ? <PaperText value={letter.closing} label="Closing" onChange={(value) => change("closing", value)} /> : <p className="cl-closing">{letter.closing}</p>}
              {editing ? <PaperText value={letter.signature} label="Signature" onChange={(value) => change("signature", value)} /> : <p className="cl-signature">{letter.signature}</p>}
            </article>
          </Col>

          <Col xl={4}>
            <Card className="shadow-sm cl-side">
              <Card.Body>
                <h3 className="h6 mb-1">{result.job.jobTitle || "This job"}{result.job.company ? ` at ${result.job.company}` : ""}</h3>
                {typeof result.match.overall === "number" && (
                  <p className="small text-muted mb-3">Your portfolio matches about <strong>{result.match.overall}%</strong> of it. <Link to="/dashboard/resume-match">Check a resume in JobPilot</Link></p>
                )}

                <h4 className="cl-side-title"><i className="bi bi-check2-circle text-success me-1" aria-hidden="true" />What the letter draws on</h4>
                {result.match.used.length ? (
                  <ul className="cl-list">
                    {result.match.used.map((item) => <li key={`${item.requirement}-${item.from}`}><strong>{item.requirement}</strong><span className="text-muted"> from {item.from}</span></li>)}
                  </ul>
                ) : <p className="small text-muted">None of the job's requirements matched a bullet, so the letter uses your latest work.</p>}

                {result.match.gaps.length > 0 && (
                  <>
                    <h4 className="cl-side-title"><i className="bi bi-exclamation-circle text-warning me-1" aria-hidden="true" />Required, not in your portfolio</h4>
                    <ul className="cl-list">{result.match.gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul>
                    <p className="small text-muted mb-0">The letter doesn't claim these. If you do have them, add them to your portfolio and write the letter again.</p>
                  </>
                )}

                {result.notes.length > 0 && (
                  <div className="small text-muted mt-3">
                    {result.notes.map((note) => <p key={note} className="mb-1"><i className="bi bi-info-circle me-1" aria-hidden="true" />{note}</p>)}
                  </div>
                )}
                {!result.aiUsed && useAi && result.ai && !result.ai.available && result.ai.message && (
                  <p className="small text-muted mt-2 mb-0"><i className="bi bi-info-circle me-1" aria-hidden="true" />{BRAND_OFF}, so the letter was put together from your evidence by rules.</p>
                )}
              </Card.Body>
            </Card>
          </Col>
        </Row>
      )}
    </div>
  );
}
