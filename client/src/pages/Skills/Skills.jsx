import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Form,
  Modal,
  Nav,
  ProgressBar,
  Spinner,
  Tab
} from "react-bootstrap";

import SkillModal from "./SkillModal";
import GroupSwitch from "./GroupSwitch";
import { normalizeSkillName } from "./normalizeSkillName";
import { SKILL_LEVELS } from "./skillLevels";

import {
  getUserSkills,
  createUserSkill,
  updateUserSkill,
  deleteUserSkill,
  reorderSkills
} from "../../api/userSkillApi";

// Fallbacks until the server sends its limits
const DEFAULT_LIMITS = { maxSkills: 250, maxImportant: 55, veryImportant: 15 };

const TAB_STORAGE_KEY = "skills-tab";

// The first 15 important skills, in the user's order, are the very important
// ones (rated 5/5): always on the resumes. The other important ones are
// rated 4/5 or more. Any other skill goes on the resumes when chosen.
const VERY_IMPORTANT = DEFAULT_LIMITS.veryImportant;

// The user's order first (unplaced skills after), then highest rating,
// then most recently used
const sortSkills = (a, b) =>
  (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) ||
  b.rating - a.rating ||
  (b.lastUsedYear ?? 0) - (a.lastUsedYear ?? 0) ||
  a.name.localeCompare(b.name);

// Each skill is in exactly one tab: important ones in Important, the rest
// by type
const TABS = [
  {
    key: "important",
    label: "Important",
    icon: "bi-star-fill",
    matches: (skill) => skill.isImportant
  },
  {
    key: "technical",
    label: "Technical",
    icon: "bi-code-slash",
    matches: (skill) => !skill.isImportant && skill.skillType !== "soft"
  },
  {
    key: "soft",
    label: "Soft skills",
    icon: "bi-people",
    matches: (skill) => !skill.isImportant && skill.skillType === "soft"
  }
];

function readSavedTab() {
  try {
    const saved = sessionStorage.getItem(TAB_STORAGE_KEY);
    return TABS.some((tab) => tab.key === saved) ? saved : "important";
  } catch {
    return "important";
  }
}

