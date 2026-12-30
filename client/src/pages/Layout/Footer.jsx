import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router-dom";
import { getCurrentUser } from "../../api/authApi";
import { subscribeToUpdates } from "../../api/contactApi";
import { CONTACT } from "../Contact/contactInfo";
import { SERVICE_GROUPS, SERVICES } from "../Info/servicesData";
import { NavItemIcon } from "./FeatureIcons";
import {
  ACTIVITY_ITEM,
  STORAGE_ITEM,
  ANALYTICS_ITEM,
  ADMIN_ITEMS,
  CAREER_PREP_ITEMS,
  CAREER_TOOL_ITEMS,
  CHANGE_PASSWORD_ITEM,
  COMPANY_ITEMS,
  DASHBOARD_ITEM,
  LOG_BOOK_ITEM,
  PORTFOLIOS_ITEM,
  RESUMES_ITEM,
  SECTION_ITEMS,
  UDOVRA_ITEMS
} from "./navItems";
import { BRAND, PLATFORM, POWERED_BY, TAGLINE } from "../../branding";
import { DEMO_FORMS, STATIC_SITE } from "../../staticSite";
import BrandLogo from "../Common/BrandLogo";
import "./footer.css";

// Every service, by group, each pointing at its part of the Services page
const SERVICE_COLUMNS = SERVICE_GROUPS.map((group) => ({
  ...group,
  items: SERVICES.filter((service) => service.group === group.id).map((service) => ({
    path: `/services#${service.id}`,
    icon: service.icon,
    label: service.title
  }))
}));

// The workspace: the dashboard, the two galleries and the main sections
const pick = (...labels) => SECTION_ITEMS.filter((item) => labels.includes(item.label));
const WORKSPACE_ITEMS = [
  DASHBOARD_ITEM,
  PORTFOLIOS_ITEM,
  RESUMES_ITEM,
  ...pick("Profile", "Experience", "Education", "Skills", "Projects")
];

// A few facts from the Services page, so both always agree
const STATS = SERVICES.slice(0, 4).map((service) => service.stat);

// On phones each link group folds away under its heading
const PHONE_QUERY = "(max-width: 767.98px)";

function usePhone() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(PHONE_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false
  );
}

// Who is looking: undefined while checking, null when signed out
function useFooterUser() {
  const { pathname } = useLocation();
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then(({ data }) => active && setUser(data.user))
      .catch(() => active && setUser(null));
    return () => {
      active = false;
    };
  }, [pathname]);

  return user;
}

function FooterLink({ item, showLock }) {
  return (
    <li>
      <Link to={item.path} className="uuv-footer-link">
        <span className="uuv-footer-link-icon"><NavItemIcon item={item} /></span>
        <span className="uuv-footer-link-text">{item.label}</span>
        {item.pro && <span className="uuv-pro-tag ms-1" title="Part of the Pro plan">Pro</span>}
        {item.locked && showLock && (
          <i className="bi bi-lock-fill uuv-footer-lock" title="Opens with your password and PIN" aria-label="(asks for your password and PIN)"></i>
        )}
      </Link>
    </li>
  );
}

// A titled group of links; on phones the title opens and closes it
function LinkGroup({ title, note, className = "", children }) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const shown = !phone || open;

  return (
    <nav aria-label={title} className={`uuv-footer-group ${className}`.trim()}>
      {phone ? (
        <button
          type="button"
          className="uuv-footer-heading uuv-footer-toggle"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((value) => !value)}
        >
          {title}
          {note && <span className="uuv-footer-tag">{note}</span>}
          <i className={`bi bi-chevron-${open ? "up" : "down"} ms-auto`} aria-hidden="true"></i>
        </button>
      ) : (
        <h2 className="uuv-footer-heading">
          {title}
          {note && <span className="uuv-footer-tag">{note}</span>}
        </h2>
      )}
      <div id={listId} hidden={!shown}>{children}</div>
    </nav>
  );
}

