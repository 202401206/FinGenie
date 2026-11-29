import React from "react";
import {
  formatCurrency,
  formatCurrencyLabel,
} from "../../../utils/formatters.js";

/**
 * Accessible, responsive visualization for verified analysis metrics.
 * Strictly visualizes actual returned data without fabricating time-series.
 * Keeps unitless ratios strictly separated from monetary currency values.
 * Omits or marks unavailable metrics instead of falsely plotting them as 0.00.
 */
export function FinancialMetricsChart({
  metrics = [],
  documentType = "bank_statement",
  currency = null,
}) {
  if (!metrics || metrics.length === 0) return null;

  const displayCurrency = formatCurrencyLabel(currency);

  if (documentType === "balance_sheet") {
    const wcMetric = metrics.find((m) => m.key === "working_capital");
    const ratioMetric = metrics.find((m) => m.key === "current_ratio");
    const diffMetric = metrics.find((m) => m.key === "balance_difference");

    const wcAvailable =
      wcMetric &&
      wcMetric.status === "available" &&
      wcMetric.value !== null &&
      wcMetric.value !== undefined;
    const ratioAvailable =
      ratioMetric &&
      ratioMetric.status === "available" &&
      ratioMetric.value !== null &&
      ratioMetric.value !== undefined;
    const diffAvailable =
      diffMetric &&
      diffMetric.status === "available" &&
      diffMetric.value !== null &&
      diffMetric.value !== undefined;

    const wcValue = wcAvailable ? Number(wcMetric.value) : null;
    const ratioValue = ratioAvailable ? Number(ratioMetric.value) : null;
    const diffValue = diffAvailable ? Number(diffMetric.value) : null;

    return (
      <section
        className="fg-metrics-chart-panel"
        aria-label="Balance Sheet Liquidity Analysis"
      >
        <div className="fg-chart-header">
          <h4 className="fg-chart-title">Balance Sheet Visual Position</h4>
          <span className="fg-chart-legend-unit">
            Base Currency: {displayCurrency}
          </span>
        </div>

        <div className="fg-chart-grid-balance">
          {/* Working Capital Bar */}
          <div className="fg-chart-card">
            <span className="fg-chart-card-label">
              Working Capital Position
            </span>
            <div className="fg-chart-card-val">
              {wcAvailable ? formatCurrency(wcValue, currency) : "—"}
            </div>
            <div className="fg-bar-track">
              <div
                className={`fg-bar-fill ${wcAvailable && wcValue >= 0 ? "positive" : wcAvailable ? "negative" : "unavailable"}`}
                style={{ width: wcAvailable ? "100%" : "0%" }}
                role="progressbar"
                aria-valuenow={wcAvailable ? wcValue : undefined}
                aria-label="Working Capital"
              />
            </div>
            <span className="fg-chart-subtext">
              {wcAvailable
                ? wcValue >= 0
                  ? "Adequate short-term liquidity cushion"
                  : "Negative working capital warning"
                : wcMetric?.reason
                  ? `Unavailable: ${wcMetric.reason}`
                  : "Working capital unavailable"}
            </span>
          </div>

          {/* Current Ratio Gauge - strictly separated from currency */}
          <div className="fg-chart-card">
            <span className="fg-chart-card-label">
              Current Ratio (Unitless)
            </span>
            <div className="fg-chart-card-val ratio">
              {ratioAvailable ? ratioValue.toFixed(2) : "—"}
            </div>
            <div className="fg-bar-track">
              <div
                className={`fg-bar-fill ${ratioAvailable && ratioValue >= 1.5 ? "healthy" : ratioAvailable ? "warning" : "unavailable"}`}
                style={{
                  width: ratioAvailable
                    ? `${Math.min(100, (ratioValue / 3) * 100)}%`
                    : "0%",
                }}
                role="progressbar"
                aria-valuenow={ratioAvailable ? ratioValue : undefined}
                aria-label="Current Ratio"
              />
            </div>
            <span className="fg-chart-subtext">
              {ratioAvailable
                ? `Standard target: ≥ 1.50 • Current: ${ratioValue.toFixed(2)}`
                : ratioMetric?.reason
                  ? `Unavailable: ${ratioMetric.reason}`
                  : "Current ratio unavailable"}
            </span>
          </div>

          {/* Balance Reconciliation Difference */}
          <div className="fg-chart-card">
            <span className="fg-chart-card-label">
              Assets vs (Liabilities + Equity)
            </span>
            <div className="fg-chart-card-val">
              {diffAvailable ? formatCurrency(diffValue, currency) : "—"}
            </div>
            <div className="fg-bar-track">
              <div
                className={`fg-bar-fill ${diffAvailable && diffValue === 0 ? "balanced" : diffAvailable ? "negative" : "unavailable"}`}
                style={{ width: diffAvailable ? "100%" : "0%" }}
                role="progressbar"
                aria-valuenow={diffAvailable ? diffValue : undefined}
                aria-label="Balance Difference"
              />
            </div>
            <span className="fg-chart-subtext">
              {diffAvailable
                ? diffValue === 0
                  ? "Perfect mathematical balance (Difference: 0)"
                  : "Discrepancy detected"
                : diffMetric?.reason
                  ? `Unavailable: ${diffMetric.reason}`
                  : "Reconciliation status unavailable"}
            </span>
          </div>
        </div>
      </section>
    );
  }

  // Bank Statement Mode
  const creditMetric = metrics.find((m) => m.key === "total_credit");
  const debitMetric = metrics.find((m) => m.key === "total_debit");
  const netMetric = metrics.find((m) => m.key === "net_cash_flow");

  const creditAvailable =
    creditMetric &&
    creditMetric.status === "available" &&
    creditMetric.value !== null &&
    creditMetric.value !== undefined;
  const debitAvailable =
    debitMetric &&
    debitMetric.status === "available" &&
    debitMetric.value !== null &&
    debitMetric.value !== undefined;
  const netAvailable =
    netMetric &&
    netMetric.status === "available" &&
    netMetric.value !== null &&
    netMetric.value !== undefined;

  const creditVal = creditAvailable
    ? Math.max(0, Number(creditMetric.value))
    : null;
  const debitVal = debitAvailable
    ? Math.max(0, Number(debitMetric.value))
    : null;
  const netVal = netAvailable ? Number(netMetric.value) : null;

  const hasAnyAvailable = creditAvailable || debitAvailable || netAvailable;
  const maxVal = Math.max(
    creditVal || 0,
    debitVal || 0,
    netVal !== null ? Math.abs(netVal) : 0,
    1,
  );

  const creditPct = creditAvailable
    ? Math.min(100, Math.round((creditVal / maxVal) * 100))
    : 0;
  const debitPct = debitAvailable
    ? Math.min(100, Math.round((debitVal / maxVal) * 100))
    : 0;
  const netPct = netAvailable
    ? Math.min(100, Math.round((Math.abs(netVal) / maxVal) * 100))
    : 0;

  return (
    <section
      className="fg-metrics-chart-panel"
      aria-label="Statement Cash Flow Distribution Chart"
    >
      <div className="fg-chart-header">
        <h4 className="fg-chart-title">Inflow vs. Outflow Distribution</h4>
        <span className="fg-chart-legend-unit">Unit: {displayCurrency}</span>
      </div>

      {!hasAnyAvailable ? (
        <div className="fg-chart-empty-notice" role="note">
          <p>Bank metrics are unavailable for distribution plotting.</p>
        </div>
      ) : (
        <div className="fg-chart-bars">
          {/* Credits / Inflow Bar */}
          <div className="fg-chart-row">
            <div className="fg-chart-row-meta">
              <span className="fg-chart-row-label">Total Inflow (Credits)</span>
              <span className="fg-chart-row-val">
                {creditAvailable
                  ? formatCurrency(creditVal, currency)
                  : creditMetric?.reason
                    ? `— (${creditMetric.reason})`
                    : "—"}
              </span>
            </div>
            <div className="fg-bar-track">
              {creditAvailable ? (
                <div
                  className="fg-bar-fill credit"
                  style={{ width: `${creditPct}%` }}
                  role="progressbar"
                  aria-valuenow={creditVal}
                  aria-valuemin={0}
                  aria-valuemax={maxVal}
                  aria-label="Total Inflow"
                />
              ) : (
                <div
                  className="fg-bar-fill unavailable"
                  style={{ width: "0%" }}
                />
              )}
            </div>
          </div>

          {/* Debits / Outflow Bar */}
          <div className="fg-chart-row">
            <div className="fg-chart-row-meta">
              <span className="fg-chart-row-label">Total Outflow (Debits)</span>
              <span className="fg-chart-row-val">
                {debitAvailable
                  ? formatCurrency(debitVal, currency)
                  : debitMetric?.reason
                    ? `— (${debitMetric.reason})`
                    : "—"}
              </span>
            </div>
            <div className="fg-bar-track">
              {debitAvailable ? (
                <div
                  className="fg-bar-fill debit"
                  style={{ width: `${debitPct}%` }}
                  role="progressbar"
                  aria-valuenow={debitVal}
                  aria-valuemin={0}
                  aria-valuemax={maxVal}
                  aria-label="Total Outflow"
                />
              ) : (
                <div
                  className="fg-bar-fill unavailable"
                  style={{ width: "0%" }}
                />
              )}
            </div>
          </div>

          {/* Net Cash Flow Bar */}
          <div className="fg-chart-row">
            <div className="fg-chart-row-meta">
              <span className="fg-chart-row-label">Net Cash Flow</span>
              <span
                className={`fg-chart-row-val ${netAvailable && netVal >= 0 ? "positive" : netAvailable ? "negative" : ""}`}
              >
                {netAvailable
                  ? formatCurrency(netVal, currency)
                  : netMetric?.reason
                    ? `— (${netMetric.reason})`
                    : "—"}
              </span>
            </div>
            <div className="fg-bar-track">
              {netAvailable ? (
                <div
                  className={`fg-bar-fill ${netVal >= 0 ? "net-positive" : "net-negative"}`}
                  style={{ width: `${netPct}%` }}
                  role="progressbar"
                  aria-valuenow={netVal}
                  aria-label="Net Cash Flow"
                />
              ) : (
                <div
                  className="fg-bar-fill unavailable"
                  style={{ width: "0%" }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default FinancialMetricsChart;
