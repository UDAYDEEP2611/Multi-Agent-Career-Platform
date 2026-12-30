import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/exports`,
  withCredentials: true
});

// { kind, fileName, removeWatermark, html, css, htmlAttributes, bodyAttributes }
// -> the PDF file. The server decides whether the mark goes on (X-Watermark).
export const exportPdf = (body) => api.post("/pdf", body, { responseType: "blob", timeout: 120000 });
