import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Card, Col, Row, Spinner } from "react-bootstrap";
import { getAnalytics } from "../../api/analyticsApi";
import { hasFeature, usePlan } from "./planStore";
import ProFeatureCard from "./ProFeatureCard";
import "./billing.css";

// Career Analytics (Pro): trends across the person's own applications, job
// checks, interview practice and resumes. Single-series charts in the brand
// violet (validated for light and dark), each with a table view.

const STATUS_LABELS = { saved: "Saved", applied: "Applied", interview: "Interview", offer: "Offer", rejected: "Rejected" };
const KIND_LABELS = { technical: "Technical", project: "Project", behavioral: "Behavioral", concept: "Concept" };
const shortDate = (value) => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const monthName = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });

function ChartCard({ title, note, table, children, empty }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className="shadow-sm h-100">
      <Card.Body>
        <div className="d-flex align-items-start gap-2 mb-2">
          <div className="me-auto">
            <h2 className="h6 fw-semibold mb-0">{title}</h2>
            {note && <p className="small text-body-secondary mb-0">{note}</p>}
          </div>
          {!empty && table && (
            <Button size="sm" variant="link" className="p-0 small" onClick={() => setAsTable((on) => !on)} aria-pressed={asTable}>
              {asTable ? "Chart" : "Table"}
            </Button>
          )}
        </div>
        {empty ? <p className="small text-body-secondary mb-0">{empty}</p> : asTable ? table : children}
      </Card.Body>
    </Card>
  );
}

function DataTable({ head, rows }) {
  return (
    <div className="table-responsive">
      <table className="table table-sm small mb-0">
        <thead><tr>{head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

// Horizontal bars: one per row, value labelled at the end
function BarList({ rows, max, format = (value) => value }) {
  const top = Math.max(1, max ?? Math.max(...rows.map((row) => row.value)));
  return (
    <ul className="uuv-bars list-unstyled mb-0">
      {rows.map((row) => (
        <li key={row.label} className="uuv-bar-row" title={`${row.label}: ${format(row.value)}${row.hint ? ` · ${row.hint}` : ""}`}>
          <span className="uuv-bar-label text-truncate">{row.label}</span>
          <span className="uuv-bar-track"><span className="uuv-bar-fill" style={{ width: `${(row.value / top) * 100}%` }} /></span>
          <span className="uuv-bar-value">{format(row.value)}</span>
        </li>
      ))}
    </ul>
  );
}

// A line over time with a hover tooltip on each point
function LineChart({ points, min = 0, max = 100, unit = "" }) {
  const [hover, setHover] = useState(null);
  const width = 520;
  const height = 180;
  const pad = { left: 30, right: 12, top: 12, bottom: 24 };
  const x = (index) => pad.left + (points.length === 1 ? (width - pad.left - pad.right) / 2 : (index / (points.length - 1)) * (width - pad.left - pad.right));
  const y = (value) => pad.top + (1 - (value - min) / (max - min)) * (height - pad.top - pad.bottom);
  const ticks = [min, (min + max) / 2, max];
  const path = points.map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];

  return (
    <div className="uuv-line">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${points.length} points, latest ${last.value}${unit}`}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} className="uuv-grid" />
            <text x={pad.left - 6} y={y(tick)} className="uuv-axis" textAnchor="end" dominantBaseline="middle">{Math.round(tick)}</text>
          </g>
        ))}
        <path d={path} className="uuv-line-path" />
        {points.map((point, index) => (
          <g key={index} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${point.label}: ${point.value}${unit}`}>
            <circle cx={x(index)} cy={y(point.value)} r={14} className="uuv-hit" />
            <circle cx={x(index)} cy={y(point.value)} r={hover === index ? 5 : 4} className="uuv-dot" />
          </g>
        ))}
        <text x={x(points.length - 1)} y={y(last.value) - 10} className="uuv-direct" textAnchor="end">{last.value}{unit}</text>
        <text x={pad.left} y={height - 6} className="uuv-axis">{points[0].short}</text>
        {points.length > 1 && <text x={width - pad.right} y={height - 6} className="uuv-axis" textAnchor="end">{last.short}</text>}
      </svg>
      {hover !== null && (
        <div className="uuv-tip" style={{ left: `${(x(hover) / width) * 100}%`, top: `${(y(points[hover].value) / height) * 100}%` }} role="status">
          <strong>{points[hover].value}{unit}</strong> · {points[hover].label}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, hint }) {
  return (
    <div className="uuv-stat">
      <div className="small text-body-secondary">{label}</div>
      <div className="fs-3 fw-bold lh-sm">{value ?? "–"}</div>
      {hint && <div className="small text-body-secondary">{hint}</div>}
    </div>
  );
}

