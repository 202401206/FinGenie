import { useSearchParams } from "react-router-dom";
import { DashboardPage } from "../../features/dashboard/DashboardPage.jsx";
import { FinancialSummary } from "../../features/summary/AISummaryPage.jsx";
import SummaryV2Page from "../../features/summary/SummaryV2Page.jsx";
import { useWorkspaceExperience } from "../../state/WorkspaceExperienceContext.js";

export default function RoutedDashboard() {
  const x = useWorkspaceExperience();
  const [query, setQuery] = useSearchParams();
  const documentId = query.get("documentId");
  const sourceRow =
    documentId === x.metadata?.id ? query.get("sourceRow") : null;
  return (
    <DashboardPage
      highlightDocumentId={documentId === x.metadata?.id ? documentId : null}
      highlightSourceRow={sourceRow}
      onClearEvidence={() => {
        const next = new URLSearchParams(query);
        next.delete("documentId");
        next.delete("sourceRow");
        setQuery(next, { replace: true });
      }}
      analysisRequest={{
        ...x.summaryProps.summary.analysis,
        retry: x.summaryProps.summary.retryAnalysis,
      }}
      chartMotion={x.chartMotion}
      workspaceId={x.owned.workspaceId}
      userId={x.auth.user?.id}
      financialEpoch={x.financial.financialEpoch}
      deletionPending={x.financial.deletionPending}
      documentMetadata={x.metadata}
      transactions={x.transactions}
      total={x.total}
      offset={x.offset}
      limit={50}
      transactionLoading={x.transactionLoading}
      transactionError={x.transactionError?.message}
      onPageChange={x.setOffset}
      onRetry={x.refreshTransactions}
      onNavigate={x.onNavigate}
      onInspectEvidence={x.inspectEvidence}
      SummaryComponent={
        x.summaryProps.summary.version === "1.0"
          ? FinancialSummary
          : SummaryV2Page
      }
      summaryProps={x.summaryProps}
    />
  );
}
