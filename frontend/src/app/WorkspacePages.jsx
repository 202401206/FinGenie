import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { DashboardPage } from "../features/dashboard/DashboardPage.jsx";
import AISummaryPage, {
  FinancialSummary,
} from "../features/summary/AISummaryPage.jsx";
import SummaryV2Page from "../features/summary/SummaryV2Page.jsx";
import { AssistantPage } from "../features/assistant/AssistantPage.jsx";
import { TransactionHistoryPage } from "../features/transactions/TransactionHistoryPage.jsx";
import { TransactionDetailDrawer } from "../features/transactions/TransactionDetailDrawer.jsx";
import { useWorkspaceExperience } from "../state/WorkspaceExperienceContext.js";

export function RoutedDashboard() {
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
export function RoutedSummary() {
  const props = useWorkspaceExperience().summaryProps;
  return props.summary.version === "1.0" ? (
    <AISummaryPage {...props} />
  ) : (
    <SummaryV2Page {...props} />
  );
}
export function RoutedAssistant() {
  const x = useWorkspaceExperience();
  const location = useLocation();
  const navigate = useNavigate();
  const prompt = location.state?.summaryQuestion;
  const summaryQuestion =
    prompt?.documentId === x.metadata?.id &&
    typeof prompt?.question === "string"
      ? prompt.question
      : null;
  return (
    <AssistantPage
      conversation={x.conversation}
      version={x.assistantVersion}
      summaryQuestion={summaryQuestion}
      onSummaryQuestionUsed={() =>
        navigate(location.pathname + location.search, {
          replace: true,
          state: null,
          preventScrollReset: true,
        })
      }
      workspaceId={x.owned.workspaceId}
      document={x.metadata}
      documentType={x.owned.workspace?.document_type}
      loading={x.owned.status === "loading"}
      documentError={x.owned.error}
      token={x.auth.session?.access_token}
      demo={false}
      onRetryDocument={x.owned.refreshWorkspace}
      onChooseDocument={() => x.onNavigate("documents")}
    />
  );
}
export function RoutedTransactions() {
  const x = useWorkspaceExperience();
  const [selected, setSelected] = useState(null);
  if (x.owned.workspace?.document_type === "balance_sheet")
    return <p>Balance sheets do not have a bank transaction ledger.</p>;
  return (
    <>
      <TransactionHistoryPage
        transactions={x.transactions}
        total={x.total}
        offset={x.offset}
        limit={50}
        documentMetadata={x.metadata}
        loading={x.transactionLoading}
        error={x.transactionError?.message}
        onPageChange={x.setOffset}
        onRetry={x.refreshTransactions}
        onSelectTransaction={setSelected}
        onNavigateUpload={() => x.onNavigate("upload")}
      />
      <TransactionDetailDrawer
        transaction={selected}
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
      />
    </>
  );
}
