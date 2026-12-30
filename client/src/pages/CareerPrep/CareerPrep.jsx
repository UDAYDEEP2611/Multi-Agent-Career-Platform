import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Alert, Badge, Nav, Spinner } from "react-bootstrap";
import { getCareerPrepStatus, getGapSources } from "../../api/careerPrepApi";
import { CareerPrepIcon } from "../Layout/FeatureIcons";
import InterviewPrep from "./InterviewPrep";
import SkillGapPlan from "./SkillGapPlan";
import StudyQuestions from "./StudyQuestions";
import AskProfessor from "./AskProfessor";
import { CAREER_PREP_TABS, errorText } from "./careerPrepText";
import "./careerPrep.css";

const TABS = CAREER_PREP_TABS;

// Career Prep: interview questions researched on the web for the skills you
// name, and a plan to learn the skills a job asks for
export default function CareerPrep() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.some((item) => item.id === searchParams.get("tab")) ? searchParams.get("tab") : "interview";
  const fromApplication = searchParams.get("application") || "";
  const fromCheck = searchParams.get("check") || "";
  const [status, setStatus] = useState(null);
  const [gaps, setGaps] = useState({ checks: [], applications: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([getCareerPrepStatus(), getGapSources()])
      .then(([statusReply, gapsReply]) => {
        if (!active) return;
        setStatus(statusReply.data);
        setGaps({ checks: gapsReply.data.checks, applications: gapsReply.data.applications });
      })
      .catch((requestError) => active && setError(errorText(requestError, "Career Prep couldn't load. Please refresh the page.")))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const choose = (id) => setSearchParams(id === "interview" ? {} : { tab: id }, { replace: true });
  const sources = status?.sources || [];

  return (
    <div className="cp-page">
      <div className="mb-3">
        <h2 className="mb-1"><CareerPrepIcon className="me-2" />Career Prep</h2>
        <p className="text-muted mb-2">
          Get ready for interviews: questions researched on the web for your skills and tied to your own projects, sample questions with answers to study, a professor to answer what you're unsure of, and a plan to learn the skills a job asks for that your resume doesn't show yet.
        </p>
        {sources.length > 0 && (
          <div className="d-flex flex-wrap align-items-center gap-1 small">
            <span className="text-muted me-1">Searches:</span>
            {sources.map((source) => (
              <Badge
                key={source.id}
                bg={source.on ? "success-subtle" : "light"}
                text={source.on ? "success-emphasis" : "secondary"}
                className="border fw-normal"
                title={source.on ? "On" : "Off: needs an API key on the server (BRAVE_SEARCH_API_KEY)"}
              >
                <i className={`bi ${source.on ? "bi-check-circle" : "bi-dash-circle"} me-1`} aria-hidden="true" />{source.label}
              </Badge>
            ))}
            <Badge bg={status.ai?.available ? "primary-subtle" : "light"} text={status.ai?.available ? "primary-emphasis" : "secondary"} className="border fw-normal">
              <i className="bi bi-stars me-1" aria-hidden="true" />{status.ai?.available ? `AI: ${status.ai.model}` : "AI off: rules only"}
            </Badge>
          </div>
        )}
      </div>

      <Nav variant="tabs" className="mb-3" activeKey={tab} onSelect={(key) => choose(key)} role="tablist">
        {TABS.map((item) => (
          <Nav.Item key={item.id}>
            <Nav.Link eventKey={item.id} role="tab" aria-selected={tab === item.id}>
              <i className={`bi ${item.icon} me-1`} aria-hidden="true" />{item.label}
            </Nav.Link>
          </Nav.Item>
        ))}
      </Nav>

      {error && <Alert variant="danger">{error}</Alert>}
      {loading ? <Spinner /> : !error && (tab === "study" ? (
        <StudyQuestions aiAvailable={Boolean(status?.ai?.available)} maxSets={status?.max?.preps || 20} />
      ) : tab === "ask" ? (
        <AskProfessor aiAvailable={Boolean(status?.ai?.available)} />
      ) : tab === "skills" ? (
        <SkillGapPlan
          key={`skills-${fromApplication}-${fromCheck}`}
          applications={gaps.applications}
          checks={gaps.checks}
          fromApplication={fromApplication}
          fromCheck={fromCheck}
          aiAvailable={Boolean(status?.ai?.available)}
          maxPlans={status?.max?.plans || 10}
        />
      ) : (
        <InterviewPrep
          key={`interview-${fromApplication}`}
          applications={gaps.applications}
          fromApplication={fromApplication}
          aiAvailable={Boolean(status?.ai?.available)}
          maxPreps={status?.max?.preps || 20}
        />
      ))}
    </div>
  );
}
