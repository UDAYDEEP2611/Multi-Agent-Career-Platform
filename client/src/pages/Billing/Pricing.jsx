import { useEffect, useState } from "react";
import { Alert, Button, Modal, Spinner } from "react-bootstrap";
import { Link } from "react-router-dom";
import { BRAND, PLATFORM } from "../../branding";
import { STATIC_SITE } from "../../staticSite";
import { currentPlanId, switchToFree, usePlan } from "./planStore";
import UpgradeModal from "./UpgradeModal";
import "./billing.css";

const FAQ = [
  ["Is this a real charge?", "No. Pricing is a demonstration for now: upgrading asks for no payment details and charges nothing. When real billing arrives, demo upgrades end and you choose again."],
  ["What does the watermark look like?", `A tiny, faint "${PLATFORM}™" in the bottom-right corner of each page, in the margin. It's drawn as a shape, not text, so ATS systems and copy-paste never see it.`],
  ["What happens if I go back to Free?", "Your documents stay as they are. New exports carry the watermark again, straight away."],
  ["Is anything else limited on Free?", `No. Every builder, design and ${BRAND} feature is in both plans. Pro is only about clean, unbranded exports.`]
];

const price = (amount) => (amount === 0 ? "$0" : `$${amount}`);

function FeatureValue({ value }) {
  if (value === true) return <i className="bi bi-check-circle-fill uuv-plan-yes" aria-label="Included" />;
  if (value === false) return <i className="bi bi-dash-circle uuv-plan-no" aria-label="Not included" />;
  return <span className="uuv-plan-note">{value}</span>;
}

function PlanCard({ plan, features, current, action }) {
  const pro = plan.id === "pro";
  return (
    <article className={`uuv-plan-card${pro ? " is-pro" : ""}${current ? " is-current" : ""}`} aria-labelledby={`plan-${plan.id}`}>
      <div className="uuv-plan-card-inner">
        <header className="mb-3">
          <div className="d-flex align-items-center gap-2 mb-1">
            <h2 id={`plan-${plan.id}`} className="h5 fw-bold mb-0">{plan.name}</h2>
            {pro && <span className="uuv-pro-tag">Recommended</span>}
            {current && <span className="badge text-bg-success ms-auto">Current Plan</span>}
          </div>
          <p className="text-body-secondary small mb-3">{plan.blurb}</p>
          <p className="uuv-plan-price mb-0">
            <strong>{price(plan.priceMonthly)}</strong><span>/month</span>
          </p>
        </header>

        <ul className="uuv-plan-features list-unstyled">
          {features.map((feature) => (
            <li key={feature.id}>
              <span>{feature.label}</span>
              <FeatureValue value={feature[plan.id]} />
            </li>
          ))}
        </ul>

        <div className="mt-auto">{action}</div>
      </div>
    </article>
  );
}

export default function Pricing() {
  const plan = usePlan();
  const [upgrading, setUpgrading] = useState(false);
  const [downgrading, setDowngrading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const signedIn = plan.status === "ready";
  const currentId = signedIn ? currentPlanId(plan) : null;
  const live = plan.billingMode === "live";
  const signUpPath = STATIC_SITE ? "/login" : "/signup";

  const confirmFree = async () => {
    setBusy(true);
    try {
      await switchToFree();
      setNotice({ variant: "secondary", text: "You're on the Free plan. New exports carry the watermark again." });
      setDowngrading(false);
    } catch (err) {
      setNotice({ variant: "danger", text: err.response?.data?.message || "We couldn't change your plan. Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const actionFor = (card) => {
    if (plan.status === "loading" || plan.status === "idle") {
      return <Button variant="outline-secondary" className="w-100" disabled><Spinner size="sm" className="me-2" />Loading</Button>;
    }
    if (!signedIn) {
      return card.id === "pro"
        ? <Link to={signUpPath} className="btn uuv-pro-btn w-100">Upgrade to Pro</Link>
        : <Link to={signUpPath} className="btn btn-outline-primary w-100">Get started free</Link>;
    }
    if (card.id === currentId) return <Button variant="outline-success" className="w-100" disabled><i className="bi bi-check2 me-1" />Current Plan</Button>;
    if (card.id === "pro") {
      return (
        <Button className="uuv-pro-btn w-100" onClick={() => setUpgrading(true)} disabled={live}>
          Upgrade to Pro
        </Button>
      );
    }
    return <Button variant="outline-secondary" className="w-100" onClick={() => setDowngrading(true)} disabled={live}>Switch to Free</Button>;
  };

  return (
    <main className="uuv-info-page">
      <section className="uuv-info-hero text-center">
        <div className="container">
          <p className="uuv-slogan mb-2">Pricing</p>
          <h1 className="display-5 fw-bold mb-3">
            Simple plans, <span className="uuv-gradient-text">clean documents</span>
          </h1>
          <p className="lead text-secondary col-lg-8 mx-auto mb-3">
            Every tool is free. Go Pro when you want your resumes, CVs and letters without {PLATFORM} branding.
          </p>
          <p className="uuv-demo-pill mx-auto mb-0">
            <i className="bi bi-info-circle me-1" aria-hidden="true" />
            Demo pricing: upgrading takes no payment and charges nothing.
          </p>
        </div>
      </section>

      <section className="container py-5">
        {notice && <Alert variant={notice.variant} dismissible onClose={() => setNotice(null)} className="col-lg-8 mx-auto">{notice.text}</Alert>}
        {signedIn && plan.subscription?.isDemo && (
          <p className="text-center small text-body-secondary">You're on Pro through the demo upgrade.</p>
        )}

        <div className="uuv-plan-grid">
          {plan.plans.map((card) => (
            <PlanCard key={card.id} plan={card} features={plan.features} current={card.id === currentId} action={actionFor(card)} />
          ))}
        </div>

        <div className="uuv-plan-faq col-lg-8 mx-auto mt-5">
          <h2 className="h4 fw-bold text-center mb-4">Questions</h2>
          {FAQ.map(([question, answer]) => (
            <details key={question} className="uuv-plan-faq-item">
              <summary>{question}</summary>
              <p className="mb-0 text-body-secondary">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <UpgradeModal
        show={upgrading}
        onHide={() => setUpgrading(false)}
        onUpgraded={() => setNotice({ variant: "success", text: "Welcome to Pro. Your exports can now leave out the watermark." })}
      />

      <Modal show={downgrading} onHide={() => setDowngrading(false)} centered>
        <Modal.Header closeButton><Modal.Title as="h2" className="h5">Switch to Free?</Modal.Title></Modal.Header>
        <Modal.Body>New exports will carry the {PLATFORM}™ watermark again. Your documents and data stay as they are.</Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={() => setDowngrading(false)} disabled={busy}>Stay on Pro</Button>
          <Button variant="secondary" onClick={confirmFree} disabled={busy}>{busy ? "Switching…" : "Switch to Free"}</Button>
        </Modal.Footer>
      </Modal>
    </main>
  );
}
