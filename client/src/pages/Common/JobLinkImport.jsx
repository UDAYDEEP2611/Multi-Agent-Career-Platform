import { useEffect, useRef, useState } from "react";
import { Button, Form, InputGroup, Spinner } from "react-bootstrap";
import { getJobFromUrl } from "../../api/resumeApi";

const SOURCES = {
  structured: "its job listing data",
  greenhouse: "Greenhouse",
  lever: "Lever",
  page: "the page's text, so check it"
};

const hostOf = (link) => {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "the page";
  }
};

// A job posting's link -> onJob(job, url), where job is { jobTitle, company,
// location, employmentType, datePosted, salary, jobDescription, source }.
// Used by the Cover Letter Writer, JobPilot, CV Maker and the Job Tracker.
export default function JobLinkImport({ id, onJob, initialUrl = "", label = "Job posting link", hint, className = "" }) {
  const [url, setUrl] = useState(initialUrl);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const read = async () => {
    if (!url.trim() || loading) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setMessage(null);
    try {
      const { data } = await getJobFromUrl(url.trim(), controller.signal);
      const { job } = data;
      onJob(job, data.url);
      const what = [job.jobTitle, job.company && `at ${job.company}`].filter(Boolean).join(" ");
      setMessage({ ok: true, text: `Filled in${what ? ` ${what}` : ""} from ${hostOf(data.url)}, read from ${SOURCES[job.source] || "the page"}.` });
    } catch (error) {
      if (!controller.signal.aborted) setMessage({ ok: false, text: error.response?.data?.message || "That job posting couldn't be read. Paste the job description instead." });
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  return (
    <Form.Group controlId={id} className={className}>
      <Form.Label className="small fw-semibold">{label} <span className="fw-normal text-muted">(optional)</span></Form.Label>
      <InputGroup size="sm">
        <InputGroup.Text><i className="bi bi-link-45deg" aria-hidden="true" /></InputGroup.Text>
        <Form.Control
          type="url"
          inputMode="url"
          value={url}
          maxLength={2000}
          placeholder="https://… a job post on Greenhouse, Lever, Ashby or a careers page"
          onChange={(event) => setUrl(event.target.value)}
          // Enter reads the link instead of sending the form around it
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              read();
            }
          }}
        />
        <Button variant="outline-primary" onClick={read} disabled={loading || !url.trim()}>
          {loading ? <><Spinner size="sm" className="me-1" />Reading…</> : <><i className="bi bi-download me-1" aria-hidden="true" />Get details</>}
        </Button>
      </InputGroup>
      {message
        ? <Form.Text className={message.ok ? "text-success" : "text-danger"} role="status"><i className={`bi ${message.ok ? "bi-check-circle" : "bi-exclamation-circle"} me-1`} aria-hidden="true" />{message.text}</Form.Text>
        : <Form.Text>{hint || "Fills in the job description, company and title. Sites that need a sign-in (LinkedIn, Indeed) can't be read: paste the description instead."}</Form.Text>}
    </Form.Group>
  );
}
