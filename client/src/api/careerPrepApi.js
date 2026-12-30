import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/career-prep`,
  withCredentials: true
});

// { ai, sources: [{ id, label, on, needsKey }], max: { preps, plans } }
export const getCareerPrepStatus = () => api.get("/status");

// Interview Prep
export const getInterviewPreps = () => api.get("/interview");
// { input, role?, jobDescription?, applicationId?, useAi? } -> { prep, ai }
export const createInterviewPrep = (body, signal) => api.post("/interview", body, { signal });
export const getInterviewPrep = (prepId) => api.get(`/interview/${prepId}`);
// { questionId, answer, useAi? } -> { question, feedback, progress }
export const answerInterviewQuestion = (prepId, body, signal) => api.post(`/interview/${prepId}/answer`, body, { signal });
export const deleteInterviewPrep = (prepId) => api.delete(`/interview/${prepId}`);

// Skill Gap Plan
// -> { checks: [{ id, jobTitle, company, createdAt, skills }], applications: [{ _id, company, role, status, hasDescription }] }
export const getGapSources = () => api.get("/gaps");
export const getSkillPlans = () => api.get("/plans");
// { from: "check" | "job" | "skills", logId?, jobDescription?, applicationId?, skills?, target?, hoursPerWeek, useAi? } -> { plan, ai }
export const createSkillPlan = (body, signal) => api.post("/plans", body, { signal });
export const getSkillPlan = (planId) => api.get(`/plans/${planId}`);
export const setPlanStep = (planId, stepId, done) => api.patch(`/plans/${planId}/steps/${stepId}`, { done });
export const deleteSkillPlan = (planId) => api.delete(`/plans/${planId}`);

// Study Questions: sets kept with the interview sets (mode "study")
export const getStudySets = () => api.get("/interview", { params: { mode: "study" } });
// { subject, level?: "all" | "basics" | "intermediate" | "advanced", useAi? } -> { prep, ai }
export const createStudySet = (body, signal) => api.post("/study", body, { signal });

// Ask a Professor: { question, subject?, earlier?: [{ question, answer }], useAi? } -> { reply, ai }
export const askProfessor = (body, signal) => api.post("/ask", body, { signal });
