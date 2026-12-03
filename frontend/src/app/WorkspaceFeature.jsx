import { Link } from "react-router-dom";
import { useWorkspace, useFinancialData } from "../state/index.js";
import { useAppAuth } from "./authAdapter.js";
import { OwnerPage } from "./routeRegistry.jsx";
import { Notice } from "../components/ui/Notice.jsx";
/** Never mount a financial owner page before its route workspace has been verified. */
export function WorkspaceFeature({ feature, name }) {
  const { workspaceId, workspace, status, error, refreshWorkspace } =
    useWorkspace();
  const { user } = useAppAuth();
  const { financialEpoch, deletionPending } = useFinancialData();
  if (deletionPending)
    return (
      <Notice title="Financial data hidden during deletion">
        <Link to="/settings">Resume deletion in Settings</Link>
      </Notice>
    );
  if (error)
    return (
      <Notice
        title="Workspace unavailable"
        error={error.status === 404 ? "This workspace is unavailable." : error}
        onRetry={refreshWorkspace}
      />
    );
  if (status !== "ready" || workspace?.id !== workspaceId)
    return <Notice title="Verifying workspace…" />;
  return (
    <OwnerPage
      key={`${user?.id}:${workspaceId}:${financialEpoch}`}
      feature={feature}
      name={name}
    />
  );
}
