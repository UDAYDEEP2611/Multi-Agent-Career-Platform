import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/visibility`,
  withCredentials: true
});

// section: experience, education, projects, certifications, achievements,
// volunteering, publications, patents, interests, courses, languages, testScores,
// recommendations or skills
// flags: { showInPortfolio?, showInResume? }
export const updateVisibility = (section, id, flags) =>
  api.patch(`/${section}/${id}`, flags);

// The same for several entries of one section at once
export const updateManyVisibility = (section, ids, flags) =>
  api.patch(`/${section}`, { ids, ...flags });
