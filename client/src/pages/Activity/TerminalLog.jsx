import { useEffect, useMemo, useRef, useState } from "react";

import { actionStyle } from "./activityLabels";
import { deviceName } from "./deviceName";
import "./terminalLog.css";

// The activity log as a terminal would show it: one line per entry, oldest
// first, scrolled to the newest at the bottom (like `tail -f`), with a day
// comment line where the date changes.

// A short level tag per action, colored like log levels
const DATA_LEVELS = {
  created: ["ADD", "ok"],
  uploaded: ["UPL", "ok"],
  updated: ["UPD", "info"],
  reordered: ["ORD", "info"],
  deleted: ["DEL", "err"]
};
const AUTH_LEVELS = { success: ["OK", "ok"], primary: ["INFO", "info"], secondary: ["INFO", "dim"], warning: ["WARN", "warn"], danger: ["ALERT", "err"] };

const pad = (value) => String(value).padStart(2, "0");
const clock = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
const isoDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const dayComment = (date) => {
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  const name = date.toDateString() === today.toDateString() ? "today" : date.toDateString() === yesterday.toDateString() ? "yesterday" : "";
  const long = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return `# ${isoDay(date)} ${long}${name ? ` (${name})` : ""}`;
};

// { time, tag, tone, message, detail } for an entry
function lineFor(entry) {
  const date = new Date(entry.createdAt);
  const style = actionStyle(entry.kind, entry.action);

  if (entry.kind === "auth") {
    const [tag, tone] = AUTH_LEVELS[style.color] || ["INFO", "dim"];
    const device = entry.userAgent || entry.ip ? [deviceName(entry.userAgent), entry.ip].filter(Boolean).join("  ") : "";
    return { date, tag, tone, message: style.label + (entry.label ? ` "${entry.label}"` : ""), detail: device };
  }

  const [tag, tone] = DATA_LEVELS[entry.action] || [String(entry.action || "LOG").slice(0, 4).toUpperCase(), "dim"];
  return { date, tag, tone, message: entry.section || "Portfolio", detail: entry.label ? `"${entry.label}"` : "" };
}

const plain = (line) => `${isoDay(line.date)} ${clock(line.date)}  ${line.tag.padEnd(5)} ${line.message}${line.detail ? `  ${line.detail}` : ""}`;

// entries: newest first, as the API sends them. file: the window title.
export default function TerminalLog({ entries, file, empty }) {
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState(false);
  const body = useRef(null);

  // Oldest first, like a log file
  const lines = useMemo(() => [...entries].reverse().map((entry) => ({ id: entry._id, ...lineFor(entry) })), [entries]);
  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase();
    return words ? lines.filter((line) => plain(line).toLowerCase().includes(words)) : lines;
  }, [lines, filter]);

  // Follow the end, as `tail -f` does
  useEffect(() => {
    if (body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [shown]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown.map(plain).join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard not allowed: nothing to do
    }
  };

  const rows = [];
  let lastDay = "";
  shown.forEach((line, index) => {
    const day = isoDay(line.date);
    if (day !== lastDay) {
      rows.push(<div key={`day-${day}-${index}`} className="tl-line tl-comment"><span className="tl-gutter" aria-hidden="true" />{dayComment(line.date)}</div>);
      lastDay = day;
    }
    rows.push(
      <div key={line.id || index} className="tl-line">
        <span className="tl-gutter" aria-hidden="true">{index + 1}</span>
        <span className="tl-time" title={line.date.toLocaleString()}>{clock(line.date)}</span>
        <span className={`tl-tag tl-${line.tone}`}>{line.tag.padEnd(5)}</span>
        <span className="tl-message">{line.message}</span>
        {line.detail && <span className="tl-detail">{line.detail}</span>}
      </div>
    );
  });

  return (
    <section className="tl-window" aria-label={`${file} terminal`}>
      <header className="tl-bar">
        <span className="tl-dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="tl-title">{file}</span>
        <label className="tl-grep">
          <span aria-hidden="true">grep</span>
          <input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="filter lines"
            aria-label="Filter log lines"
            spellCheck={false}
          />
        </label>
        <button type="button" className="tl-button" onClick={copy} disabled={!shown.length} title="Copy these lines">
          <i className={`bi ${copied ? "bi-check2" : "bi-clipboard"} me-1`} aria-hidden="true" />{copied ? "Copied" : "Copy"}
        </button>
      </header>

      <div ref={body} className="tl-body" role="log" aria-live="polite" tabIndex={0}>
        <div className="tl-line tl-command"><span className="tl-gutter" aria-hidden="true" />
          <span className="tl-prompt">$</span> tail -n {entries.length} {file}{filter.trim() ? ` | grep -i "${filter.trim()}"` : ""}
        </div>
        {rows.length ? rows : <div className="tl-line tl-comment"><span className="tl-gutter" aria-hidden="true" /># {filter.trim() ? "no matching lines" : empty}</div>}
        <div className="tl-line tl-command"><span className="tl-gutter" aria-hidden="true" /><span className="tl-prompt">$</span> <span className="tl-cursor" aria-hidden="true" /></div>
      </div>

      <footer className="tl-status">
        <span>{shown.length === lines.length ? `${lines.length} lines` : `${shown.length} of ${lines.length} lines`}</span>
        <span className="tl-legend" aria-hidden="true">
          {entries[0]?.kind === "auth"
            ? <><b className="tl-ok">OK</b> sign-in <b className="tl-warn">WARN</b> failed <b className="tl-err">ALERT</b> security</>
            : <><b className="tl-ok">ADD</b> <b className="tl-info">UPD</b> <b className="tl-err">DEL</b></>}
        </span>
      </footer>
    </section>
  );
}
