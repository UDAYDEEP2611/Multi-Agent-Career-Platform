import { useNavigate } from "react-router-dom";
import { VIEW_HOME } from "./adminView";
import "./viewSwitch.css";

// One click flips an admin between the console and their own user pages
export default function ViewSwitch({ view, onSwitch }) {
  const navigate = useNavigate();
  const isUser = view === "user";
  const label = isUser ? "Switch to the admin console" : "Switch to your user pages";

  const flip = () => {
    onSwitch?.();
    navigate(VIEW_HOME[isUser ? "admin" : "user"]);
  };

  return (
    <button type="button" className={`uuv-view-switch${isUser ? " is-user" : ""}`} onClick={flip} title={label} aria-label={label}>
      <span className="uuv-view-side" aria-hidden="true"><i className="bi bi-shield-lock"></i><span>Admin</span></span>
      <span className="uuv-view-side" aria-hidden="true"><i className="bi bi-person"></i><span>User</span></span>
    </button>
  );
}
