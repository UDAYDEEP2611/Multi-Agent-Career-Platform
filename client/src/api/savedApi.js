import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/saved`,
  withCredentials: true
});

// { storage, plan, udovra }
export const getStorage = () => api.get("/storage");
// { items: [{ kind, id, title, detail, link, createdAt, expiresAt, saved, bytes }], storage }
export const getSavedItems = () => api.get("/");
// Save for future review. Documents may send their edited content.
export const saveItem = (kind, id, body = {}) => api.post(`/${kind}/${id}`, body);
export const deleteSavedItem = (kind, id) => api.delete(`/${kind}/${id}`);
export const exportSavedItem = (kind, id) => api.get(`/${kind}/${id}/export`, { responseType: "blob" });