function LinkList({ items, showLock = true }) {
  return (
    <ul className="uuv-footer-list">
      {items.map((item) => <FooterLink key={item.path} item={item} showLock={showLock} />)}
    </ul>
  );
}

function SubHeading({ children }) {
  return <h3 className="uuv-footer-subheading">{children}</h3>;
}

function Subscribe() {
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState({ text: "", failed: false });

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSending(true);
    setNote({ text: "", failed: false });

    try {
      await subscribeToUpdates({ email, website });
      setEmail("");
      setNote({ text: "You're subscribed. Thanks for joining us!", failed: false });
    } catch (err) {
      setNote({ text: err.response?.data?.message || "We couldn't subscribe you. Please try again.", failed: true });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="uuv-footer-updates">
      <form className="uuv-footer-subscribe" onSubmit={handleSubmit}>
        <i className="bi bi-envelope uuv-footer-subscribe-icon" aria-hidden="true"></i>
        <label htmlFor="footer-email" className="visually-hidden">Your email address</label>
        <input
          id="footer-email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Your email address"
          maxLength={254}
          autoComplete="email"
          required
        />
        {/* Left empty by people; bots tend to fill in every field */}
        <input
          className="uuv-footer-trap"
          aria-hidden="true"
          tabIndex={-1}
          autoComplete="off"
          name="website"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
        />
        <button type="submit" disabled={sending}>
          {sending ? "Sending…" : "Subscribe"}
        </button>
      </form>
      <p className={`uuv-footer-subscribe-note${note.failed ? " is-failed" : ""}`} role="status">{note.text}</p>
    </div>
  );
}

