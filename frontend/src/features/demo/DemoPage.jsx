import { useCallback, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AppLayout } from "../../components/layout/AppLayout.jsx";
import { Notice } from "../../components/ui/Notice.jsx";
import { usePreferences } from "../../hooks/usePreferences.js";
import { landingPage, PAGES } from "../../context/interfacePreferences.js";
import { useOwnedRead } from "../../state/useOwnedRead.js";
import { formatDate } from "../../utils/formatters.js";
import { adaptTransactionList } from "../../utils/transactionAdapter.js";
import SettingsPage from "../settings/SettingsPage.jsx";
import { TransactionHistoryPage } from "../transactions/TransactionHistoryPage.jsx";
import { TransactionDetailDrawer } from "../transactions/TransactionDetailDrawer.jsx";
import SummaryV2Page from "../summary/SummaryV2Page.jsx";
import { FinancialChart } from "../ai-v2/components/FinancialChart.jsx";
import { FinancialTable } from "../ai-v2/components/FinancialTable.jsx";
import { MetricLine } from "../ai-v2/components/FinancialInsights.jsx";
import { useAssistantConversation } from "../assistant/useAssistantConversation.js";
import { AssistantPage } from "../assistant/AssistantPage.jsx";
import { demoDocuments, demoLedger, loadDemoReport } from "./demoDocuments.js";
import { useDemoSummaryV2 } from "./useDemoSummaryV2.js";
import "./DemoPage.css";

const samples = Object.entries(demoDocuments);
const workspaceItems = samples.map(([, { workspaceId, name, document }]) => ({
  id: workspaceId,
  name,
  document_type: document.document_type,
}));
const availablePages = [
  "home",
  "detail",
  ...PAGES.map(({ id }) => id).filter((id) => id !== "upload"),
];

function period(document) {
  return document.reporting_date
    ? formatDate(document.reporting_date)
    : `${formatDate(document.period_start)} – ${formatDate(document.period_end)}`;
}

