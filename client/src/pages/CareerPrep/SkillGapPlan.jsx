import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, Badge, Button, Card, Col, Form, ListGroup, ProgressBar, Row, Spinner } from "react-bootstrap";
import { createSkillPlan, deleteSkillPlan, getSkillPlan, getSkillPlans, setPlanStep } from "../../api/careerPrepApi";
import { createUserSkill } from "../../api/userSkillApi";
import { PipelineRunning, PipelineTrace } from "./careerPrepParts";
import { errorText, shortDate } from "./careerPrepText";
import { LONG_WAIT, QUICK_WAIT } from "../../branding";
import SaveForReview from "../Billing/SaveForReview";
import { expiryDate } from "../Billing/storageStore";
import { promptIfProRequired } from "../Billing/upgradePrompt";

const JOB_DESCRIPTION_MIN = 50;
const STEP_ICONS = { learn: "bi-book", build: "bi-hammer", certify: "bi-patch-check", show: "bi-person-badge" };
const STEP_LABELS = { learn: "Learn", build: "Build", certify: "Certify", show: "Show it" };
const AGENTS = [
  ["Collector", "Finds the missing skills, minus ones your portfolio already shows"],
  ["Researcher", "Finds courses, certifications and example projects for each"],
  ["Planner", "Suggests a project for each skill, built on your own work"],
  ["Scheduler", "Puts the steps in order, by week, at your hours a week"]
];
const FROM = [
  { id: "check", label: "A Resume Check", icon: "bi-bullseye" },
  { id: "job", label: "A job", icon: "bi-briefcase" },
  { id: "skills", label: "Skills I type", icon: "bi-keyboard" }
];

function StepRow({ step, onToggle, busy }) {
  return (
    <ListGroup.Item className={`cp-step${step.done ? " cp-step-done" : ""}`}>
      <div className="d-flex gap-2">
        <Form.Check
          id={`cp-step-${step.id}`}
          className="mt-1"
          checked={step.done}
          disabled={busy}
          onChange={(event) => onToggle(step, event.target.checked)}
          aria-label={`Done: ${step.title}`}
        />
        <div className="flex-grow-1 min-w-0">
          <div className="d-flex flex-wrap align-items-center gap-1">
            <Badge bg="light" text="dark" className="border"><i className={`bi ${STEP_ICONS[step.kind]} me-1`} aria-hidden="true" />{STEP_LABELS[step.kind]}</Badge>
            {step.url ? (
              <a href={step.url} target="_blank" rel="noopener noreferrer" className="fw-semibold cp-step-title">{step.title}<i className="bi bi-box-arrow-up-right ms-1 small" aria-hidden="true" /></a>
            ) : <span className="fw-semibold cp-step-title">{step.title}</span>}
            {step.optional && <Badge bg="light" text="secondary" className="border">Optional</Badge>}
            {step.ai && <Badge bg="light" text="primary" className="border"><i className="bi bi-stars me-1" aria-hidden="true" />Udovra idea</Badge>}
            <span className="small text-muted ms-auto text-nowrap">Week {step.week} · ~{step.hours}h</span>
          </div>
          {step.detail && <div className="small text-muted mt-1">{step.detail}</div>}
          {step.tasks?.length > 0 && <ol className="small mb-1 mt-1 ps-3">{step.tasks.map((task) => <li key={task}>{task}</li>)}</ol>}
          {step.examples?.length > 0 && (
            <div className="small mt-1">
              <span className="text-muted">Examples on GitHub: </span>
              {step.examples.map((example) => (
                <a key={example.url} href={example.url} target="_blank" rel="noopener noreferrer" className="me-2" title={example.note}><i className="bi bi-github me-1" aria-hidden="true" />{example.title}</a>
              ))}
            </div>
          )}
          {step.done && step.doneAt && <div className="small text-success mt-1"><i className="bi bi-check2 me-1" aria-hidden="true" />Done {shortDate(step.doneAt)}</div>}
        </div>
      </div>
    </ListGroup.Item>
  );
}

