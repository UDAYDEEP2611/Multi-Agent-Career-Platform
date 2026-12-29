import axios from "axios";
import { API_URL } from "../staticSite";
import { watchLocked } from "../pages/Security/lockEvents";

const api = watchLocked(axios.create({
  baseURL: `${API_URL}/api/memory`,
  withCredentials: true
}));

// The agents' memory: { facts, episodes, limits }
export const getMemory = () => api.get("/");
// What the agents would recall for a message: { facts, episodes }
export const recallMemory = (q) => api.get("/recall", { params: { q } });
export const addMemoryFact = (text) => api.post("/facts", { text });
export const deleteMemoryFact = (id) => api.delete(`/facts/${id}`);
export const deleteMemoryEpisode = (id) => api.delete(`/episodes/${id}`);
export const clearMemory = () => api.delete("/");
