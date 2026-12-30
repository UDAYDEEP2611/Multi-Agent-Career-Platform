import UpgradeModal from "./UpgradeModal";
import { closeUpgrade, useUpgradePrompt } from "./upgradePrompt";

// The app's one upgrade prompt, opened by openUpgrade(feature)
export default function UpgradeHost() {
  const { open, feature } = useUpgradePrompt();
  return <UpgradeModal show={open} feature={feature} onHide={closeUpgrade} />;
}
