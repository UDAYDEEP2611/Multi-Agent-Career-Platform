import axios from "axios";
import { API_URL } from "../staticSite";
import { watchLocked } from "../pages/Security/lockEvents";

const api = watchLocked(axios.create({
  baseURL: `${API_URL}/api/mcp`,
  withCredentials: true
}));

// The MCP server, its tools and the user's tokens
export const getMcpAccess = () => api.get("/");
// { name, scopes: ["read"] | ["read", "write"], days } -> { token, tokenInfo }
export const createMcpToken = (data) => api.post("/tokens", data);
export const revokeMcpToken = (id) => api.delete(`/tokens/${id}`);
// { token } -> { token: tokenInfo, tools }: connects with the token's scopes
export const testMcpToken = (token) => api.post("/tokens/test", { token });
