import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/analytics`,
  withCredentials: true
});

// Pro: { analytics }
export const getAnalytics = () => api.get("/");
