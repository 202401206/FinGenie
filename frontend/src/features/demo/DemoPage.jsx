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
  const [view, setView] = useState("dashboard");
  const [documentType, setDocumentType] = useState("bank_statement");
  const document = DEMO_DOCUMENTS[documentType];
  const reportDocument = DEMO_DOCUMENTS.bank_statement;
  const summary = useDemoSummary(true);
  const conversation = useAssistantConversation(
    "demo",
    document.id,
    document.id,
  );
  const onNavigate = (name) =>
    setView(
      name === "chat"
        ? "assistant"
        : name === "summary"
          ? "summary"
          : "dashboard",
    );
  const summaryProps = {
    workspaceId: reportDocument.id,
    documentMetadata: reportDocument,
    summary,
    isDemoMode: true,
    onNavigate,
  };
  return (
    <main style={{ padding: "24px" }}>
      <h1>FinGenie synthetic demo</h1>
      <p>
        Sample data and simulated AI replies. This demo does not access your
        saved documents.
      </p>
      <nav aria-label="Demo navigation">
        <button onClick={() => setView("dashboard")}>Dashboard</button>{" "}
        <button onClick={() => setView("summary")}>Summary</button>{" "}
        <button onClick={() => setView("assistant")}>Assistant</button>{" "}
        <Link to="/login">Back to sign in</Link>
      </nav>
      {view === "assistant" ? (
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
          transactions={DEMO_TRANSACTIONS}
          total={DEMO_TRANSACTIONS.length}
          onNavigate={onNavigate}
          SummaryComponent={FinancialSummary}
          summaryProps={{
            ...summaryProps,
            documentMetadata: DEMO_DOCUMENTS.bank_statement,
          }}
        />
      )}
    </main>
  );
}
