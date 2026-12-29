import { useEffect, useState } from "react";
import { Alert, Nav, Spinner } from "react-bootstrap";

import TerminalLog from "./TerminalLog";
import SessionsPanel from "./SessionsPanel";
import MyStoragePanel from "./MyStoragePanel";
import { getActivity } from "../../api/accountApi";

const TABS = [
  ["changes", "Changes", "bi-clock-history"],
  ["signins", "Sign-ins & Sessions", "bi-shield-check"],
  ["storage", "Storage", "bi-pie-chart"]
];

// A locked page: SecureGate (pages/Security) opens it with the password and
// PIN, and shows the lock screen again when the time is up
export default function ActivityLog() {
  const [tab, setTab] = useState("changes");
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState("");

  // Load the changes or sign-in entries for the open tab
  useEffect(() => {
    if (tab === "storage") return undefined;
    let active = true;
    getActivity(tab === "changes" ? "data" : "auth")
      .then(({ data }) => active && setEntries({ tab, items: data.entries || [] }))
      // A 423 (locked again) is handled by the gate
      .catch((err) => active && err.response?.status !== 423 && setError("Unable to load activity"));
    return () => {
      active = false;
    };
  }, [tab]);

  const tabEntries = entries?.tab === tab ? entries.items : null;

  return (
    <div className="container-fluid">
      <div className="mb-4">
        <h1 className="fw-bold mb-1">Activity Log</h1>
        <p className="text-secondary mb-0">
          Everything changed in your portfolio, your sign-ins and your storage.
        </p>
      </div>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}

      <Nav variant="tabs" activeKey={tab} onSelect={setTab} className="mb-4">
        {TABS.map(([key, label, icon]) => (
          <Nav.Item key={key}>
            <Nav.Link eventKey={key}>
              <i className={`bi ${icon} me-1`} />
              {label}
            </Nav.Link>
          </Nav.Item>
        ))}
      </Nav>

      {tab === "storage" ? (
        <MyStoragePanel />
      ) : (
        <>
          {tab === "signins" && <SessionsPanel />}
          {!tabEntries ? (
            <div className="text-center py-4"><Spinner animation="border" size="sm" /></div>
          ) : (
            <TerminalLog
              key={tab}
              entries={tabEntries}
              file={tab === "changes" ? "changes.log" : "signins.log"}
              empty={tab === "changes" ? "no changes recorded yet" : "no sign-in activity yet"}
            />
          )}
        </>
      )}
    </div>
  );
}
