import { useLocation, useNavigate } from "react-router-dom";

import accounts from "./demoAccounts.json";
import { demoAccount, endDemo, resetDemo } from "./demoMode";

// Says plainly, on every page, that this is sample data
export default function DemoBanner() {
  useLocation();
  const navigate = useNavigate();
  const account = accounts.find(({ id }) => id === demoAccount());
  if (!account) return null;

  if (account.guest) {
    return (
      <div className="alert alert-warning rounded-0 mb-0 py-2 px-3 small text-center d-print-none" role="status">
        Demo: you're a <strong>guest</strong>. What you add stays in this browser only, and it's deleted after a day or when you exit.
        <button
          type="button"
          className="btn btn-link btn-sm align-baseline p-0 ms-2"
          onClick={() => {
            if (!window.confirm("Start over? Everything you've added is deleted.")) return;
            resetDemo();
            window.location.reload();
          }}
        >
          Start over
        </button>
        <button
          type="button"
          className="btn btn-link btn-sm align-baseline p-0 ms-2"
          onClick={() => {
            if (!window.confirm("Exiting deletes this guest account and everything in it. Exit?")) return;
            endDemo();
            navigate("/login");
          }}
        >
          Exit demo
        </button>
      </div>
    );
  }

  return (
    <div className="alert alert-warning rounded-0 mb-0 py-2 px-3 small text-center d-print-none" role="status">
      Demo: viewing as <strong>{account.name}</strong>. This is sample data. You can edit it, and your changes stay in this browser only.
      <button
        type="button"
        className="btn btn-link btn-sm align-baseline p-0 ms-2"
        onClick={() => {
          resetDemo();
          window.location.reload();
        }}
      >
        Reset demo
      </button>
      <button
        type="button"
        className="btn btn-link btn-sm align-baseline p-0 ms-2"
        onClick={() => {
          endDemo();
          navigate("/login");
        }}
      >
        Exit demo
      </button>
    </div>
  );
}
