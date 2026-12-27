import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/test-scores`,
  withCredentials: true
});

export const getTestScores = () =>
  api.get("/");

export const createTestScore = (data) =>
  api.post("/", data);

export const updateTestScore = (testScoreId, data) =>
  api.patch(`/${testScoreId}`, data);

export const deleteTestScore = (testScoreId) =>
  api.delete(`/${testScoreId}`);
