import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/courses`,
  withCredentials: true
});

export const getCourses = () =>
  api.get("/");

export const createCourse = (data) =>
  api.post("/", data);

export const updateCourse = (courseId, data) =>
  api.patch(`/${courseId}`, data);

export const deleteCourse = (courseId) =>
  api.delete(`/${courseId}`);
