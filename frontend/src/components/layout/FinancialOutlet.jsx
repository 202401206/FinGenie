import { Link, Outlet, matchPath, useLocation } from "react-router-dom";
import { useFinancialData } from "../../state/index.js";
import { Notice } from "../ui/Notice.jsx";
export function FinancialOutlet({ children }) {
  const { deletionPending } = useFinancialData();
  const location = useLocation();
  if (deletionPending && !matchPath("/settings", location.pathname))
    return (
      <Notice title="Financial data hidden during deletion">
        <Link to="/settings">Resume deletion in Settings</Link>
      </Notice>
    );
  return children ?? <Outlet />;
}
