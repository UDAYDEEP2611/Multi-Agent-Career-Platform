import { useState } from "react";

import { updateManyVisibility } from "../../api/visibilityApi";
import { setSkillsOnResume } from "../../api/userSkillApi";
import { AGENT_EVENTS, announce } from "../../api/agentApi";
import "../Common/visibilityToggles.css";

// What a group switch turns on or off for every skill in the group
const KINDS = {
  portfolio: {
    field: "showInPortfolio",
    label: "Profile & portfolio",
    icon: "bi-globe2",
    isOn: (skill) => skill.showInPortfolio !== false,
    save: (ids, value) => updateManyVisibility("skills", ids, { showInPortfolio: value }),
    where: "on your profile and portfolio"
  },
  resume: {
    field: "onResume",
    label: "Resumes",
    icon: "bi-file-earmark-person",
    isOn: (skill) => skill.onResume === true,
    save: (ids, value) => setSkillsOnResume(ids, value),
    where: "on your resumes"
  }
};

// One switch for a whole group of skills: show them all on the profile and
// portfolio websites (kind "portfolio"), or choose them all for the resumes
// (kind "resume"); or the opposite. On while every skill in the group is.
// onChange(field, ids, value) updates the page once the server agrees.
export default function GroupSwitch({ kind, skills, onChange }) {
  const { field, label, icon, isOn, save, where } = KINDS[kind];
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const shownCount = skills.filter(isOn).length;
  const on = shownCount === skills.length;
  const partly = shownCount > 0 && !on;

  const toggle = async () => {
    const ids = skills.map((skill) => skill._id);
    setSaving(true);
    setFailed(false);
    try {
      await save(ids, !on);
      onChange(field, ids, !on);
      announce(AGENT_EVENTS.portfolio);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`vis-toggle ${on ? "is-on" : ""}`}
      disabled={saving}
      title={failed
        ? "Couldn't save that. Please try again."
        : on
          ? `These skills show ${where}. Click to take them all off.`
          : `${partly ? `${shownCount} of ${skills.length} show` : "None show"} ${where}. Click to add them all.`}
      onClick={toggle}
    >
      <i className={`bi ${icon}`} aria-hidden="true" />
      <span>{failed ? "Not saved" : partly ? `${label} · ${shownCount}/${skills.length}` : label}</span>
      <span className="vis-toggle-track" aria-hidden="true"><span className="vis-toggle-knob" /></span>
    </button>
  );
}
