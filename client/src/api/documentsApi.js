import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/documents`,
  withCredentials: true
});

// Built resumes and letters: { documents }
export const getDocuments = (kind) => api.get("/", { params: kind ? { kind } : {} });
// { document, content }
export const getDocument = (id) => api.get(`/${id}`);
// Pro: saved versions grouped by job: { groups }
export const getVersions = (kind) => api.get("/versions", { params: kind ? { kind } : {} });
// Pro: { before, after, lines: [{ type, text }], added, removed }
export const compareVersions = (id, otherId) => api.get(`/${id}/compare/${otherId}`);
// Pro: { document, content }
export const restoreVersion = (id) => api.post(`/${id}/restore`);
export const labelVersion = (id, label) => api.patch(`/${id}`, { label });
