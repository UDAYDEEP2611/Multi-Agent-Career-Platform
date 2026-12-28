import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/applications`,
  withCredentials: true
});

// { max, statuses, applications }
export const getApplications = () => api.get("/");

// { company, role, jobUrl?, location?, status?, notes?, jobDescription?, resume?: { designId, name },
//   matchLogId?: a Log Book entry to copy the Resume Check score from, appliedOn?, ... }
export const createApplication = (data) => api.post("/", data);

// Moving a card sends { status }; matchLogId: null removes the score
export const updateApplication = (applicationId, data) => api.patch(`/${applicationId}`, data);

export const deleteApplication = (applicationId) => api.delete(`/${applicationId}`);

// The resume file sent for a job: PDF or DOCX, up to 10 MB
export const uploadResumeFile = (applicationId, file) => {
  const data = new FormData();
  data.append("file", file);
  return api.post(`/${applicationId}/resume-file`, data);
};

export const getResumeFile = (applicationId) => api.get(`/${applicationId}/resume-file`, { responseType: "blob" });

export const deleteResumeFile = (applicationId) => api.delete(`/${applicationId}/resume-file`);
