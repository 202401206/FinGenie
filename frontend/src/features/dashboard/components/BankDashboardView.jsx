import React from "react";
import { DashboardOverview } from "./DashboardOverview.jsx";
import TransactionExplorer from "./TransactionExplorer.jsx";

/**
 * Bank Statement Dashboard View
 * Displays Inflow, Outflow, Net Cash Flow cards + Bank Transaction Explorer
 */
export function BankDashboardView({
  metrics = [],
  chartMotion,
  transactions = [],
  total = 0,
  offset = 0,
  limit = 50,
  currency = null,
  highlightSourceRow = null,
  highlightDocumentId = null,
  onPageChange = null,
  loading = false,
  error = null,
  onRetry = null,
  onInspectEvidence = null,
  children = null,
}) {
  return (
    <div className="fg-bank-dashboard-view">
      <DashboardOverview
        documentType="bank_statement"
        metrics={metrics}
        chartMotion={chartMotion}
        currency={currency}
        onInspectEvidence={onInspectEvidence}
      />

      {/* Paginated Bank Transactions Ledger */}
      <TransactionExplorer
        transactions={transactions}
        total={total}
        offset={offset}
        limit={limit}
        currency={currency}
        highlightSourceRow={highlightSourceRow}
        highlightDocumentId={highlightDocumentId}
        onPageChange={onPageChange}
        loading={loading}
        error={error}
        onRetry={onRetry}
      />

      {/* Slot for children (e.g. Summary Panel, Charts) */}
      {children}
    </div>
  );
}

export default BankDashboardView;