function PlanView({ plan, onChange, onDelete }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [added, setAdded] = useState({});

  const toggle = async (step, done) => {
    setBusy(step.id);
    setError("");
    try {
      onChange((await setPlanStep(plan._id, step.id, done)).data.plan);
    } catch (requestError) {
      setError(errorText(requestError, "That step couldn't be saved."));
    } finally {
      setBusy("");
    }
  };

  // A finished skill goes on the Skills page
  const addSkill = async (name) => {
    try {
      await createUserSkill({ name });
      setAdded((current) => ({ ...current, [name]: "added" }));
    } catch (requestError) {
      const message = errorText(requestError, "");
      setAdded((current) => ({ ...current, [name]: /already|exists/i.test(message) ? "added" : message || "It couldn't be added." }));
    }
  };

  const { progress } = plan;
  return (
    <div>
      <div className="d-flex flex-wrap align-items-start gap-2 mb-2">
        <div className="me-auto">
          <h4 className="mb-1">{plan.title}</h4>
          <div className="small text-muted">
            About {plan.weeks} week{plan.weeks === 1 ? "" : "s"} at {plan.hoursPerWeek} hours a week · {plan.skills.length} skill{plan.skills.length === 1 ? "" : "s"} · {shortDate(plan.createdAt)}
            {plan.saved ? " · saved for review" : plan.expiresAt ? ` · kept until ${expiryDate(plan.expiresAt)}` : ""}
          </div>
        </div>
        <SaveForReview kind="skill-plan" id={plan._id} saved={plan.saved} expiresAt={plan.expiresAt} onSaved={() => onChange({ ...plan, saved: true, expiresAt: null, savedAt: new Date().toISOString() })} />
        <Button size="sm" variant="outline-danger" onClick={onDelete}><i className="bi bi-trash me-1" aria-hidden="true" />Delete</Button>
      </div>

      <Card className="shadow-sm mb-3">
        <Card.Body className="py-2">
          <div className="d-flex justify-content-between small mb-1">
            <span className="fw-semibold">Progress</span>
            <span>{progress.percent}% · {progress.hoursDone} of {progress.hoursTotal} hours · {progress.skillsDone}/{plan.skills.length} skills done</span>
          </div>
          <ProgressBar now={progress.percent} variant={progress.percent === 100 ? "success" : "primary"} style={{ height: 8 }} aria-label={`${progress.percent}% done`} />
        </Card.Body>
      </Card>

      <PipelineTrace steps={plan.steps} notes={plan.notes} aiUsed={plan.aiUsed} />
      {error && <Alert variant="danger" className="small mt-2" dismissible onClose={() => setError("")}>{error}</Alert>}

      {plan.skills.map((skill) => {
        const required = skill.steps.filter((step) => !step.optional);
        const finished = required.every((step) => step.done);
        const state = added[skill.name];
        return (
          <Card key={skill.id} className="shadow-sm mt-3">
            <Card.Header className="d-flex flex-wrap align-items-center gap-2">
              <span className="fw-semibold">{skill.name}</span>
              <Badge bg={skill.importance === "required" ? "danger" : "secondary"}>{skill.importance === "required" ? "Required" : "Preferred"}</Badge>
              <span className="small text-muted">{skill.group}</span>
              <span className="small ms-auto">{required.filter((step) => step.done).length}/{required.length} steps</span>
            </Card.Header>
            <div className="small text-muted px-3 pt-2">Why: {skill.why}</div>
            <ListGroup variant="flush">
              {skill.steps.map((step) => <StepRow key={step.id} step={step} busy={busy === step.id} onToggle={toggle} />)}
            </ListGroup>
            {finished && (
              <Card.Footer className="small d-flex flex-wrap align-items-center gap-2">
                <i className="bi bi-trophy text-success" aria-hidden="true" />
                <span>You've finished {skill.name}.</span>
                {state === "added" ? (
                  <span className="text-success">It's on your <Link to="/dashboard/skills">Skills page</Link>.</span>
                ) : (
                  <Button size="sm" variant="success" onClick={() => addSkill(skill.name)}>Add {skill.name} to my Skills</Button>
                )}
                {state && state !== "added" && <span className="text-danger">{state}</span>}
              </Card.Footer>
            )}
          </Card>
        );
      })}
    </div>
  );
}

