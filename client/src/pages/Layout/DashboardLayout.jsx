import { useCallback, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import GuestBanner from "./GuestBanner";
import StorageBanner from "../Billing/StorageBanner";
import Breadcrumbs from "./Breadcrumbs";
import { CrumbNamesContext } from "./breadcrumbNames";
import { useCurrentUser } from "./currentUserContext";
import ChatWidget from "../Chat/ChatWidget";
import DraftBuffer from "../Chat/DraftBuffer";
import { sectionForPath } from "../Chat/bufferSections";

export default function DashboardLayout() {
  const user = useCurrentUser();
  const { pathname } = useLocation();
  // Bumped when a buffered entry is added, so the section page reloads
  const [refresh, setRefresh] = useState(0);
  const section = sectionForPath(pathname);
  // Detail pages' names for the breadcrumbs, by path
  const [crumbNames, setCrumbNames] = useState({});
  const setCrumbName = useCallback((path, name) => {
    setCrumbNames((previous) => (previous[path] === name ? previous : { ...previous, [path]: name }));
  }, []);

  // An admin is a user too: the console's pages, and their own portfolio
  const inConsole = user?.role === "admin" && pathname.startsWith("/dashboard/admin");

  return (
    <div className="dashboard-layout">
      <Sidebar />

      <main className="dashboard-content">
        <CrumbNamesContext.Provider value={setCrumbName}>
          <Breadcrumbs names={crumbNames} isAdmin={inConsole} />
          {user?.isGuest && <GuestBanner user={user} />}
          {user && !inConsole && <StorageBanner />}
          {section && <DraftBuffer key={section} section={section} onAdded={() => setRefresh((n) => n + 1)} />}
          <Outlet key={refresh} />
        </CrumbNamesContext.Provider>
      </main>

      {!inConsole && <ChatWidget />}
    </div>
  );
}
