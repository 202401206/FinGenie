import { FinancialMetricsChart } from "./FinancialMetricsChart.jsx";
import { MetricCard } from "./MetricCard.jsx";

const OVERVIEWS = {
  bank_statement: {
    title: "Bank Statement Financial Metrics",
    keys: ["net_cash_flow", "total_credit", "total_debit"],
  },
  balance_sheet: {
    title: "Balance Sheet & Liquidity Health",
    keys: ["working_capital", "current_ratio", "balance_difference"],
  },
};

export function DashboardOverview({
  documentType,
  metrics,
  chartMotion,
  currency,
  onInspectEvidence,
}) {
  const { keys, title } = OVERVIEWS[documentType];
  const rank = (key) => (keys.includes(key) ? keys.indexOf(key) : keys.length);
  const lead = metrics.find(({ key }) => key === keys[0]);
  const supporting = metrics
    .filter(({ key }) => key !== keys[0])
    .sort((left, right) => rank(left.key) - rank(right.key));
  const cardProps = { currency, onInspectEvidence };

  return (
    <section className="fg-dashboard-metrics" aria-label={title}>
      <h2 className="fg-section-title">{title}</h2>
      <div className="fg-dashboard-overview">
        {lead && <MetricCard lead metric={lead} {...cardProps} />}
        <FinancialMetricsChart
          metrics={metrics}
          chartMotion={chartMotion}
          documentType={documentType}
          currency={currency}
        />
        {supporting.length > 0 && (
          <div className="fg-kpi-grid">
            {supporting.map((metric) => (
              <MetricCard key={metric.key} metric={metric} {...cardProps} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
