import { useCurrentUser } from "../Layout/currentUserContext";
import PortfolioOverview from "./PortfolioOverview";
import PlanBanner from "../Billing/PlanBanner";

export default function Dashboard() {
  const user = useCurrentUser();

  return (
    <div className="container-fluid">
      <PlanBanner />
      <PortfolioOverview username={user?.username} />
    </div>
  );
}
