import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/admin`,
  withCredentials: true
});

export const getAdminUsers = () =>
  api.get("/users");

// data: { role?: "user" | "admin", isDisabled?: boolean }
export const updateAdminUser = (userId, data) =>
  api.patch(`/users/${userId}`, data);

export const getAdminStorage = () =>
  api.get("/storage");

export const getAdminOverview = () =>
  api.get("/overview");

export const deleteAdminUser = (userId, confirm) =>
  api.delete(`/users/${userId}`, { data: { confirm } });

export const signOutAdminUser = (userId) =>
  api.post(`/users/${userId}/sign-out`);

export const getAdminSessions = () =>
  api.get("/sessions");

export const endAdminSession = (handle) =>
  api.delete(`/sessions/${handle}`);

export const cleanExpiredSessions = () =>
  api.post("/sessions/clean-expired");

export const getAdminDatabases = () =>
  api.get("/databases");

export const deleteOrphanedDatabase = (userId, confirm) =>
  api.delete(`/databases/${userId}`, { data: { confirm } });

export const getAdminSystem = () =>
  api.get("/system");

export const clearAdminCache = () =>
  api.post("/system/clear-cache");

export const getAdminAudit = (limit = 200) =>
  api.get("/audit", { params: { limit } });

// The MCP server: health, metrics, tools, tokens, incidents
export const getAdminMcp = () =>
  api.get("/mcp");

// A synthetic check that calls read tools in-process
export const runAdminMcpProbe = () =>
  api.post("/mcp/probe");

// changes: { status?, rootCause?, resolution?, note? }
export const updateAdminMcpIncident = (id, changes) =>
  api.patch(`/mcp/incidents/${id}`, changes);
