import { useLocation } from "react-router-dom";

// An admin has two sides: the admin console and their own user pages. The
// switch in the navbar flips between them; the sidebar, menus and footer
// follow the side being shown.
export const VIEW_HOME = { admin: "/dashboard/admin", user: "/dashboard" };

const KEY = "uuv-admin-view";
// Pages that belong to both sides, so they keep the side already showing
const SHARED = ["/dashboard/activity", "/dashboard/change-password"];
const USER_ROOTS = ["/dashboard", "/portfolio", "/resume"];

let lastView = null;

const under = (pathname, root) => pathname === root || pathname.startsWith(`${root}/`);

// The side a page belongs to, or null when it belongs to both
function viewOfPath(pathname) {
  if (under(pathname, VIEW_HOME.admin)) return "admin";
  if (SHARED.some((root) => under(pathname, root))) return null;
  return USER_ROOTS.some((root) => under(pathname, root)) ? "user" : null;
}

// The side shown last in this tab; the console to begin with
export function rememberedView() {
  if (lastView) return lastView;
  try {
    return sessionStorage.getItem(KEY) === "user" ? "user" : "admin";
  } catch {
    return "admin";
  }
}

// null forgets it, for signing out
export function rememberView(view) {
  lastView = view;
  try {
    if (view) sessionStorage.setItem(KEY, view);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage can be unavailable (private mode); lastView still works
  }
}

// "admin" or "user": only admins ever see the admin side
export function useAdminView(user) {
  const { pathname } = useLocation();
  if (user?.role !== "admin") return "user";
  return viewOfPath(pathname) || rememberedView();
}
