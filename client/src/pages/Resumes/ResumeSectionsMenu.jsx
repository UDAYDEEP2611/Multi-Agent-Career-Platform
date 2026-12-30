import { Dropdown } from "react-bootstrap";

// The optional sections a resume can show, in the order they appear on the page
const SECTIONS = [
  ["achievements", "Key Achievements"],
  ["volunteering", "Volunteering"],
  ["publications", "Publications"],
  ["patents", "Patents"],
  ["courses", "Courses"],
  ["testScores", "Test Scores"],
  ["languages", "Languages"],
  ["interests", "Interests"],
  ["recommendations", "Recommendations"]
];

// Sections whose entries come only from the portfolio (none can be added here)
const PORTFOLIO_ONLY = ["recommendations"];

// Turns this resume's optional sections on and off without the chat. A
// section with nothing in it yet shows an Add button on the page.
// shown: the section ids this resume shows; added: entries written on the
// resume page (settings.rewrites.entries); onChange({ show } | { hide })
export default function ResumeSectionsMenu({ data, shown, added = {}, onChange, disabled }) {
  const count = (id) => (data?.[id] || []).length
    + Object.entries(added).filter(([key, entry]) => entry?.added && key.startsWith(`${id}:`)).length;
  return (
    <Dropdown autoClose="outside" drop="up" align="end">
      <Dropdown.Toggle
        as="button"
        type="button"
        className={`pf-switcher-btn rd-sections-toggle ${shown.length ? "is-on" : ""}`}
        disabled={disabled}
        title="Add or remove sections on this resume"
      >
        <i className="bi bi-layout-text-sidebar" aria-hidden="true" /><span className="d-none d-md-inline">Sections</span>
      </Dropdown.Toggle>
      <Dropdown.Menu className="rd-sections-menu">
        <Dropdown.Header>Sections on this resume</Dropdown.Header>
        {SECTIONS.map(([id, label]) => {
          const on = shown.includes(id);
          const entries = count(id);
          if (PORTFOLIO_ONLY.includes(id) && !entries && !on) return null;
          return (
            <label key={id} className="dropdown-item rd-sections-item">
              <input
                type="checkbox"
                className="form-check-input me-2"
                checked={on}
                onChange={() => onChange(on ? { hide: [id] } : { show: [id] })}
              />
              <span className="flex-grow-1">{label}</span>
              <span className="text-body-secondary small ms-3">{entries ? entries : "empty"}</span>
            </label>
          );
        })}
        <Dropdown.Divider />
        <p className="rd-sections-note">An empty section shows an <strong>Add</strong> button on the page (not in the PDF).</p>
      </Dropdown.Menu>
    </Dropdown>
  );
}
