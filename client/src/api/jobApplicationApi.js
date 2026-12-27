import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/applications`,
  withCredentials: true
});

// { max, statuses, applications }
export const getApplications = () => api.get("/");

// { company, role, jobUrl?, location?, status?, notes?, resume?: { designId, name },
//   matchLogId?: a Log Book entry to copy the Resume Check score from, appliedOn?, ... }
export const createApplication = (data) => api.post("/", data);

// Moving a card sends { status }; matchLogId: null removes the score
export const updateApplication = (applicationId, data) => api.patch(`/${applicationId}`, data);

export const deleteApplication = (applicationId) => api.delete(`/${applicationId}`);