function Dashboard({ data }) {
  const { applications, match, interview, resumes, skills, insights } = data;
  const statusRows = Object.entries(STATUS_LABELS).map(([id, label]) => ({ label, value: applications.byStatus[id] || 0 }));
  const matchPoints = match.trend.map((item) => ({ value: item.overall, label: `${item.title}, ${shortDate(item.at)}`, short: shortDate(item.at) }));
  const practicePoints = interview.trend.map((item) => ({ value: item.average, label: `Week of ${shortDate(item.week)} (${item.count} answers)`, short: shortDate(item.week) }));
  const monthRows = applications.perMonth.map((item) => ({ label: monthName(item.month), value: item.applied, hint: `${item.added} added` }));

  return (
    <>
      {insights.length > 0 && (
        <Card className="shadow-sm mb-4">
          <Card.Body>
            <h2 className="h6 fw-semibold mb-2">Insights</h2>
            <ul className="list-unstyled mb-0 d-grid gap-2">
              {insights.map((note) => (
                <li key={note.text} className="small d-flex gap-2">
                  <i className={`bi ${note.tone === "good" ? "bi-arrow-up-circle text-success" : "bi-lightbulb text-primary"}`} aria-hidden="true" />
                  <span><span className="visually-hidden">{note.tone === "good" ? "Going well: " : "Tip: "}</span>{note.text}</span>
                </li>
              ))}
            </ul>
          </Card.Body>
        </Card>
      )}

      <div className="uuv-stats mb-4">
        <Stat label="Applications" value={applications.total} hint={`${applications.sent} sent`} />
        <Stat label="Interview rate" value={applications.interviewRate === null ? null : `${applications.interviewRate}%`} hint="of sent applications" />
        <Stat label="Average match" value={match.average === null ? null : `${match.average}%`} hint={`${match.count} job checks`} />
        <Stat label="Practice score" value={interview.average === null ? null : `${interview.average}/5`} hint={`${interview.answered} answers`} />
        <Stat label="Saved resumes" value={resumes.saved} hint={`${resumes.jobsWithVersions} jobs with versions`} />
      </div>

      <Row className="g-4 mb-4">
        <Col lg={6}>
          <ChartCard
            title="Applications by stage"
            note="Where your Job Tracker cards are now"
            empty={applications.total ? null : <>No applications yet. Add them in the <Link to="/dashboard/applications">Job Tracker</Link>.</>}
            table={<DataTable head={["Stage", "Applications"]} rows={statusRows.map((row) => [row.label, row.value])} />}
          >
            <BarList rows={statusRows} />
          </ChartCard>
        </Col>
        <Col lg={6}>
          <ChartCard
            title="Applied per month"
            note="Applications with an applied date, last 6 months"
            empty={applications.perMonth.some((item) => item.applied || item.added) ? null : "No applied dates yet."}
            table={<DataTable head={["Month", "Applied", "Added"]} rows={applications.perMonth.map((item) => [monthName(item.month), item.applied, item.added])} />}
          >
            <BarList rows={monthRows} />
          </ChartCard>
        </Col>
        <Col lg={6}>
          <ChartCard
            title="Job match scores"
            note={match.change === null ? "Your JobPilot checks, oldest to newest" : `${match.change >= 0 ? "Up" : "Down"} ${Math.abs(match.change)} points from your earlier checks`}
            empty={matchPoints.length ? null : <>No job checks yet. Compare your resume with a job in <Link to="/dashboard/resume-match">JobPilot</Link>.</>}
            table={<DataTable head={["Job", "Date", "Match", "ATS"]} rows={match.trend.map((item) => [item.title, shortDate(item.at), `${item.overall}%`, item.ats ?? "–"])} />}
          >
            {matchPoints.length > 0 && <LineChart points={matchPoints} unit="%" />}
          </ChartCard>
        </Col>
        <Col lg={6}>
          <ChartCard
            title="Interview practice"
            note="Average answer score per week (1 to 5)"
            empty={practicePoints.length ? null : <>No practice answers yet. Try <Link to="/dashboard/career-prep">Interview Prep</Link>.</>}
            table={<DataTable head={["Week of", "Average", "Answers"]} rows={interview.trend.map((item) => [shortDate(item.week), item.average, item.count])} />}
          >
            {practicePoints.length > 0 && <LineChart points={practicePoints} min={1} max={5} />}
          </ChartCard>
        </Col>
        <Col lg={6}>
          <ChartCard
            title="Practice by question type"
            note="Average score and number of answers"
            empty={interview.byKind.length ? null : "No practice answers yet."}
            table={<DataTable head={["Type", "Average", "Answers"]} rows={interview.byKind.map((item) => [KIND_LABELS[item.name] || item.name, item.average, item.count])} />}
          >
            <BarList rows={interview.byKind.map((item) => ({ label: KIND_LABELS[item.name] || item.name, value: item.average, hint: `${item.count} answers` }))} max={5} format={(value) => `${value}/5`} />
          </ChartCard>
        </Col>
        <Col lg={6}>
          <ChartCard
            title="Skills to work on"
            note="Missing most often in your job checks"
            empty={skills.recommendations.length ? null : "No missing skills found in your job checks yet."}
            table={<DataTable head={["Skill", "Job checks", "In a plan"]} rows={skills.recommendations.map((row) => [row.skill, row.count, row.inPlan ? "Yes" : "No"])} />}
          >
            <BarList rows={skills.recommendations.map((row) => ({ label: `${row.skill}${row.inPlan ? " ✓" : ""}`, value: row.count, hint: row.inPlan ? "in a skill plan" : "no plan yet" }))} format={(value) => `${value}×`} />
            {skills.recommendations.some((row) => !row.inPlan) && (
              <Link to="/dashboard/career-prep?tab=skills" className="btn btn-sm btn-outline-primary mt-3">Make a skill plan</Link>
            )}
          </ChartCard>
        </Col>
      </Row>
      <p className="small text-body-secondary">Counted from your own records, including unsaved results until they expire. Nothing here is a prediction.</p>
    </>
  );
}

export default function AnalyticsPage() {
  const plan = usePlan();
  const allowed = hasFeature("careerAnalytics", plan);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!allowed) return undefined;
    let active = true;
    getAnalytics()
      .then(({ data: reply }) => active && setData(reply.analytics))
      .catch((err) => active && setError(err.response?.data?.message || "Your analytics couldn't be loaded."));
    return () => {
      active = false;
    };
  }, [allowed]);

  return (
    <div className="uuv-analytics viz-root">
      <div className="mb-4">
        <h1 className="h2 mb-1"><i className="bi bi-graph-up-arrow me-2" aria-hidden="true" />Career Analytics <span className="uuv-pro-tag ms-1">Pro</span></h1>
        <p className="text-body-secondary mb-0">How your applications, job matches and interview practice are going over time.</p>
      </div>
      {plan.status !== "ready" ? <Spinner /> : !allowed ? (
        <ProFeatureCard feature="careerAnalytics" />
      ) : error ? <Alert variant="danger">{error}</Alert> : !data ? <Spinner /> : <Dashboard data={data} />}
    </div>
  );
}