export default function SkillGapPlan({ applications, fromApplication, fromCheck, checks, aiAvailable, maxPlans }) {
  const [from, setFrom] = useState(fromCheck ? "check" : fromApplication ? "job" : checks.length ? "check" : "skills");
  const [logId, setLogId] = useState(fromCheck || checks[0]?.id || "");
  const [applicationId, setApplicationId] = useState(fromApplication || "");
  const [jobDescription, setJobDescription] = useState("");
  const [skills, setSkills] = useState("");
  const [target, setTarget] = useState("");
  const [hoursPerWeek, setHoursPerWeek] = useState(6);
  const [useAi, setUseAi] = useState(true);
  const [plans, setPlans] = useState([]);
  const [current, setCurrent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [error, setError] = useState("");
  // ?plan=<id> (from Saved Items) opens that plan
  const [searchParams] = useSearchParams();
  const linkedPlan = searchParams.get("plan");
  const abortRef = useRef(null);

  useEffect(() => {
    let active = true;
    getSkillPlans()
      .then(({ data }) => {
        if (!active) return;
        setPlans(data.plans);
        const first = linkedPlan || (!fromCheck && !fromApplication && data.plans[0]?._id);
        if (first) getSkillPlan(first).then((reply) => active && setCurrent(reply.data.plan)).catch(() => {});
      })
      .catch((requestError) => active && setError(errorText(requestError, "Your skill plans couldn't be loaded.")))
      .finally(() => active && setListLoading(false));
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [fromCheck, fromApplication, linkedPlan]);

  const check = checks.find((item) => item.id === logId);
  const card = applications.find((item) => item._id === applicationId);
  const ready = from === "check" ? Boolean(check) : from === "job" ? Boolean(card?.hasDescription) || jobDescription.trim().length >= JOB_DESCRIPTION_MIN : skills.trim().length > 0;

  const build = async (event) => {
    event.preventDefault();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    const body = { from, target, hoursPerWeek: Number(hoursPerWeek), useAi };
    if (from === "check") body.logId = logId;
    if (from === "job") Object.assign(body, card ? { applicationId } : { jobDescription });
    if (from === "skills") body.skills = skills;
    try {
      const { data } = await createSkillPlan(body, controller.signal);
      setCurrent(data.plan);
      setPlans((list) => [data.plan, ...list]);
    } catch (requestError) {
      if (!controller.signal.aborted && !promptIfProRequired(requestError)) setError(errorText(requestError, "The plan couldn't be made. Please try again."));
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  const open = async (planId) => {
    setError("");
    try {
      setCurrent((await getSkillPlan(planId)).data.plan);
    } catch (requestError) {
      setError(errorText(requestError, "That plan couldn't be opened."));
    }
  };

  const remove = async () => {
    if (!current || !window.confirm(`Delete the plan "${current.title}" and its progress?`)) return;
    try {
      await deleteSkillPlan(current._id);
      setPlans((list) => list.filter((item) => item._id !== current._id));
      setCurrent(null);
    } catch (requestError) {
      setError(errorText(requestError, "It couldn't be deleted."));
    }
  };

  const changed = (plan) => {
    setCurrent(plan);
    setPlans((list) => list.map((item) => (item._id === plan._id ? { ...item, progress: plan.progress, saved: plan.saved, expiresAt: plan.expiresAt } : item)));
  };

  return (
    <Row className="g-4">
      <Col lg={4}>
        <Card className="shadow-sm mb-3">
          <Card.Body>
            <Form onSubmit={build}>
              <fieldset className="mb-3">
                <legend className="small fw-semibold mb-1 fs-6">Missing skills from</legend>
                {FROM.map((option) => (
                  <Form.Check
                    key={option.id}
                    type="radio"
                    id={`cp-from-${option.id}`}
                    name="cp-from"
                    checked={from === option.id}
                    onChange={() => setFrom(option.id)}
                    label={<><i className={`bi ${option.icon} me-1 text-primary`} aria-hidden="true" />{option.label}</>}
                  />
                ))}
              </fieldset>

              {from === "check" && (checks.length ? (
                <Form.Group controlId="cp-check" className="mb-2">
                  <Form.Label className="small fw-semibold">Resume Check <span className="fw-normal text-muted">(from your Log Book)</span></Form.Label>
                  <Form.Select value={logId} onChange={(event) => setLogId(event.target.value)}>
                    {checks.map((item) => <option key={item.id} value={item.id}>{[item.jobTitle || "Untitled job", item.company].filter(Boolean).join(" at ")} · {shortDate(item.createdAt)}</option>)}
                  </Form.Select>
                  {check && <Form.Text>Missing: {check.skills.join(", ")}</Form.Text>}
                </Form.Group>
              ) : (
                <Alert variant="light" className="small border">
                  No Resume Check in your Log Book has missing skills (unsaved entries are kept 24 hours on Free, 72 on Pro). <Link to="/dashboard/resume-match">Check your resume against a job</Link>, or choose another option.
                </Alert>
              ))}

              {from === "job" && (
                <>
                  {applications.length > 0 && (
                    <Form.Group controlId="cp-plan-application" className="mb-2">
                      <Form.Label className="small fw-semibold">Job Tracker card</Form.Label>
                      <Form.Select value={applicationId} onChange={(event) => setApplicationId(event.target.value)}>
                        <option value="">None: paste a job description</option>
                        {applications.map((item) => <option key={item._id} value={item._id} disabled={!item.hasDescription}>{item.role} at {item.company}{item.hasDescription ? "" : " (no job description)"}</option>)}
                      </Form.Select>
                    </Form.Group>
                  )}
                  {!card && (
                    <Form.Group controlId="cp-plan-jd" className="mb-2">
                      <Form.Label className="small fw-semibold">Job description</Form.Label>
                      <Form.Control as="textarea" rows={5} value={jobDescription} maxLength={8000} onChange={(event) => setJobDescription(event.target.value)} placeholder="Paste the job post. It's compared with your portfolio to find the skills you don't show yet." />
                    </Form.Group>
                  )}
                </>
              )}

              {from === "skills" && (
                <Form.Group controlId="cp-plan-skills" className="mb-2">
                  <Form.Label className="small fw-semibold">Skills to learn</Form.Label>
                  <Form.Control value={skills} maxLength={500} onChange={(event) => setSkills(event.target.value)} placeholder="Kubernetes, Terraform, Snowflake" />
                  <Form.Text>Up to 8, separated by commas.</Form.Text>
                </Form.Group>
              )}

              <Row className="g-2 mb-2">
                <Col xs={7}>
                  <Form.Group controlId="cp-target">
                    <Form.Label className="small fw-semibold">Goal <span className="fw-normal text-muted">(optional)</span></Form.Label>
                    <Form.Control value={target} maxLength={150} onChange={(event) => setTarget(event.target.value)} placeholder="Senior Data Engineer" />
                  </Form.Group>
                </Col>
                <Col xs={5}>
                  <Form.Group controlId="cp-hours">
                    <Form.Label className="small fw-semibold">Hours a week</Form.Label>
                    <Form.Control type="number" min={1} max={40} value={hoursPerWeek} onChange={(event) => setHoursPerWeek(event.target.value)} />
                  </Form.Group>
                </Col>
              </Row>
              <Form.Check
                type="switch"
                id="cp-plan-ai"
                className="mb-3"
                checked={useAi}
                onChange={(event) => setUseAi(event.target.checked)}
                label={<span className="small">Use Udovra for project ideas {aiAvailable ? "" : <span className="text-muted">(not available now: templates)</span>}</span>}
              />
              <Button type="submit" className="w-100" disabled={loading || !ready || plans.length >= maxPlans}>
                {loading ? <><Spinner size="sm" className="me-2" />Planning…</> : <><i className="bi bi-signpost-split me-2" aria-hidden="true" />Make my plan</>}
              </Button>
              {plans.length >= maxPlans && <Form.Text className="d-block mt-1">You have {maxPlans} plans, the most you can keep. Delete one to make another.</Form.Text>}
            </Form>
          </Card.Body>
        </Card>

        <Card className="shadow-sm">
          <Card.Header className="small fw-semibold">Your plans</Card.Header>
          {listLoading ? <Card.Body><Spinner size="sm" /></Card.Body> : plans.length === 0 ? (
            <Card.Body className="small text-muted">None yet.</Card.Body>
          ) : (
            <ListGroup variant="flush">
              {plans.map((item) => (
                <ListGroup.Item key={item._id} action active={current?._id === item._id} onClick={() => open(item._id)}>
                  <div className="fw-semibold text-truncate">{item.title}</div>
                  <ProgressBar now={item.progress.percent} className="my-1" style={{ height: 4 }} variant={item.progress.percent === 100 ? "success" : "info"} aria-label={`${item.progress.percent}% done`} />
                  <div className="small opacity-75">{item.progress.percent}% · about {item.weeks} weeks · {shortDate(item.createdAt)}</div>
                  <div className="small opacity-75">{item.saved ? <><i className="bi bi-bookmark-check me-1" aria-hidden="true" />Saved</> : item.expiresAt ? `Kept until ${expiryDate(item.expiresAt)}` : null}</div>
                </ListGroup.Item>
              ))}
            </ListGroup>
          )}
        </Card>
      </Col>

      <Col lg={8}>
        {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}
        {loading ? (
          <PipelineRunning agents={AGENTS} note={useAi && aiAvailable ? LONG_WAIT : QUICK_WAIT} />
        ) : current ? (
          <PlanView key={current._id} plan={current} onChange={changed} onDelete={remove} />
        ) : !listLoading && (
          <Card className="shadow-sm border-dashed">
            <Card.Body className="text-center text-muted py-5">
              <i className="bi bi-signpost-split fs-1 d-block mb-2" aria-hidden="true" />
              Turn the skills a job asks for, and your resume doesn't show, into a plan: free courses, a project that proves each skill, certifications worth taking, and your progress as you go.
            </Card.Body>
          </Card>
        )}
      </Col>
    </Row>
  );
}
