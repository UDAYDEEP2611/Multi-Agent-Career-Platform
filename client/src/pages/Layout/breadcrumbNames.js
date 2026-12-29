import { createContext, useContext, useEffect } from "react";
import { useLocation } from "react-router-dom";

// Names for the breadcrumbs' detail pages ("Acme Corp" rather than
// "Details"), kept by DashboardLayout for as long as the dashboard is open
export const CrumbNamesContext = createContext(() => {});

// A detail page names itself in the breadcrumbs once its item has loaded
export function useCrumbName(name) {
  const setName = useContext(CrumbNamesContext);
  const { pathname } = useLocation();
  const text = typeof name === "string" ? name.trim() : "";

  useEffect(() => {
    if (text) setName(pathname.replace(/\/+$/, ""), text);
  }, [setName, pathname, text]);
}
