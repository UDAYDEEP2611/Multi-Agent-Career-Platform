// Small helpers shared by Interview Prep and the Skill Gap Plan

export const errorText = (error, fallback) => error?.response?.data?.message || fallback;

export const shortDate = (value) => (value ? new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