// The call to action fits who is looking
function CallToAction({ user }) {
  if (user) {
    const isAdmin = user.role === "admin";
    return (
      <div className="uuv-footer-cta">
        <div>
          <p className="uuv-footer-cta-title">Keep your career moving.</p>
          <p className="uuv-footer-cta-text">Pick up where you left off, or try a tool you haven't used yet.</p>
        </div>
        <div className="uuv-footer-cta-actions">
          <Link to={isAdmin ? "/dashboard/admin" : "/dashboard"} className="btn uuv-signup-btn">
            Open your {isAdmin ? "admin console" : "dashboard"}<i className="bi bi-arrow-right ms-2" aria-hidden="true"></i>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="uuv-footer-cta">
      <div>
        <p className="uuv-footer-cta-title">Start your journey with us.</p>
        <p className="uuv-footer-cta-text">
          Build your portfolio once, turn it into tailored resumes, and see how well you fit every job.
        </p>
      </div>
      <div className="uuv-footer-cta-actions">
        {STATIC_SITE ? (
          <Link to="/login" className="btn uuv-signup-btn">
            <i className="bi bi-play-fill me-1" aria-hidden="true"></i>Try the demo
          </Link>
        ) : (
          <>
            <Link to="/signup" className="btn uuv-signup-btn">
              Get started free<i className="bi bi-arrow-right ms-2" aria-hidden="true"></i>
            </Link>
            <Link to="/login" className="btn uuv-footer-ghost-btn">Sign in</Link>
          </>
        )}
      </div>
    </div>
  );
}

function BrandColumn() {
  return (
    <div className="uuv-footer-about">
      <Link to="/" className="uuv-footer-brand">
        <BrandLogo size={40} alt="" />
        <span>
          {PLATFORM}
          <small>Your Career, Unified</small>
        </span>
      </Link>
      <p className="uuv-footer-about-text">
        Record your career once, then turn it into portfolio websites, tailored
        resumes, cover letters and honest job matches. {BRAND} helps you write,
        but never makes up facts.
      </p>
      <ul className="uuv-footer-stats">
        {STATS.map(([value, label]) => (
          <li key={label}><strong>{value}</strong><span>{label}</span></li>
        ))}
      </ul>
    </div>
  );
}

function ContactStrip() {
  const showForm = !STATIC_SITE || DEMO_FORMS;

  return (
    <div className="uuv-footer-strip">
      <ul className="uuv-footer-reach">
        <li>
          <i className="bi bi-geo-alt" aria-hidden="true"></i>
          <a href={CONTACT.mapUrl} target="_blank" rel="noreferrer">{CONTACT.addressLines.map((line) => line.replace(/,\s*$/, "")).join(", ")}</a>
        </li>
        <li>
          <i className="bi bi-telephone" aria-hidden="true"></i>
          <a href={CONTACT.phoneUrl}>{CONTACT.phone}</a>
        </li>
        <li>
          <i className="bi bi-envelope" aria-hidden="true"></i>
          <a href={CONTACT.emailUrl}>{CONTACT.email}</a>
        </li>
        <li className="uuv-footer-reply">
          <i className="bi bi-clock-history" aria-hidden="true"></i>
          <span>We reply within <strong>24 hours</strong></span>
        </li>
      </ul>
      {showForm && (
        <div className="uuv-footer-news">
          <p className="uuv-footer-news-label">Product news by email. No spam.</p>
          <Subscribe />
        </div>
      )}
    </div>
  );
}

export default function Footer() {
  const year = new Date().getFullYear();
  const user = useFooterUser();
  const isAdmin = user?.role === "admin";
  const isGuest = Boolean(user?.isGuest);
  // Workspace pages need an account; say so before someone clicks
  const signInNote = user === null ? "Sign in" : undefined;

  return (
    <footer className="uuv-footer d-print-none" data-bs-theme="dark">
      <div className="uuv-footer-inner">
        <CallToAction user={user} />

        <div className={`uuv-footer-main${isAdmin ? " is-admin" : ""}`}>
          <BrandColumn />

          <LinkGroup title="Services" className="uuv-footer-services">
            <div className="uuv-footer-split">
              {SERVICE_COLUMNS.map((column) => (
                <div key={column.id}>
                  <SubHeading>{column.label}</SubHeading>
                  <LinkList items={column.items} />
                </div>
              ))}
            </div>
          </LinkGroup>

          {isAdmin ? (
            <LinkGroup title="Admin Console">
              <LinkList items={ADMIN_ITEMS} />
            </LinkGroup>
          ) : (
            <>
              <LinkGroup title="Workspace" note={signInNote}>
                <LinkList items={WORKSPACE_ITEMS} />
              </LinkGroup>

              <LinkGroup title="Career Tools" note={signInNote}>
                <LinkList items={[...CAREER_TOOL_ITEMS, LOG_BOOK_ITEM]} />
                <SubHeading>Career Prep</SubHeading>
                <LinkList items={CAREER_PREP_ITEMS} />
              </LinkGroup>
            </>
          )}

          <LinkGroup title={isAdmin ? "Company" : "Resources & Support"}>
            {!isAdmin && (
              <>
                <SubHeading>{BRAND}</SubHeading>
                <LinkList items={UDOVRA_ITEMS} showLock={!isGuest} />
                <SubHeading>Account</SubHeading>
                <LinkList items={isGuest ? [STORAGE_ITEM, ANALYTICS_ITEM, ACTIVITY_ITEM] : [STORAGE_ITEM, ANALYTICS_ITEM, ACTIVITY_ITEM, CHANGE_PASSWORD_ITEM]} showLock={!isGuest} />
                <SubHeading>Company</SubHeading>
              </>
            )}
            <LinkList items={COMPANY_ITEMS} />
          </LinkGroup>
        </div>

        <ContactStrip />

        <div className="uuv-footer-bottom">
          <p>© {year} {PLATFORM}. All rights reserved.</p>
          <p className="uuv-footer-powered">
            <i className="bi bi-stars" aria-hidden="true"></i>{POWERED_BY} · {TAGLINE}
          </p>
          <p className="uuv-footer-credit">Created by <span className="uuv-footer-author">UltraUnityVerse Core</span></p>
        </div>
      </div>
    </footer>
  );
}
