import axios from "axios";
import { API_URL } from "../staticSite";
import { watchLocked } from "../pages/Security/lockEvents";

const api = watchLocked(axios.create({
  baseURL: `${API_URL}/api/knowledge`,
  withCredentials: true
}));

// The documents the agents answer from: { documents, limits }
export const listKnowledge = () => api.get("/");
// One document with its chunks
export const getKnowledgeDocument = (id) => api.get(`/${id}`);
export const addKnowledgeText = (title, text) => api.post("/text", { title, text });
export const uploadKnowledgeFile = (file, title = "") => {
  const form = new FormData();
  form.append("file", file);
  if (title) form.append("title", title);
  return api.post("/upload", form);
};
export const deleteKnowledgeDocument = (id) => api.delete(`/${id}`);
// What the Q&A agent would retrieve: { mode, stats, results }
export const searchKnowledge = (query) => api.post("/search", { query });