export default function Skills() {
  const [skills, setSkills] = useState([]);
  const [limits, setLimits] = useState(DEFAULT_LIMITS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [activeTab, setActiveTab] = useState(readSavedTab);
  const [search, setSearch] = useState("");
  const [reordering, setReordering] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);

  const [deleting, setDeleting] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  useEffect(() => {
    let active = true;

    getUserSkills()
      .then(({ data }) => {
        if (!active) return;
        setSkills(data.skills || []);
        if (data.limits) setLimits(data.limits);
      })
      .catch((err) => {
        if (active) {
          setError(
            err.response?.data?.message ||
            "Unable to load skills"
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const byTab = useMemo(
    () =>
      Object.fromEntries(
        TABS.map((tab) => [
          tab.key,
          skills.filter(tab.matches).sort(sortSkills)
        ])
      ),
    [skills]
  );

  const query = search.trim().toLowerCase();
  const visible = byTab[activeTab].filter((skill) =>
    skill.name.toLowerCase().includes(query)
  );

  const importantCount = byTab.important.length;
  const full = skills.length >= limits.maxSkills;
  const veryIds = new Set(byTab.important.slice(0, VERY_IMPORTANT).map((skill) => skill._id));

  // Names already in the profile (except the one being edited)
  const existingNames = skills
    .filter((skill) => skill._id !== editing?._id)
    .map((skill) => normalizeSkillName(skill.name));

  // Moves a skill in the current tab one place left (-1) or right (+1)
  // and saves the tab's new order
  const moveSkill = async (index, step) => {
    const ordered = [...byTab[activeTab]];
    const target = index + step;

    if (target < 0 || target >= ordered.length) return;

    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];

    const previous = skills;
    const positions = new Map(ordered.map((skill, i) => [skill._id, i]));

    setSkills((current) =>
      current.map((skill) =>
        positions.has(skill._id)
          ? { ...skill, sortOrder: positions.get(skill._id) }
          : skill
      )
    );
    setSavingOrder(true);

    try {
      const { data } = await reorderSkills(activeTab, ordered.map((skill) => skill._id));
      // A skill moved into the top 15 is now rated 5/5
      if (data.skills) setSkills(data.skills);
      setError("");
    } catch (err) {
      setSkills(previous);
      setError(
        err.response?.data?.message ||
        "Unable to save the new order"
      );
    } finally {
      setSavingOrder(false);
    }
  };

  // After a group's switch: the same flag on each of its skills
  const setGroupFlag = (field, ids, value) => {
    const changed = new Set(ids);
    setSkills((current) => current.map((skill) => (changed.has(skill._id) ? { ...skill, [field]: value } : skill)));
  };

  // One skill on the resumes or off them; slides back if the save fails
  const toggleOnResume = async (skill) => {
    const value = !skill.onResume;
    setGroupFlag("onResume", [skill._id], value);
    try {
      await updateUserSkill(skill._id, { onResume: value });
      setError("");
    } catch (err) {
      setGroupFlag("onResume", [skill._id], !value);
      setError(err.response?.data?.message || "Unable to save that");
    }
  };

  const selectTab = (key) => {
    setActiveTab(key);
    setReordering(false);

    try {
      sessionStorage.setItem(TAB_STORAGE_KEY, key);
    } catch {
      // Remembering the tab is optional
    }
  };

  const openAdd = () => {
    setEditing(null);
    setShowModal(true);
  };

  const openEdit = (skill) => {
    setEditing(skill);
    setShowModal(true);
  };

  // The Important list with one skill placed at a 1-based position
  const placedAt = (id, position) => {
    const ordered = byTab.important.map((skill) => skill._id).filter((other) => other !== id);
    ordered.splice(position - 1, 0, id);
    return ordered;
  };

  // position: 1-based place in the Important list, or null
  const saveSkill = async (payload, position) => {
    // A very important skill moving below the top 15 at a lower rating moves
    // first: the server keeps the top 15 at 5/5
    const leavingTop = editing && veryIds.has(editing._id) && payload.isImportant && position > VERY_IMPORTANT;
    if (leavingTop) await reorderSkills("important", placedAt(editing._id, position));

    const { data } = editing
      ? await updateUserSkill(editing._id, payload)
      : await createUserSkill(payload);

    const saved = data.skill;

    // The server's list: its star rules may have raised other skills too
    let next = data.skills || (editing
      ? skills.map((skill) => (skill._id === saved._id ? saved : skill))
      : [...skills, saved]);

    setError("");

    if (saved.isImportant && position && !leavingTop) {
      try {
        const { data: ordered } = await reorderSkills("important", placedAt(saved._id, position));
        if (ordered.skills) next = ordered.skills;
      } catch (err) {
        // The skill itself is saved; only its position failed
        setError(
          err.response?.data?.message ||
          "Skill saved, but its position couldn't be set. Use Reorder to move it."
        );
      }
    }

    setSkills(next);
  };

  const confirmDelete = async () => {
    if (!deleting) return;

    setDeletingBusy(true);

    try {
      await deleteUserSkill(deleting._id);

      setSkills((previous) =>
        previous.filter((skill) => skill._id !== deleting._id)
      );

      setDeleting(null);
      setError("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to delete skill"
      );
    } finally {
      setDeletingBusy(false);
    }
  };

  const emptyText = () => {
    if (query) return "No matching skills found.";

    if (activeTab === "important") {
      return `No important skills yet. Edit a skill rated 4/5 or higher and turn on "Important skill".`;
    }

    return activeTab === "soft"
      ? "No soft skills yet."
      : "No technical skills yet.";
  };

  return (
    <div className="container-fluid">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-4">
        <div>
          <h1 className="fw-bold mb-1">Skills</h1>
          <p className="text-secondary mb-0">
            Manage your technical and soft skills.
          </p>
        </div>

        <Button onClick={openAdd} disabled={full}>
          <i className="bi bi-plus-lg me-2" />
          Add Skill
        </Button>
      </div>

      {error && (
        <Alert
          variant="danger"
          dismissible
          onClose={() => setError("")}
        >
          {error}
        </Alert>
      )}

      {loading ? (
        <div className="text-center py-5">
          <Spinner animation="border" />
        </div>
      ) : skills.length === 0 ? (
        <Card className="border-0 shadow-sm">
          <Card.Body className="text-center py-5 px-4">
            <div
              className="rounded-circle bg-primary-subtle text-primary d-inline-flex align-items-center justify-content-center mb-3"
              style={{ width: 72, height: 72 }}
            >
              <i className="bi bi-lightning-charge-fill fs-2" />
            </div>

            <h5 className="fw-semibold mb-2">No skills added yet</h5>

            <p
              className="text-secondary mx-auto mb-4"
              style={{ maxWidth: 420 }}
            >
              Add up to {limits.maxSkills} skills, rate each one, and pick
              up to {limits.maxImportant} important ones: your top {VERY_IMPORTANT} go
              on every resume.
            </p>

            <Button onClick={openAdd} className="px-4">
              <i className="bi bi-plus-lg me-2" />
              Add Your First Skill
            </Button>
          </Card.Body>
        </Card>
      ) : (
        <>
          <Card className="border-0 shadow-sm mb-4">
            <Card.Body className="p-4">
              <div className="d-flex justify-content-between small mb-2">
                <span className="fw-semibold">Skills added</span>
                <span className={full ? "text-danger" : "text-secondary"}>
                  {skills.length}/{limits.maxSkills}
                </span>
              </div>

              <ProgressBar
                now={(skills.length / limits.maxSkills) * 100}
                variant={full ? "danger" : "primary"}
                style={{ height: 6 }}
              />
            </Card.Body>
          </Card>

          <Card className="border-0 shadow-sm">
            <Tab.Container activeKey={activeTab} onSelect={selectTab}>
              <Card.Header className="bg-body border-bottom-0 pt-3 px-4">
                <Nav variant="tabs" className="flex-nowrap overflow-x-auto overflow-y-hidden">
                  {TABS.map((tab) => {
                    const isActive = tab.key === activeTab;

                    return (
                      <Nav.Item key={tab.key}>
                        <Nav.Link
                          eventKey={tab.key}
                          className={`text-nowrap ${
                            isActive ? "fw-semibold" : "text-secondary"
                          }`}
                        >
                          <i
                            className={`bi ${tab.icon} me-2 ${
                              tab.key === "important" ? "text-warning" : ""
                            }`}
                          />
                          {tab.label}
                          <span
                            className={`badge rounded-pill ms-2 fw-normal ${
                              isActive
                                ? "text-bg-primary"
                                : "text-bg-light border"
                            }`}
                          >
                            {tab.key === "important"
                              ? `${importantCount}/${limits.maxImportant}`
                              : byTab[tab.key].length}
                          </span>
                        </Nav.Link>
                      </Nav.Item>
                    );
                  })}
                </Nav>
              </Card.Header>

              <Card.Body className="p-4" style={{ minHeight: 320 }}>
                <Form.Control
                  type="search"
                  className="mb-3"
                  placeholder="Search skills..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search skills"
                />

                <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                  <p className="small text-secondary mb-0">
                    {reordering
                      ? "Use the arrows to move skills. Changes save automatically."
                      : activeTab === "important"
                        ? "Shown in your chosen order. Click a skill to edit it or change its position."
                        : "Highest level first until you reorder. Click a skill to edit it."}
                  </p>

                  {byTab[activeTab].length > 1 && !query && (
                    <Button
                      size="sm"
                      variant={reordering ? "primary" : "outline-secondary"}
                      onClick={() => setReordering((value) => !value)}
                    >
                      <i className={`bi ${reordering ? "bi-check-lg" : "bi-arrow-left-right"} me-1`} />
                      {reordering ? "Done" : "Reorder"}
                    </Button>
                  )}
                </div>

                {visible.length === 0 ? (
                  <p className="text-secondary mb-0 py-3">{emptyText()}</p>
                ) : (
                  <>
                    {(activeTab === "important" && !query
                      ? [
                        { key: "very", title: `Very important · top ${VERY_IMPORTANT}`, note: "5★ · always on your resumes, profile and portfolio", from: 0, items: visible.slice(0, VERY_IMPORTANT) },
                        { key: "rest", title: "Important", note: "4–5★ · on resumes when chosen", from: VERY_IMPORTANT, items: visible.slice(VERY_IMPORTANT), switchable: true }
                      ].filter((group) => group.items.length)
                      : [{ key: "all", from: 0, items: visible, switchable: activeTab !== "important" && !query }]
                    ).map((group) => (
                      <div key={group.key} className={group.title ? "mb-3" : ""}>
                        {(group.title || group.switchable) && (
                          <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                            {group.title && (
                              <h3 className="h6 fw-semibold mb-0 d-flex align-items-baseline gap-2">
                                <i className={`bi ${group.key === "very" ? "bi-stars text-warning" : "bi-star-fill text-warning opacity-50"}`} aria-hidden="true" />
                                {group.title}
                                <span className="small fw-normal text-secondary">{group.note}</span>
                              </h3>
                            )}
                            {group.switchable && (
                              <span className="ms-auto d-flex flex-wrap gap-2">
                                <GroupSwitch kind="resume" skills={group.items} onChange={setGroupFlag} />
                                <GroupSwitch kind="portfolio" skills={group.items} onChange={setGroupFlag} />
                              </span>
                            )}
                          </div>
                        )}
                        <div className="d-flex flex-wrap gap-2">
                          {group.items.map((skill, offset) => {
                            const index = group.from + offset;
                            return (
                    <span
                              key={skill._id}
                              className="badge rounded-pill bg-primary-subtle text-primary-emphasis border border-primary-subtle fw-medium d-inline-flex align-items-center gap-1 ps-3 pe-2"
                              style={{ fontSize: "0.85rem", paddingTop: "0.4rem", paddingBottom: "0.4rem" }}
                            >
                              {reordering && !query && (
                                <button
                                  type="button"
                                  className="btn btn-link p-0 text-reset lh-1"
                                  style={{ fontSize: "inherit" }}
                                  disabled={savingOrder || index === 0}
                                  aria-label={`Move ${skill.name} earlier`}
                                  title="Move earlier"
                                  onClick={() => moveSkill(index, -1)}
                                >
                                  <i className="bi bi-chevron-left" />
                                </button>
                              )}
      
                              <button
                                type="button"
                                className="btn btn-link p-0 text-reset text-decoration-none fw-medium"
                                style={{ fontSize: "inherit" }}
                                title={`${skill.skillType === "soft" ? "Soft skill" : "Technical"} · ${
                                  skill.lastUsedYear
                                    ? `Last used ${skill.lastUsedYear}`
                                    : "Last used —"
                                } · Click to edit`}
                                onClick={() => openEdit(skill)}
                              >
                                {skill.name}{" "}
                                <span className="fw-normal opacity-75">
                                  ({SKILL_LEVELS[skill.rating]})
                                </span>
                                {(skill.showInPortfolio === false || skill.showInResume === false) && (
                                  <i
                                    className="bi bi-eye-slash ms-1 opacity-75"
                                    title={[skill.showInPortfolio === false && "Hidden from your portfolio", skill.showInResume === false && "Left off your resumes"].filter(Boolean).join("; ")}
                                  />
                                )}
                              </button>
      
                              {reordering && !query && (
                                <button
                                  type="button"
                                  className="btn btn-link p-0 text-reset lh-1"
                                  style={{ fontSize: "inherit" }}
                                  disabled={savingOrder || index === visible.length - 1}
                                  aria-label={`Move ${skill.name} later`}
                                  title="Move later"
                                  onClick={() => moveSkill(index, 1)}
                                >
                                  <i className="bi bi-chevron-right" />
                                </button>
                              )}
      
                              {veryIds.has(skill._id) ? (
                                <i
                                  className="bi bi-file-earmark-check-fill text-success ms-1"
                                  role="img"
                                  aria-label="Always on your resumes"
                                  title="Very important: always on your resumes"
                                />
                              ) : (
                                <button
                                  type="button"
                                  className={`btn btn-link p-0 lh-1 ms-1 ${skill.onResume ? "text-success" : "text-reset opacity-50"}`}
                                  style={{ fontSize: "inherit" }}
                                  aria-pressed={Boolean(skill.onResume)}
                                  aria-label={`${skill.name} on your resumes`}
                                  title={skill.onResume ? "On your resumes. Click to take it off." : "Not on your resumes. Click to add it."}
                                  onClick={() => toggleOnResume(skill)}
                                >
                                  <i className={`bi ${skill.onResume ? "bi-file-earmark-check-fill" : "bi-file-earmark-plus"}`} aria-hidden="true" />
                                </button>
                              )}

                              <button
                                type="button"
                                className="btn-close ms-1"
                                style={{ fontSize: "0.55rem" }}
                                title="Delete"
                                aria-label={`Delete ${skill.name}`}
                                onClick={() => setDeleting(skill)}
                              />
                            </span>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </Card.Body>
            </Tab.Container>
          </Card>
        </>
      )}

      <SkillModal
        show={showModal}
        skill={editing}
        importantCount={importantCount}
        importantIds={byTab.important.map((skill) => skill._id)}
        maxImportant={limits.maxImportant}
        veryImportant={VERY_IMPORTANT}
        existingNames={existingNames}
        onHide={() => setShowModal(false)}
        onSave={saveSkill}
      />

      <Modal
        show={!!deleting}
        onHide={() => {
          if (!deletingBusy) setDeleting(null);
        }}
        centered
        backdrop={deletingBusy ? "static" : true}
        keyboard={!deletingBusy}
      >
        <Modal.Header closeButton={!deletingBusy}>
          <Modal.Title>Delete Skill?</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          Delete <strong>{deleting?.name}</strong>? This action cannot be
          undone.
        </Modal.Body>

        <Modal.Footer>
          <Button
            variant="outline-secondary"
            disabled={deletingBusy}
            onClick={() => setDeleting(null)}
          >
            Cancel
          </Button>

          <Button
            variant="danger"
            disabled={deletingBusy}
            onClick={confirmDelete}
          >
            {deletingBusy ? "Deleting..." : "Delete Skill"}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
