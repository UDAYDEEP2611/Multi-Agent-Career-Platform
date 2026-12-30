import { useEffect, useState } from "react";
import { Alert, Button, Modal, Spinner } from "react-bootstrap";
import { Link, useSearchParams } from "react-router-dom";
import { BRAND, PLATFORM } from "../../branding";
import { STATIC_SITE } from "../../staticSite";
import { currentPlanId, isCreatorAccount, isPro, manageBilling, paysThroughStripe, refreshPlan, switchToFree, usePlan } from "./planStore";
import { formatBytes, useStorage } from "./storageStore";
import UpgradeModal from "./UpgradeModal";
import ProBadge from "./ProBadge";
import "./billing.css";

const PAYING = {
  demo: ["Is this a real charge?", "No. Pricing is a demonstration for now: upgrading asks for no payment details and charges nothing. When real billing arrives, demo upgrades end and you choose again."],
  live: ["How does paying work?", "Pro is billed monthly through Stripe's secure checkout, with cards, Apple Pay, Google Pay and the other methods Stripe offers where you are. Cancel any time from Manage billing: you keep Pro until the end of the month you've paid for."]
};

const FAQ = [
  ["What counts towards my storage?", "Everything you save: your portfolio, applications, saved resumes and letters, saved reports and interview sessions, Udovra chats and documents, and uploaded files. It's measured by what each record really takes in the database, not reserved in advance."],
  ["What are unsaved results?", "Job checks, interview sets, skill plans and the resumes and letters you build are kept for 24 hours on Free and 72 hours on Pro, then deleted automatically. Save for future review keeps any of them, using your saved storage. Your portfolio itself never expires."],
  ["What happens if I go back to Free?", "Nothing is deleted. Storage drops to 8 MB: if you're over it, you can still view, export and delete everything, but adding new data waits until you're under. New exports carry the watermark again, and Pro features lock."],
  ["What does the watermark look like?", `A tiny, faint "${PLATFORM}™" in the bottom-right corner of each page. It's drawn as a shape, not text, so ATS systems and copy-paste never see it.`],
  [`Is ${BRAND} unlimited on Pro?`, `No. Each ${BRAND} request can mean several model calls, so every plan has a daily allowance: 40 requests on Free and 150 on Pro. Nothing runs at a higher priority on Pro.`]
];

const price = (amount) => (amount === 0 ? "$0" : `$${amount}`);

function FeatureValue({ value, soon }) {
  if (soon && value !== false) return <ProBadge soon />;
  if (value === true) return <i className="bi bi-check-circle-fill uuv-plan-yes" aria-label="Included" />;
  if (value === false) return <i className="bi bi-dash-circle uuv-plan-no" aria-label="Not included" />;
  return <span className="uuv-plan-note">{value}</span>;
}

function PlanCard({ plan, current, action }) {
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
          <p className="uuv-plan-price mb-2">
            <strong>{price(plan.priceMonthly)}</strong><span>/month</span>
          </p>
          <div className="uuv-plan-limits">
            <span><i className="bi bi-hdd-stack" aria-hidden="true" />{plan.limits.storageMb} MB storage</span>
            <span><i className="bi bi-hourglass-split" aria-hidden="true" />{plan.limits.retentionHours} h retention</span>
          </div>
        </header>

        <ul className="uuv-plan-highlights list-unstyled">
          {(plan.highlights || []).map((line, index) => (
            <li key={line} className={pro && index === 0 ? "is-lead" : ""}>
              {!(pro && index === 0) && <i className="bi bi-check2" aria-hidden="true" />}{line}
            </li>
          ))}
        </ul>

        <div className="mt-auto">{action}</div>
      </div>
    </article>
  );
}

