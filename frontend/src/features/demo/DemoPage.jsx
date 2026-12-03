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
import SummaryV2Page from "../summary/SummaryV2Page.jsx";
import { summarySamples, useDemoSummaryV2 } from "./useDemoSummaryV2.js";
import { DEMO_ANALYSIS, DEMO_TRANSACTIONS } from "../summary/summaryMock.js";
import { DEMO_DOCUMENTS } from "../assistant/demoChat.js";
import { useAssistantConversation } from "../assistant/useAssistantConversation.js";
import { AssistantPage } from "../assistant/AssistantPage.jsx";
import { assistantVersion } from "../ai-v2/api.js";

function OtherSamplePreview({ onNavigate }) {
  return (
    <section
      className="fg-v2-summary fg-v2-summary--embedded"
      aria-label="AI financial summary"
    >
      <h2>AI financial summary</h2>
      <button
        type="button"
        className="fg-v2-text-button"
        onClick={() => onNavigate("summary")}
      >
        Open the selected sample report ↗
      </button>
    </section>
  );
}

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
  const [summaryQuestion, setSummaryQuestion] = useState(null);
  const [seen] = useState(() => new Set());
  const [documentType, setDocumentType] = useState("bank_statement");
  const document = DEMO_DOCUMENTS[documentType];
  const reportDocument = DEMO_DOCUMENTS.bank_statement;
  const [sample, setSample] = useState("bank");
  const summary = useDemoSummaryV2(sample);
  const conversation = useAssistantConversation(
    "demo",
    document.id,
    document.id,
    { version: assistantVersion },
  );
  const rows = adaptTransactionList(DEMO_TRANSACTIONS, reportDocument);
  function onNavigate(page) {
    setSelected(null);
    setView(page === "chat" ? "assistant" : page);
  }
  const summaryProps = {
    workspaceId: reportDocument.id,
    documentMetadata: summarySamples[sample].document,
    summary,
    isDemoMode: true,
    onNavigate,
    onAskAssistant(question) {
      setDocumentType(summarySamples[sample].document.document_type);
      setSummaryQuestion(question);
      onNavigate("assistant");
    },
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
          <button
            className="fg-button"
            type="button"
            onClick={() => onNavigate("summary")}
          >
            Open sample report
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
          key={document.id}
          conversation={conversation}
          version={assistantVersion}
          summaryQuestion={summaryQuestion}
          onSummaryQuestionUsed={() => setSummaryQuestion(null)}
          workspaceId={document.id}
          document={document}
          documentType={documentType}
          demo
          token={null}
          onDemoDocumentChange={setDocumentType}
          onChooseDocument={() => setView("dashboard")}
        />
      ) : view === "summary" ? (
        <>
          <label className="fg-v2-demo-options">
            Sample report
            <select
              value={sample}
              onChange={(event) => setSample(event.target.value)}
            >
              {Object.entries(summarySamples).map(([id, fixture]) => (
                <option key={id} value={id}>
                  {fixture.label}
                </option>
              ))}
            </select>
          </label>
          <SummaryV2Page {...summaryProps} />
        </>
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
          SummaryComponent={
            sample === "bank" ? SummaryV2Page : OtherSamplePreview
          }
          summaryProps={{
            ...summaryProps,
            documentMetadata: summarySamples[sample].document,
          }}
        />
      )}
    </AppLayout>
  );
}
