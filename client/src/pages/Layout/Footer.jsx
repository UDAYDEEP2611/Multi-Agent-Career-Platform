import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router-dom";
import { getCurrentUser } from "../../api/authApi";
import { subscribeToUpdates } from "../../api/contactApi";
import { CONTACT } from "../Contact/contactInfo";
import { SERVICE_GROUPS, SERVICES } from "../Info/servicesData";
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
import { useAdminView } from "./adminView";
import { BRAND, PLATFORM, POWERED_BY, TAGLINE } from "../../branding";
import { DEMO_FORMS, STATIC_SITE } from "../../staticSite";
import BrandLogo from "../Common/BrandLogo";
import "./footer.css";

// The services by group, each pointing at its part of the Services page
const SERVICE_COLUMNS = SERVICE_GROUPS.map((group) => ({
  title: group.label,
  items: SERVICES.filter((service) => service.group === group.id).map((service) => ({
    path: `/services#${service.id}`,
    label: service.title
  }))
}));

const COMPANY_COLUMN = { title: "Company", items: COMPANY_ITEMS };

// Pages marked internal open from the sidebar; the footer never names them
const publicItems = (items) => items.filter((item) => !item.internal);

const pick = (...labels) => SECTION_ITEMS.filter((item) => labels.includes(item.label));

// The link columns fit who is looking: visitors see what the product does,
// people see their own pages, admins see the side they switched to
function columnsFor(user, inConsole) {
  if (inConsole) {
    return [{ title: "Admin Console", items: publicItems(ADMIN_ITEMS) }, ...SERVICE_COLUMNS, COMPANY_COLUMN];
  }
  if (!user) return [...SERVICE_COLUMNS, COMPANY_COLUMN];

  return [
    { title: "Workspace", items: [DASHBOARD_ITEM, PORTFOLIOS_ITEM, RESUMES_ITEM, ...pick("Profile", "Experience", "Education", "Skills", "Projects")] },
    { title: "Career Tools", items: [...CAREER_TOOL_ITEMS, LOG_BOOK_ITEM] },
    { title: "Career Prep", items: CAREER_PREP_ITEMS },
    {
      title: "Account",
      // Guests have no password: nothing is locked, and there's none to change
      showLock: !user.isGuest,
      items: publicItems([...UDOVRA_ITEMS, STORAGE_ITEM, ANALYTICS_ITEM, ACTIVITY_ITEM, ...(user.isGuest ? [] : [CHANGE_PASSWORD_ITEM])])
    },
    COMPANY_COLUMN
  ];
}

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
function LinkGroup({ title, items, showLock = true }) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const shown = !phone || open;

  return (
    <nav aria-label={title} className="uuv-footer-group">
      {phone ? (
        <button
          type="button"
          className="uuv-footer-heading uuv-footer-toggle"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((value) => !value)}
        >
          {title}
          <i className={`bi bi-${open ? "dash" : "plus"}-lg ms-auto`} aria-hidden="true"></i>
        </button>
      ) : (
        <h2 className="uuv-footer-heading">{title}</h2>
      )}
      <ul id={listId} className="uuv-footer-list" hidden={!shown}>
        {items.map((item) => <FooterLink key={item.path} item={item} showLock={showLock} />)}
      </ul>
    </nav>
  );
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

// What to say, and where to go next, for whoever is looking
function openingFor(user, inConsole) {
  if (inConsole) {
    return {
      title: "Your console is ready.",
      text: "Look after the people who build their careers here.",
      actions: [{ to: "/dashboard/admin", label: "Open admin console" }]
    };
  }
  if (user) {
    return {
      title: "Keep your career moving.",
      text: "Pick up where you left off, or try a tool you haven't used yet.",
      actions: [{ to: "/dashboard", label: "Open your dashboard" }]
    };
  }
  return {
    title: "Your next role starts here.",
    text: "Build your portfolio once, turn it into tailored resumes, and see how well you fit every job.",
    actions: STATIC_SITE
      ? [{ to: "/login", label: "Try the demo" }]
      : [{ to: "/signup", label: "Get started free" }, { to: "/login", label: "Sign in", quiet: true }]
  };
}

function Opening({ user, inConsole }) {
  const { title, text, actions } = openingFor(user, inConsole);

  return (
    <div className="uuv-footer-opening">
      <div>
        <p className="uuv-footer-title">{title}</p>
        <p className="uuv-footer-lead">{text}</p>
      </div>
      <div className="uuv-footer-actions">
        {actions.map(({ to, label, quiet }) => (
          <Link key={to} to={to} className={`uuv-footer-btn${quiet ? " is-quiet" : ""}`}>
            {label}{!quiet && <i className="bi bi-arrow-right" aria-hidden="true"></i>}
          </Link>
        ))}
      </div>
    </div>
  );
}

function BrandColumn() {
  const address = CONTACT.addressLines.map((line) => line.replace(/,\s*$/, "")).join(", ");

  return (
    <div className="uuv-footer-about">
      <Link to="/" className="uuv-footer-brand">
        <BrandLogo size={44} alt="" />
        <span>
          {PLATFORM}
          <small>Your Career, Unified</small>
        </span>
      </Link>
      <p className="uuv-footer-about-text">
        One career record, turned into portfolios, resumes and cover letters.
        {" "}{BRAND} helps you write, but never makes up facts.
      </p>
      <address className="uuv-footer-reach">
        <a href={CONTACT.emailUrl}><i className="bi bi-envelope" aria-hidden="true"></i>{CONTACT.email}</a>
        <a href={CONTACT.phoneUrl}><i className="bi bi-telephone" aria-hidden="true"></i>{CONTACT.phone}</a>
        <a href={CONTACT.mapUrl} target="_blank" rel="noreferrer"><i className="bi bi-geo-alt" aria-hidden="true"></i>{address}</a>
      </address>
    </div>
  );
}

export default function Footer() {
  const user = useFooterUser();
  const inConsole = useAdminView(user) === "admin";
  const columns = columnsFor(user, inConsole);
  const showForm = !STATIC_SITE || DEMO_FORMS;

  return (
    <footer className="uuv-footer d-print-none" data-bs-theme="dark">
      <div className="uuv-footer-inner">
        <Opening user={user} inConsole={inConsole} />

        <div className="uuv-footer-main">
          <BrandColumn />
          <div className="uuv-footer-columns" style={{ "--uuv-f-columns": columns.length }}>
            {columns.map((column) => <LinkGroup key={column.title} {...column} />)}
          </div>
        </div>

        {showForm && (
          <div className="uuv-footer-news">
            <p><strong>Product news by email.</strong> No spam. Questions get a reply within 24 hours.</p>
            <Subscribe />
          </div>
        )}

        <div className="uuv-footer-bottom">
          <p>© {new Date().getFullYear()} {PLATFORM}. All rights reserved.</p>
          <p>{POWERED_BY} · {TAGLINE}</p>
          <p>Created by <span className="uuv-footer-author">UltraUnityVerse Core</span></p>
        </div>
      </div>

      <p className="uuv-footer-wordmark" aria-hidden="true">{PLATFORM}</p>
    </footer>
  );
}