function DocumentLibrary({ current, privacy, onSelect, onInspect }) {
  return (
    <section className="fg-page fg-demo-library">
      <header className="fg-upload-heading">
        <h1>Documents</h1>
        <p>FinGenie synthetic demo · Four sample documents to explore.</p>
      </header>
      <ul className="workspace-list">
        {samples.map(([id, { name, document }]) => (
          <li key={id} className="panel">
            <div>
              <h2>{name}</h2>
              <p>
                {privacy ? "Sample document" : document.original_filename} ·{" "}
                {period(document)}
              </p>
            </div>
            <div className="actions">
              <button
                type="button"
                onClick={() => onInspect(id)}
                aria-label={`Inspect ${name}`}
              >
                Inspect
              </button>
              <button
                type="button"
                onClick={() => onSelect(id, "dashboard")}
                aria-label={`Open ${name}`}
                className="fg-button fg-button--primary"
              >
                {current === id ? "Open selected sample" : "Open workspace"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="fg-v2-muted">
        For your own documents,{" "}
        <Link to="/upload">sign in to upload a file</Link>.
      </p>
    </section>
  );
}

function SampleDetail({ sample, privacy, onNavigate }) {
  const { name, document } = demoDocuments[sample];
  const bank = document.document_type === "bank_statement";
  return (
    <section className="fg-page fg-demo-detail">
      <header className="fg-upload-heading">
        <button
          type="button"
          className="fg-v2-text-button"
          onClick={() => onNavigate("home")}
        >
          ← Back to Documents
        </button>
        <h1>{name}</h1>
        {!privacy && <p>{document.original_filename}</p>}
      </header>
      <dl className="fg-v2-support">
        <div>
          <dt>Status</dt>
          <dd>Processed synthetic sample</dd>
        </div>
        <div>
          <dt>{bank ? "Statement period" : "Reporting date"}</dt>
          <dd>{period(document)}</dd>
        </div>
        <div>
          <dt>Currency</dt>
          <dd>{document.currency}</dd>
        </div>
      </dl>
      <p>
        {bank
          ? "Includes a statement ledger, sample dashboard, Summary, and Assistant."
          : "Includes a financial position dashboard, Summary, and Assistant. Balance sheets have no transaction ledger."}
      </p>
      <div className="actions">
        {[
          ["dashboard", "Dashboard"],
          ["summary", "AI Summary"],
          ["assistant", "AI Assistant"],
          ...(bank ? [["transactions", "Transactions"]] : []),
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="fg-button"
            onClick={() => onNavigate(id)}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}

function SampleDashboard({ sample, document, summaryProps, context, privacy }) {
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
          {period(document)}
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

export default function DemoPage() {
  const prefs = usePreferences();
  const privacy = Boolean(prefs?.interface?.privacy);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedSample = params.get("sample");
  const sample = Object.hasOwn(demoDocuments, requestedSample)
    ? requestedSample
    : null;
  const document = sample ? demoDocuments[sample].document : null;
  const workspaceId = sample ? demoDocuments[sample].workspaceId : null;
  const requestedPage = params.get("view");
  const view = availablePages.includes(requestedPage)
    ? requestedPage
    : landingPage(
        prefs?.interface?.landingPage || "home",
        Boolean(document),
        document?.document_type,
      );
  const activePage = view === "detail" || view === "upload" ? "home" : view;
  const [prompt, setPrompt] = useState(null);
  const [selection, setSelection] = useState(null);
  const summary = useDemoSummaryV2(sample);
  const conversation = useAssistantConversation(
    "demo",
    workspaceId,
    document?.id,
    { version: "2.0" },
  );
  const rows = document ? demoLedger(sample) : null;

  function open(page, key = sample) {
    setSelection(null);
    const next = new URLSearchParams();
    if (key) next.set("sample", key);
    if (page !== "home") next.set("view", page);
    setParams(next);
  }

  function selectWorkspace(id) {
    const key = samples.find(([, item]) => item.workspaceId === id)?.[0];
    if (!key) return;
    const type = demoDocuments[key].document.document_type;
    const current = ["assistant", "summary", "transactions"].includes(view)
      ? view
      : "dashboard";
    open(landingPage(current, true, type), key);
  }

  const evidence = {
    canInspectSource: (row) =>
      Boolean(rows?.some(({ source_row }) => source_row === row)),
    onInspectSource(row) {
      if (privacy) return;
      const match = rows?.find(({ source_row }) => source_row === row);
      if (!match) return;
      open("transactions");
      setSelection({ sample, row: match });
    },
  };
  const summaryProps = {
    workspaceId,
    documentMetadata: document,
    summary,
    isDemoMode: true,
    onNavigate: open,
    ...evidence,
    onAskAssistant(question) {
      setPrompt({ sample, question });
      open("assistant");
    },
  };

  return (
    <AppLayout
      activePage={activePage}
      onNavigate={open}
      demo
      onExitDemo={() => navigate("/login?reauth=1", { replace: true })}
      workspaceList={{ items: workspaceItems, status: "ready" }}
      workspaceLabel={sample ? demoDocuments[sample].name : "Sample documents"}
      selectedWorkspaceId={workspaceId}
      onSelectWorkspace={selectWorkspace}
    >
      {activePage === "home" ? (
        view === "detail" && sample ? (
          <SampleDetail sample={sample} privacy={privacy} onNavigate={open} />
        ) : (
          <DocumentLibrary
            current={sample}
            privacy={privacy}
            onSelect={(key, page) => open(page, key)}
            onInspect={(key) => open("detail", key)}
          />
        )
      ) : view === "settings" ? (
        <SettingsPage />
      ) : !document ? (
        <Notice title="Choose a sample document">
          <button
            type="button"
            className="fg-button"
            onClick={() => open("home")}
          >
            Open Documents
          </button>
        </Notice>
      ) : view === "transactions" ? (
        rows ? (
          <>
            <TransactionHistoryPage
              key={sample}
              transactions={adaptTransactionList(rows, document)}
              total={rows.length}
              documentMetadata={document}
              onSelectTransaction={(row) => setSelection({ sample, row })}
            />
            <TransactionDetailDrawer
              isOpen={!privacy && selection?.sample === sample}
              transaction={
                !privacy && selection?.sample === sample
                  ? adaptTransactionList([selection.row], document)[0]
                  : null
              }
              onClose={() => setSelection(null)}
            />
          </>
        ) : (
          <Notice title="No transaction ledger for this balance sheet">
            <button
              type="button"
              className="fg-button"
              onClick={() => open("dashboard")}
            >
              Open financial position
            </button>
          </Notice>
        )
      ) : view === "assistant" ? (
        <AssistantPage
          key={sample}
          conversation={conversation}
          version="2.0"
          demo
          demoSample={sample}
          summaryQuestion={prompt?.sample === sample ? prompt.question : null}
          onSummaryQuestionUsed={() => setPrompt(null)}
          workspaceId={workspaceId}
          document={document}
          documentType={document.document_type}
          token={null}
          onChooseDocument={() => open("home")}
          {...evidence}
        />
      ) : view === "summary" ? (
        <SummaryV2Page key={sample} {...summaryProps} />
      ) : (
        <SampleDashboard
          key={sample}
          sample={sample}
          document={document}
          privacy={privacy}
          summaryProps={summaryProps}
          context={{
            workspaceId,
            documentId: document.id,
            bank: rows !== null,
            demo: true,
            ...evidence,
          }}
        />
      )}
    </AppLayout>
  );
}
