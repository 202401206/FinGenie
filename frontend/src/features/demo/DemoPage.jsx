import { AppLayout } from "../../components/layout/AppLayout.jsx";
import { usePreferences } from "../../hooks/usePreferences.js";
import { landingPage } from "../../context/interfacePreferences.js";
import SettingsPage from "../settings/SettingsPage.jsx";
import { TransactionHistoryPage } from "../transactions/TransactionHistoryPage.jsx";
import { TransactionDetailDrawer } from "../transactions/TransactionDetailDrawer.jsx";
import { adaptTransactionList } from "../../utils/transactionAdapter.js";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DashboardPage } from "../dashboard/DashboardPage.jsx";
import AISummaryPage, { FinancialSummary } from "../summary/AISummaryPage.jsx";
import { useDemoSummary } from "../summary/useFinancialSummary.js";
import { DEMO_ANALYSIS, DEMO_TRANSACTIONS } from "../summary/summaryMock.js";
import { DEMO_DOCUMENTS } from "../assistant/demoChat.js";
import { useAssistantConversation } from "../assistant/useAssistantConversation.js";
import { AssistantPage } from "../assistant/AssistantPage.jsx";

export default function DemoPage() {
  const prefs = usePreferences();
  const [view, setView] = useState(() =>
    landingPage(
      prefs?.interface?.landingPage || "home",
      true,
      "bank_statement",
    ),
  );
  const [selected, setSelected] = useState(null);
  const [seen] = useState(() => new Set());
  const [documentType, setDocumentType] = useState("bank_statement");
  const document = DEMO_DOCUMENTS[documentType];
  const reportDocument = DEMO_DOCUMENTS.bank_statement;
  const summary = useDemoSummary(true);
  const conversation = useAssistantConversation(
    "demo",
    document.id,
    document.id,
  );
  const rows = adaptTransactionList(DEMO_TRANSACTIONS, reportDocument);
  function onNavigate(page) {
    setSelected(null);
    setView(page === "chat" ? "assistant" : page);
  }
  const summaryProps = {
    workspaceId: reportDocument.id,
    documentMetadata: reportDocument,
    summary,
    isDemoMode: true,
    onNavigate,
  };
  return (
    <AppLayout activePage={view} onNavigate={onNavigate} demo>
      {view === "home" || view === "upload" ? (
        <section className="fg-empty-panel">
          <h1>FinGenie synthetic demo</h1>
          <p>Explore a sample bank statement and simulated AI replies.</p>
          <button
            className="fg-button fg-button--primary"
            onClick={() => onNavigate("dashboard")}
          >
            Open sample dashboard
          </button>
          <Link to="/login">Back to sign in</Link>
        </section>
      ) : view === "settings" ? (
        <SettingsPage />
      ) : view === "transactions" ? (
        <>
          <TransactionHistoryPage
            transactions={rows}
            total={rows.length}
            documentMetadata={reportDocument}
            onSelectTransaction={setSelected}
          />
          <TransactionDetailDrawer
            isOpen={Boolean(selected)}
            transaction={selected}
            onClose={() => setSelected(null)}
          />
        </>
      ) : view === "assistant" ? (
        <AssistantPage
          conversation={conversation}
          workspaceId={document.id}
          document={document}
          documentType={documentType}
          demo
          token={null}
          onDemoDocumentChange={setDocumentType}
          onChooseDocument={() => setView("dashboard")}
        />
      ) : view === "summary" ? (
        <AISummaryPage {...summaryProps} />
      ) : (
        <DashboardPage
          isDemoMode
          workspaceId={reportDocument.id}
          analysis={DEMO_ANALYSIS.analysis}
          documentMetadata={reportDocument}
          transactions={rows}
          chartMotion={{ seen, key: "demo" }}
          total={DEMO_TRANSACTIONS.length}
          onNavigate={onNavigate}
          SummaryComponent={FinancialSummary}
          summaryProps={{
            ...summaryProps,
            documentMetadata: DEMO_DOCUMENTS.bank_statement,
          }}
        />
      )}
    </AppLayout>
  );
}