function Comparison({ sections, features, currentId }) {
  return (
    <section className="uuv-compare mt-5" aria-labelledby="compare-title">
      <h2 id="compare-title" className="h4 fw-bold text-center mb-1">Compare plans</h2>
      <p className="text-center small text-body-secondary mb-4">Features marked Coming soon aren't available yet.</p>
      <div className="table-responsive">
        <table className="table uuv-compare-table align-middle mb-0">
          <thead>
            <tr>
              <th scope="col"><span className="visually-hidden">Feature</span></th>
              <th scope="col" className={currentId === "free" ? "is-current" : ""}>Free{currentId === "free" && <span className="d-block small fw-normal">Your plan</span>}</th>
              <th scope="col" className={`is-pro${currentId === "pro" ? " is-current" : ""}`}>Pro{currentId === "pro" && <span className="d-block small fw-normal">Your plan</span>}</th>
            </tr>
          </thead>
          {sections.map((section) => (
            <tbody key={section.id}>
              <tr className="uuv-compare-section"><th scope="rowgroup" colSpan={3}>{section.label}</th></tr>
              {features.filter((row) => row.section === section.id).map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="fw-normal">{row.label}</th>
                  <td><FeatureValue value={row.free} soon={row.status === "soon"} /></td>
                  <td className="is-pro"><FeatureValue value={row.pro} soon={row.status === "soon"} /></td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

const longDate = (value) => new Date(value).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

// The line under "Your subscription"
function planStatus(plan) {
  const sub = plan.subscription;
  if (!isPro(plan)) return "Free forever. Upgrade any time for more storage, retention and Pro features.";
  const since = `Active${sub.since ? ` since ${longDate(sub.since)}` : ""}.`;
  if (sub.isCreator) return `${since} Creator account: switching plans is free and nothing is billed.`;
  if (sub.isDemo) return `${since} Upgraded through the demo: nothing is billed.`;
  if (sub.cancelsAtPeriodEnd) return `${since} Canceled: Pro stays on until ${sub.renewsAt ? longDate(sub.renewsAt) : "the end of the paid period"}.`;
  return `${since}${sub.renewsAt ? ` Renews on ${longDate(sub.renewsAt)}.` : ""} Billed through Stripe.`;
}

// Manage Subscription: the signed-in person's plan, what it's using and the
// ways to change it
function ManagePanel({ plan, onUpgrade, onDowngrade, onManage, locked }) {
  const { storage, udovra } = useStorage();
  const pro = isPro(plan);
  const sub = plan.subscription;
  const stripe = paysThroughStripe(plan);
  return (
    <section id="manage" className="uuv-manage col-lg-10 mx-auto mb-5" aria-labelledby="manage-title">
      <div className="d-flex flex-wrap align-items-center gap-3">
        <span className="uuv-plan-banner-icon" aria-hidden="true"><i className={`bi ${pro ? "bi-gem" : "bi-stars"}`} /></span>
        <div className="me-auto">
          <h2 id="manage-title" className="h5 fw-bold mb-0">
            Your subscription: {sub.name}
            {sub.isDemo && <span className="badge text-bg-light border ms-2 fw-normal">Demo</span>}
            {sub.creator && <span className="badge text-bg-light border ms-2 fw-normal">Creator</span>}
          </h2>
          <p className="small text-body-secondary mb-0">{planStatus(plan)}</p>
        </div>
        {stripe && <Button variant="outline-primary" size="sm" onClick={onManage}><i className="bi bi-credit-card me-1" aria-hidden="true" />Manage billing</Button>}
        {!stripe && (pro
          ? <Button variant="outline-secondary" size="sm" onClick={onDowngrade} disabled={locked}>Switch to Free</Button>
          : <Button size="sm" className="uuv-pro-btn" onClick={onUpgrade} disabled={locked}>Upgrade to Pro</Button>)}
      </div>
      <div className="uuv-manage-stats">
        <div>
          <span className="small text-body-secondary">Storage</span>
          <strong>{storage ? `${formatBytes(storage.usedBytes)} of ${formatBytes(storage.limitBytes)}` : "–"}</strong>
        </div>
        <div>
          <span className="small text-body-secondary">Unsaved results</span>
          <strong>{storage ? `${storage.temporary.items}, kept ${storage.temporary.retentionHours} h` : "–"}</strong>
        </div>
        <div>
          <span className="small text-body-secondary">{BRAND} today</span>
          <strong>{udovra ? `${udovra.used} of ${udovra.limit}` : "–"}</strong>
        </div>
        <div className="d-flex align-items-end">
          <Link to="/dashboard/storage" className="btn btn-sm btn-outline-primary">Storage &amp; saved items</Link>
        </div>
      </div>
      {locked && <p className="small text-body-secondary mt-2 mb-0">Payments are being set up. Plan changes open again shortly.</p>}
    </section>
  );
}

export default function Pricing() {
  const plan = usePlan();
  const [upgrading, setUpgrading] = useState(false);
  const [downgrading, setDowngrading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  // Back from Stripe Checkout: "success" or "canceled"
  const [returned] = useState(() => params.get("checkout"));
  const [notice, setNotice] = useState(() => {
    if (!returned) return null;
    return returned === "success"
      ? { variant: "info", text: "Payment received. Turning on Pro…" }
      : { variant: "secondary", text: "Checkout was canceled. Nothing was charged." };
  });

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Pro turns on when Stripe's webhook lands, which can take a few seconds,
  // so look again a few times
  useEffect(() => {
    if (!returned) return undefined;
    setParams({}, { replace: true });
    if (returned !== "success") return undefined;
    let tries = 0;
    let timer = null;
    let stopped = false;
    const look = async () => {
      await refreshPlan().catch(() => {});
      tries += 1;
      if (stopped) return;
      if (isPro()) {
        setNotice({ variant: "success", text: "Welcome to Pro. You now have 15 MB of storage, 72-hour retention and every Pro feature." });
      } else if (tries < 8) {
        timer = setTimeout(look, 2000);
      } else {
        setNotice({ variant: "warning", text: "Your payment went through, and Pro is still being switched on. Refresh this page in a minute." });
      }
    };
    look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [returned, setParams]);

  const signedIn = plan.status === "ready" && Boolean(plan.subscription);
  const currentId = signedIn ? currentPlanId(plan) : null;
  const live = plan.billingMode === "live";
  const creator = isCreatorAccount(plan);
  // Live billing without Stripe set up yet: nothing to change plans with
  const locked = live && !plan.checkout && !creator;
  const stripe = paysThroughStripe(plan);
  const faq = [PAYING[live ? "live" : "demo"], ...FAQ];

  const manage = async () => {
    setBusy(true);
    try {
      await manageBilling();
    } catch (err) {
      setNotice({ variant: "danger", text: err.response?.data?.message || "We couldn't open billing. Please try again." });
      setBusy(false);
    }
  };
  const signUpPath = STATIC_SITE ? "/login" : "/signup";

  const confirmFree = async () => {
    setBusy(true);
    try {
      const next = await switchToFree();
      // Off to Stripe to cancel
      if (next.redirecting) return;
      const storage = next.lastChange?.storage;
      setNotice({
        variant: storage?.overQuota ? "warning" : "secondary",
        text: storage?.overQuota
          ? `You're on the Free plan. You're using ${formatBytes(storage.usedBytes)} of 8 MB: nothing was deleted, and you can view, export and delete as usual, but adding new data waits until you're under the limit.`
          : "You're on the Free plan. Nothing was deleted. New exports carry the watermark again, and new results are kept for 24 hours."
      });
      setDowngrading(false);
    } catch (err) {
      setNotice({ variant: "danger", text: err.response?.data?.message || "We couldn't change your plan. Please try again." });
    }
    setBusy(false);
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
    if (card.id === currentId) {
      return card.id === "pro"
        ? <a href="#manage" className="btn btn-outline-success w-100"><i className="bi bi-check2 me-1" />Current Plan · Manage</a>
        : <Button variant="outline-success" className="w-100" disabled><i className="bi bi-check2 me-1" />Current Plan</Button>;
    }
    if (card.id === "pro") {
      return <Button className="uuv-pro-btn w-100" onClick={() => setUpgrading(true)} disabled={locked}>Upgrade to Pro</Button>;
    }
    return <Button variant="outline-secondary" className="w-100" onClick={() => setDowngrading(true)} disabled={locked}>Switch to Free</Button>;
  };

  return (
    <main className="uuv-info-page">
      <section className="uuv-info-hero text-center">
        <div className="container">
          <p className="uuv-slogan mb-2">Pricing</p>
          <h1 className="display-5 fw-bold mb-3">
            A complete toolkit free, <span className="uuv-gradient-text">deeper insight with Pro</span>
          </h1>
          <p className="lead text-secondary col-lg-8 mx-auto mb-3">
            Build, match and practise on Free. Go Pro for more storage, longer retention, premium designs, version history, detailed job and interview feedback, career analytics and clean exports.
          </p>
          <p className="uuv-demo-pill mx-auto mb-0">
            {creator
              ? <><i className="bi bi-person-check me-1" aria-hidden="true" />Creator account: switch plans freely. Nothing is charged.</>
              : plan.checkout
                ? <><i className="bi bi-lock me-1" aria-hidden="true" />Secure checkout by Stripe. Cancel any time.</>
                : <><i className="bi bi-info-circle me-1" aria-hidden="true" />Demo pricing: upgrading takes no payment and charges nothing.</>}
          </p>
        </div>
      </section>

      <section className="container py-5">
        {notice && <Alert variant={notice.variant} dismissible onClose={() => setNotice(null)} className="col-lg-8 mx-auto">{notice.text}</Alert>}
        {signedIn && <ManagePanel plan={plan} locked={locked} onUpgrade={() => setUpgrading(true)} onDowngrade={() => setDowngrading(true)} onManage={manage} />}

        <div className="uuv-plan-grid">
          {plan.plans.map((card) => (
            <PlanCard key={card.id} plan={card} current={card.id === currentId} action={actionFor(card)} />
          ))}
        </div>

        <Comparison sections={plan.sections} features={plan.features} currentId={currentId} />

        <div className="uuv-plan-faq col-lg-8 mx-auto mt-5">
          <h2 className="h4 fw-bold text-center mb-4">Questions</h2>
          {faq.map(([question, answer]) => (
            <details key={question} className="uuv-plan-faq-item">
              <summary>{question}</summary>
              <p className="mb-0 text-body-secondary">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <UpgradeModal
        show={upgrading}
        feature="storage"
        onHide={() => setUpgrading(false)}
        onUpgraded={() => setNotice({ variant: "success", text: "Welcome to Pro. You now have 15 MB of storage, 72-hour retention and every Pro feature." })}
      />

      <Modal show={downgrading} onHide={() => setDowngrading(false)} centered>
        <Modal.Header closeButton><Modal.Title as="h2" className="h5">Switch to Free?</Modal.Title></Modal.Header>
        <Modal.Body>
          <p>Nothing is deleted. On Free:</p>
          <ul className="mb-0">
            <li>Storage is 8 MB. If you're over it, you can still view, export and delete; adding new data waits until you're under.</li>
            <li>New results are kept for 24 hours. Results you already have keep their time.</li>
            <li>Pro features lock, and new exports carry the {PLATFORM}™ watermark.</li>
          </ul>
          {stripe && <p className="small text-body-secondary mt-3 mb-0">You'll cancel on Stripe. Pro stays on until the end of the month you've paid for.</p>}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={() => setDowngrading(false)} disabled={busy}>Stay on Pro</Button>
          <Button variant="secondary" onClick={confirmFree} disabled={busy}>{busy ? (stripe ? "Opening billing…" : "Switching…") : (stripe ? "Continue to billing" : "Switch to Free")}</Button>
        </Modal.Footer>
      </Modal>
    </main>
  );
}
