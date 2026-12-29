import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/cover-letter`,
  withCredentials: true
});

// { jobDescription, company?, jobTitle?, hiringManager?, length: "short" | "medium" | "long", useAi? }
// -> { letter: { name, contact, recipient, greeting, paragraphs, closing, signature },
//      job: { company, jobTitle }, match: { overall, used, gaps }, aiUsed, ai, notes }
export const writeCoverLetter = (body, signal) => api.post("/", body, { signal });
