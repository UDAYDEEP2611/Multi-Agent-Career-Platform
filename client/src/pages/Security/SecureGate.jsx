import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Spinner } from "react-bootstrap";

import { getLockStatus, lockActivity } from "../../api/accountApi";
import ChangePinModal from "./ChangePinModal";
import LockScreen from "./LockScreen";
import { LOCKED_EVENT } from "./lockEvents";
import "./security.css";

// "9:42" until the pages lock again
const remaining = (until, now) => {
  const seconds = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

// Around a locked page (Activity Log, Agent Memory, Knowledge Docs, MCP
// Access): the lock screen until the password and PIN are given, then the
// page, with the time left, Change PIN and Lock now. One unlock opens all
// four, for the unlock time. A guest account's pages are open.
export default function SecureGate({ title, description, children }) {
  const [lock, setLock] = useState(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [changing, setChanging] = useState(false);

  const load = useCallback(() => {
    getLockStatus()
      .then(({ data }) => setLock(data))
      .catch(() => setError("Unable to check the lock"));
  }, []);

  useEffect(load, [load]);

  // The server said the time is up (any 423 from a locked page's API)
  useEffect(() => {
    const relock = () => load();
    window.addEventListener(LOCKED_EVENT, relock);
    return () => window.removeEventListener(LOCKED_EVENT, relock);
  }, [load]);

  // Countdown; lock when the time is up
  useEffect(() => {
    if (!lock?.unlocked || !lock.unlockedUntil) return undefined;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (new Date(lock.unlockedUntil).getTime() <= current) load();
    }, 1000);
    return () => clearInterval(timer);
  }, [lock, load]);

  const lockNow = async () => {
    await lockActivity().catch(() => {});
    load();
  };

  if (error) return <Alert variant="danger">{error}</Alert>;
  if (!lock) return <div className="text-center py-5"><Spinner animation="border" /></div>;

  if (!lock.unlocked) {
    return (
      <div className="py-3">
        <LockScreen
          key={`${lock.hasPin}-${lock.pinLockedMinutes}`}
          lock={lock}
          title={title}
          description={description}
          onUnlocked={(unlockedUntil) => {
            setNow(Date.now());
            setLock((previous) => ({ ...previous, unlocked: true, unlockedUntil, hasPin: true }));
          }}
        />
      </div>
    );
  }

  return (
    <>
      {lock.unlockedUntil && (
        <div className="uuv-secure-bar">
          <span className="text-secondary"><i className="bi bi-unlock me-1" aria-hidden="true" />Unlocked · locks in {remaining(lock.unlockedUntil, now)}</span>
          <Button size="sm" variant="outline-secondary" onClick={() => setChanging(true)}><i className="bi bi-shield-lock me-1" aria-hidden="true" />Change PIN</Button>
          <Button size="sm" variant="outline-secondary" onClick={lockNow}><i className="bi bi-lock me-1" aria-hidden="true" />Lock now</Button>
        </div>
      )}
      {children}
      <ChangePinModal show={changing} lock={lock} onHide={() => setChanging(false)} />
    </>
  );
}
