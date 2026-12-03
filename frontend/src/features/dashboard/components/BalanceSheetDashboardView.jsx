import React from "react";
import { DashboardOverview } from "./DashboardOverview.jsx";

/**
 * Balance Sheet Dashboard View
 * Displays Working Capital, Current Ratio, and Balance Difference metrics.
 * Note: Balance sheets have NO transaction ledger, so transaction table is intentionally omitted.
 */
export function BalanceSheetDashboardView({
  metrics = [],
  chartMotion,
  currency = null,
  onInspectEvidence,
  children,
}) {
  return (
    <div className="fg-balance-dashboard-view">
      <DashboardOverview
        documentType="balance_sheet"
        metrics={metrics}
        chartMotion={chartMotion}
        currency={currency}
        onInspectEvidence={onInspectEvidence}
      />

      <div className="fg-balance-info-notice" role="note">
        <div className="fg-info-content">
          <p>
            Balance sheets show financial position at the reporting date.
            Transaction history is available for bank statements.
          </p>
        </div>
      </div>

      {children}
    </div>
  );
}

export default BalanceSheetDashboardView;
