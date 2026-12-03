import { useCallback } from "react";
import { Notice } from "../../components/ui/Notice.jsx";
import { useOwnedRead } from "../../state/useOwnedRead.js";
import SummaryV2Page from "../summary/SummaryV2Page.jsx";
import { FinancialChart } from "../ai-v2/components/FinancialChart.jsx";
import { FinancialTable } from "../ai-v2/components/FinancialTable.jsx";
import { MetricLine } from "../ai-v2/components/FinancialInsights.jsx";
import { demoReportingPeriod, loadDemoReport } from "./demoDocuments.js";

export default function SampleDashboard({
  sample,
  document,
  summaryProps,
  context,
  privacy,
}) {
  const load = useCallback(() => loadDemoReport(sample), [sample]);
  const result = useOwnedRead(sample, load, !privacy);
  const report = result.data;
  const bank = document.document_type === "bank_statement";
  const section =
    report?.sections[bank ? "cash_flow_trends" : "position_and_reconciliation"];
  return (
    <section className="fg-page fg-demo-dashboard">
      <header className="fg-upload-heading">
        <h1>
          {bank ? "Financial Statement Dashboard" : "Balance Sheet Dashboard"}
        </h1>
        <p>
          {privacy ? "Source document hidden" : document.original_filename} ·{" "}
          {demoReportingPeriod(document)}
        </p>
      </header>
      {privacy ? (
        <Notice title="Financial amounts hidden in Privacy mode" />
      ) : result.error ? (
        <Notice
          title="The sample could not be loaded"
          onRetry={result.refresh}
        />
      ) : !report ? (
        <Notice title="Loading sample dashboard…" />
      ) : (
        <>
          {section?.reconciled === false && (
            <Notice title="Unreconciled balance sheet">
              Reported assets do not equal liabilities plus equity. Liquidity
              and leverage ratios are unavailable.
            </Notice>
          )}
          <MetricLine metrics={report.metrics} context={context} />
          {bank && section?.charts[0] && (
            <FinancialChart chart={section.charts[0]} context={context} />
          )}
          {!bank && section?.tables[0] && (
            <FinancialTable table={section.tables[0]} context={context} />
          )}
        </>
      )}
      <SummaryV2Page {...summaryProps} embedded />
    </section>
  );
}
