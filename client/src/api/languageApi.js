import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/languages`,
  withCredentials: true
});

export const getLanguages = () =>
  api.get("/");

export const createLanguage = (data) =>
  api.post("/", data);

export const updateLanguage = (languageId, data) =>
  api.patch(`/${languageId}`, data);

export const deleteLanguage = (languageId) =>
  api.delete(`/${languageId}`);
