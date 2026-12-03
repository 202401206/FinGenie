import { lazy, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AppLayout } from "../../components/layout/AppLayout.jsx";
import { Notice } from "../../components/ui/Notice.jsx";
import { usePreferences } from "../../hooks/usePreferences.js";
import { landingPage, PAGES } from "../../context/interfacePreferences.js";
import { adaptTransactionList } from "../../utils/transactionAdapter.js";
import { useAssistantConversation } from "../assistant/useAssistantConversation.js";
import {
  demoDocuments,
  demoLedger,
  demoReportingPeriod,
} from "./demoDocuments.js";
import { useDemoSummaryV2 } from "./useDemoSummaryV2.js";
import { RouteContent } from "../../app/RouteContent.jsx";
import "../ai-v2/financial.css";
import "./DemoPage.css";

const SettingsPage = lazy(() => import("../settings/SettingsPage.jsx"));
const DemoUploadPage = lazy(() => import("./DemoUploadPage.jsx"));
const SampleDashboard = lazy(() => import("./SampleDashboard.jsx"));
const SummaryV2Page = lazy(() => import("../summary/SummaryV2Page.jsx"));
const AssistantPage = lazy(() =>
  import("../assistant/AssistantPage.jsx").then(({ AssistantPage }) => ({
    default: AssistantPage,
  })),
);
const TransactionHistoryPage = lazy(() =>
  import("../transactions/TransactionHistoryPage.jsx").then(
    ({ TransactionHistoryPage }) => ({ default: TransactionHistoryPage }),
  ),
);
const TransactionDetailDrawer = lazy(
  () => import("../transactions/TransactionDetailDrawer.jsx"),
);

const samples = Object.entries(demoDocuments);
const workspaceItems = samples.map(([, { workspaceId, name, document }]) => ({
  id: workspaceId,
  name,
  document_type: document.document_type,
}));
const availablePages = ["detail", ...PAGES.map(({ id }) => id)];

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
                {demoReportingPeriod(document)}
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
          <dd>{demoReportingPeriod(document)}</dd>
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

export default function DemoPage() {
  const prefs = usePreferences();
  const privacy = Boolean(prefs?.interface?.privacy);
  const navigate = useNavigate();
  const location = useLocation();
  const pendingNavigation = useRef(null);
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
  const activePage = view === "detail" ? "home" : view;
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

  function open(page, key) {
    // A lazy page can leave the previous view visible while its route loads.
    // A second click from that view should carry the most recently selected sample.
    if (key === undefined) {
      const pending = pendingNavigation.current;
      key = pending?.from === location.key ? pending.sample : sample;
    }
    setSelection(null);
    const next = new URLSearchParams();
    if (key) next.set("sample", key);
    if (page !== "home") next.set("view", page);
    pendingNavigation.current = { from: location.key, sample: key };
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
      <RouteContent>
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
        ) : view === "upload" ? (
          <DemoUploadPage
            privacy={privacy}
            onOpenDocument={(key) => open("detail", key)}
            onOpenLibrary={() => open("home")}
            onComplete={(key) => open("dashboard", key)}
          />
        ) : view === "settings" ? (
          <SettingsPage />
        ) : !document && view !== "assistant" ? (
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
            documentType={document?.document_type}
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
      </RouteContent>
    </AppLayout>
  );
}
