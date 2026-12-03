import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { PreferencesProvider } from "./context/PreferencesProvider.jsx";
import { ToastProvider } from "./components/layout/ToastProvider.jsx";
import { usePreferences } from "./hooks/usePreferences.js";
import { landingPage } from "./context/interfacePreferences.js";
import { useWorkspaceList } from "./features/upload/useWorkspaceList.js";
import { useAuth } from "./hooks/useAuth.js";
import { LoginPage } from "./features/auth/LoginPage.jsx";
import { SignUpPage } from "./features/auth/SignUpPage.jsx";
import { TransactionHistoryPage } from "./features/transactions/TransactionHistoryPage.jsx";
import { TransactionDetailDrawer } from "./features/transactions/TransactionDetailDrawer.jsx";
import UploadPage from "./features/upload/UploadPage.jsx";
import SettingsPage from "./features/settings/SettingsPage.jsx";
import AISummaryPage, {
  FinancialSummary,
} from "./features/summary/AISummaryPage.jsx";
import {
  useDemoSummary,
  useFinancialSummary,
} from "./features/summary/useFinancialSummary.js";
import AppLayout from "./components/layout/AppLayout.jsx";
import { DashboardPage } from "./features/dashboard/DashboardPage.jsx";
import { AssistantPage } from "./features/assistant/AssistantPage.jsx";
import { DEMO_DOCUMENTS } from "./features/assistant/demoChat.js";
import { useAssistantConversation } from "./features/assistant/useAssistantConversation.js";
import demoDashboardAnalysis from "./mocks/dashboard/bankAnalysisValid.json" with { type: "json" };
import {
  getWorkspaceDetail,
  getWorkspaceTransactions,
} from "./services/api.js";
import { adaptTransactionList } from "./utils/transactionAdapter.js";
import { DEMO_TRANSACTIONS } from "./features/summary/summaryMock.js";

/**
 * Ledger state: holds everything associated with one workspace+page load.
 * Published atomically so the UI never mixes results from different contexts.
 */
const EMPTY_LEDGER = {
  accountId: null,
  workspaceId: null,
  workspace: null,
  documentMetadata: null,
  transactions: [],
  total: 0,
  offset: 0,
  loading: false,
  error: null,
  documentError: null,
};

const EMPTY_DOCUMENT = {
  userId: null,
  workspaceId: null,
  metadata: null,
  loading: false,
  error: null,
};

export function App() {
  const { session, user } = useAuth();
  const [demoRequested, setDemoRequested] = useState(false);
  const isDemoMode = demoRequested && !session && !user;

  return (
    <ToastProvider scope={user?.id ?? (isDemoMode ? "demo" : "signed-out")}>
      <PreferencesProvider demo={isDemoMode}>
        <AppContent isDemoMode={isDemoMode} setDemoRequested={setDemoRequested} />
      </PreferencesProvider>
    </ToastProvider>
  );
}

function AppContent({ isDemoMode, setDemoRequested }) {
  const { session, user, loading, signOut } = useAuth();
  const { interface: interfaceSettings, scope } = usePreferences();
  const landingScope = useRef(null);
  const pendingLanding = useRef(null);
  const chartAppearances = useRef(new Set());
  const [workspacePickerScope, setWorkspacePickerScope] = useState(null);
  const [authView, setAuthView] = useState("login");
  const [activePage, setActivePage] = useState("home");
  const [demoDocumentType, setDemoDocumentType] = useState("bank_statement");

  // The drawer binds to the workspace it was opened from.
  // Clearing ledger also closes the drawer.
  const [selectedTx, setSelectedTx] = useState(null);
  const [ledgerCtxId, setLedgerCtxId] = useState(null); // workspace context the drawer belongs to

  // Single atomic ledger state — never partially updated across workspaces
  const [storedLedger, setLedger] = useState(EMPTY_LEDGER);
  const [selectedDocument, setSelectedDocument] = useState(EMPTY_DOCUMENT);
  const [deletionByUser, setDeletionByUser] = useState({});

  // Request-generation counter: incremented on every new workspace selection,
  // account change, or unmount. Any response carrying an older generation is dropped.
  const requestGenRef = useRef(0);
  const transactionsLimit = 50;

  // ── Account boundary ────────────────────────────────────────────────────────
  // When the authenticated user ID changes (login, logout, account switch),
  // invalidate all in-flight requests and clear all workspace/ledger state.
  const currentUserId = user?.id ?? null;
  const ledger = storedLedger.accountId === currentUserId ? storedLedger : EMPTY_LEDGER;
  const accessToken = session?.user?.id === currentUserId ? session?.access_token : null;
  const tokenRef = useRef(accessToken);
  useLayoutEffect(() => { tokenRef.current = accessToken; }, [accessToken]);
  const assistantDemo = isDemoMode && !session;
  const assistantLedger =
    currentUserId &&
    session?.user?.id === currentUserId &&
    ledger.accountId === currentUserId
      ? ledger
      : EMPTY_LEDGER;
  const assistantDocument = assistantDemo
    ? DEMO_DOCUMENTS[demoDocumentType]
    : assistantLedger.documentMetadata;
  const assistantWorkspaceId = assistantDemo
    ? assistantDocument.id
    : assistantLedger.workspaceId;
  const assistantConversation = useAssistantConversation(
    assistantDemo ? "demo" : currentUserId,
    assistantWorkspaceId,
    assistantDocument?.status === "parsed" ? assistantDocument.id : null,
  );

  const clearWorkspace = useCallback(() => {
    requestGenRef.current += 1;
    chartAppearances.current.clear();
    setLedger(EMPTY_LEDGER);
    setSelectedDocument(EMPTY_DOCUMENT);
    setSelectedTx(null);
    setLedgerCtxId(null);
    setDemoDocumentType("bank_statement");
  }, []);

  useLayoutEffect(() => {
    clearWorkspace();
    setDemoRequested(false);
  }, [currentUserId, clearWorkspace, setDemoRequested]);

  useLayoutEffect(() => {
    if (loading || landingScope.current === scope) return;
    landingScope.current = scope;
    const requested = interfaceSettings.landingPage;
    const page = landingPage(requested, isDemoMode, "bank_statement");
    pendingLanding.current = requested !== page ? requested : null;
    setActivePage(page);
  }, [loading, scope, isDemoMode, interfaceSettings.landingPage]);

  const handleDeletionState = useCallback((userId, state) => {
    setDeletionByUser(previous => ({ ...previous, [userId]: state }));
  }, []);

  useLayoutEffect(() => {
    if (!currentUserId) return;
    const storageKey = `fingenie:delete-financial-data:${currentUserId}`;
    try {
      if (window.localStorage.getItem(storageKey)) {
        handleDeletionState(currentUserId, "pending");
      }
    } catch {
      // Settings reports storage failures when a deletion is attempted.
    }
    function handleStorage(event) {
      if (event.key !== storageKey) return;
      if (!event.newValue) clearWorkspace();
      handleDeletionState(currentUserId, event.newValue ? "pending" : null);
    }
    function handleDeleted(event) {
      if (event.detail?.userId !== currentUserId) return;
      clearWorkspace();
      handleDeletionState(currentUserId, null);
    }
    window.addEventListener("storage", handleStorage);
    window.addEventListener("fingenie:financial-data-deleted", handleDeleted);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("fingenie:financial-data-deleted", handleDeleted);
    };
  }, [currentUserId, clearWorkspace, handleDeletionState]);

  const deletionState = currentUserId ? deletionByUser[currentUserId] : null;
  const workspaceList = useWorkspaceList({
    accountId: accessToken && !deletionState ? currentUserId : null,
    token: accessToken,
    enabled: activePage === "home" || activePage === "upload" || workspacePickerScope === scope,
  });
  const docContext =
    selectedDocument.userId === currentUserId ? selectedDocument : EMPTY_DOCUMENT;
  const summary = useFinancialSummary({
    userId: currentUserId,
    workspaceId: docContext.workspaceId,
    documentId: docContext.metadata?.id,
    ready: Boolean(accessToken) && !isDemoMode && !deletionState && docContext.metadata?.status === "parsed",
    token: accessToken,
    visible: activePage === "summary" || activePage === "dashboard",
  });
  const demoSummary = useDemoSummary(isDemoMode);

  useEffect(() => {
    function handleFinancialDataDeleted(event) {
      if (!currentUserId || event.detail?.userId !== currentUserId) return;
      assistantConversation.clear();
      requestGenRef.current += 1;
      setLedger(EMPTY_LEDGER);
      setSelectedTx(null);
      setLedgerCtxId(null);
    }

    window.addEventListener(
      "fingenie:financial-data-deleted",
      handleFinancialDataDeleted,
    );
    return () => {
      window.removeEventListener(
        "fingenie:financial-data-deleted",
        handleFinancialDataDeleted,
      );
    };
  }, [assistantConversation, currentUserId]);

  // ── Core ledger loader ───────────────────────────────────────────────────────
  const loadWorkspaceLedger = useCallback(
    async (workspaceId, offset = 0, selecting = false) => {
      if (!workspaceId || !currentUserId || !tokenRef.current) return;
      const token = tokenRef.current;

      // Stamp this request so stale responses can be discarded
      const gen = ++requestGenRef.current;
      const scope = { accountId: currentUserId, workspaceId };
      const context = { ...EMPTY_DOCUMENT, userId: currentUserId, workspaceId };
      const failedDetails = (error) => setSelectedDocument({ ...context, error });
      let detailsLoaded = false;
      setSelectedDocument((previous) =>
        !selecting &&
        previous.userId === currentUserId &&
        previous.workspaceId === workspaceId &&
        previous.metadata?.status === "parsed"
          ? previous
          : { ...context, loading: true },
      );

      // Clear stale data immediately so the UI never shows old rows under a new workspace
      setLedger((previous) => ({
        ...EMPTY_LEDGER,
        ...scope,
        offset,
        ...(previous.workspaceId === workspaceId &&
        previous.accountId === currentUserId
          ? {
              workspace: previous.workspace,
              documentMetadata: previous.documentMetadata,
            }
          : {}),
        loading: true,
      }));
      setSelectedTx(null); // close any open drawer from the previous context

      let workspace = null;
      let documentMetadata = null;
      try {
        // ── Step 1: workspace detail + document metadata ──────────────────────
        const details = await getWorkspaceDetail(workspaceId, token);

        // Drop if a newer request has started (account change or different workspace)
        if (requestGenRef.current !== gen) return;

        // Validate that the response has the expected shape
        if (!details || typeof details !== "object") {
          failedDetails("Received an unexpected response from the server.");
          setLedger({
            ...EMPTY_LEDGER,
            ...scope,
            error: "Received an unexpected response from the server.",
            documentError: { code: "invalid_workspace_response" },
          });
          return;
        }

        workspace = details.workspace ?? null;

        // Validate documents array — a missing or non-array field is a shape error, not "empty"
        if (!Array.isArray(details.documents)) {
          failedDetails("Server response is missing document information.");
          setLedger({
            ...EMPTY_LEDGER,
            ...scope,
            workspace,
            error: "Server response is missing document information.",
            documentError: { code: "invalid_workspace_response" },
          });
          return;
        }

        // Determine document readiness
        // Per Sprint 1 spec, only 'parsed' status means processing is complete.
        const parsedDoc =
          details.documents.find((d) => d.status === "parsed") ?? null;
        const firstDoc = details.documents[0] ?? null;

        let preError = null;

        if (details.documents.length === 0) {
          // No document associated — may be an interrupted upload
          preError =
            "No document is available for this workspace. The upload may have been interrupted.";
        } else if (!parsedDoc) {
          // Document exists but is not yet parsed — represent the actual status
          const actualStatus = firstDoc?.status ?? "unknown";
          if (actualStatus === "failed") {
            preError =
              "Document processing failed. Please upload a new statement or contact support.";
          } else {
            preError = `Document is not yet ready (status: ${actualStatus}). Sprint 1 has no background polling — please re-open this workspace later.`;
          }
          // Surface the real doc metadata even though it's not parsed, so the UI can show the filename
          documentMetadata = {
            id: firstDoc?.id ?? null,
            original_filename: firstDoc?.original_filename ?? null,
            currency: firstDoc?.currency ?? null,
            status: actualStatus,
            period_start: firstDoc?.period_start ?? null,
            period_end: firstDoc?.period_end ?? null,
          };
        } else {
          documentMetadata = {
            id: parsedDoc.id,
            original_filename: parsedDoc.original_filename,
            currency: parsedDoc.currency ?? null,
            status: parsedDoc.status,
            period_start: parsedDoc.period_start ?? null,
            period_end: parsedDoc.period_end ?? null,
          };
        }

        if (documentMetadata) documentMetadata.document_type = workspace?.document_type;
        detailsLoaded = true;
        setSelectedDocument({ ...context, metadata: documentMetadata, error: preError });

        const isBalanceSheet = workspace?.document_type === "balance_sheet";
        if (isBalanceSheet && selecting) {
          setActivePage((page) => (page === "transactions" ? "dashboard" : page));
        }

        // Only bank statements have transaction pages.
        if (preError || isBalanceSheet) {
          setLedger({
            ...EMPTY_LEDGER,
            ...scope,
            workspace,
            documentMetadata,
            error: preError,
          });
          return;
        }

        // ── Step 2: paginated transactions ────────────────────────────────────
        const txPage = await getWorkspaceTransactions(
          workspaceId,
          transactionsLimit,
          offset,
          token,
        );

        if (requestGenRef.current !== gen) return;

        // Validate transaction page shape — missing/non-array items is a shape error
        if (
          !txPage ||
          typeof txPage !== "object" ||
          !Array.isArray(txPage.items)
        ) {
          setLedger({
            ...EMPTY_LEDGER,
            ...scope,
            workspace,
            documentMetadata,
            error: "Server returned an unexpected transaction response shape.",
          });
          return;
        }

        const rawItems = txPage.items;
        const totalCount =
          typeof txPage.total === "number" ? txPage.total : rawItems.length;
        const adapted = adaptTransactionList(rawItems, documentMetadata);

        // Publish workspace + document + transactions atomically
        setLedger({
          ...scope,
          workspace,
          documentMetadata,
          transactions: adapted,
          total: totalCount,
          offset,
          loading: false,
          error: null,
          documentError: null,
        });
        setLedgerCtxId(workspaceId);
      } catch (err) {
        if (requestGenRef.current !== gen) return;

        let errorMsg;
        if (err.status === 404) {
          errorMsg =
            "Workspace not found. It may belong to another account or have been removed.";
        } else {
          errorMsg = err.message || "Failed to load workspace data.";
        }

        // On error: clear rows — never show stale rows from a different workspace.
        // Preserve workspaceId and offset so a Retry can re-request the same page.
        if (!detailsLoaded) failedDetails(errorMsg);
        // A transaction failure can still leave a valid document for the assistant.
        const accessLost = [401, 403, 404].includes(err.status);
        setLedger({
          ...EMPTY_LEDGER,
          ...scope,
          workspace: accessLost ? null : workspace,
          documentMetadata: accessLost ? null : documentMetadata,
          offset,
          error: errorMsg,
          documentError:
            accessLost || !documentMetadata
              ? { status: err.status, code: err.code }
              : null,
        });
      }
    },
    [currentUserId, transactionsLimit],
  );

  // ── Workspace selection ─────────────────────────────────────────────────────
  const handleSelectWorkspace = useCallback(
    (workspaceId, workspace, keepPage = false) => {
      if (!workspaceId || !accessToken || deletionState) return;
      const documentType = workspace?.document_type;
      const fallback = documentType === "balance_sheet" ? "dashboard" : "transactions";
      const requested = pendingLanding.current ?? (keepPage ? activePage : fallback);
      pendingLanding.current = null;
      const destination = requested === "home" || requested === "upload"
        ? fallback
        : landingPage(requested, true, documentType);
      setActivePage(destination);
      if (workspaceId !== ledger.workspaceId || ledger.error) {
        loadWorkspaceLedger(workspaceId, 0, true);
      }
    },
    [accessToken, activePage, deletionState, ledger.workspaceId, ledger.error, loadWorkspaceLedger],
  );

  // ── Page navigation — clears the drawer when leaving Transactions ───────────
  const handleNavigate = useCallback((page) => {
    if (page !== "transactions") {
      // Leaving the transactions page: close any open drawer
      setSelectedTx(null);
    }
    setActivePage(page);
  }, []);

  // ── Page change ─────────────────────────────────────────────────────────────
  const handlePageChange = useCallback(
    (newOffset) => {
      if (isDemoMode) {
        setLedger((prev) => ({ ...prev, offset: newOffset }));
        return;
      }
      if (ledger.workspaceId) {
        loadWorkspaceLedger(ledger.workspaceId, newOffset);
      }
    },
    [isDemoMode, ledger.workspaceId, loadWorkspaceLedger],
  );

  // ── Retry — re-runs the same workspace + offset that failed ─────────────────
  // Uses ledger.workspaceId and ledger.offset which are preserved even on failure,
  // so retrying a failed page 2 request actually retries page 2, not page 1.
  const handleRetry = useCallback(() => {
    if (ledger.workspaceId) {
      loadWorkspaceLedger(ledger.workspaceId, ledger.offset);
    }
  }, [ledger.workspaceId, ledger.offset, loadWorkspaceLedger]);

  // ── Logout ──────────────────────────────────────────────────────────────────
  const handleLogout = async () => {
    assistantConversation.clear();
    clearWorkspace();
    setDemoRequested(false);
    await signOut();
  };

  // ── Auth loading screen ─────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="fg-auth-loading" role="status">
        <div>
          <span className="fg-skeleton" aria-hidden="true" />
          <p>Loading FinGenie…</p>
        </div>
      </div>
    );
  }

  // ── Auth flow ───────────────────────────────────────────────────────────────
  if (!session && !isDemoMode) {
    if (authView === "signup") {
      return (
        <SignUpPage
          onSignUpSuccess={() => setAuthView("login")}
          onNavigateLogin={() => setAuthView("login")}
        />
      );
    }
    return (
      <LoginPage
        onLoginSuccess={() => setAuthView("login")}
          onEnableDemoMode={() => setDemoRequested(true)}
        onNavigateSignUp={() => setAuthView("signup")}
      />
    );
  }

  // ── Demo data (isolated from real workspace data) ───────────────────────────
  const demoDocMeta = {
    original_filename: "Sample_HDFC_Statement_Oct2026.csv",
    currency: "INR",
    status: "parsed",
    document_type: "bank_statement",
  };
  const demoList = adaptTransactionList(DEMO_TRANSACTIONS, demoDocMeta);
  const summaryProps = isDemoMode
    ? {
        isDemoMode: true,
        documentMetadata: demoDocMeta,
        onNavigate: handleNavigate,
        summary: demoSummary,
      }
    : {
        workspaceId: docContext.workspaceId,
        documentMetadata: docContext.metadata,
        workspaceLoading: docContext.loading,
        workspaceError: docContext.error,
        deletionPending: Boolean(deletionState),
        onNavigate: handleNavigate,
        onRetryWorkspace: handleRetry,
        summary,
      };

  // ── Page renderer ───────────────────────────────────────────────────────────
  function renderPageContent() {
    switch (activePage) {
      case "home":
      case "upload":
        return <UploadPage onSelectWorkspace={handleSelectWorkspace} workspaceList={workspaceList} deletionPending={Boolean(deletionState)} />;

      case "transactions":
        if (deletionState) {
          return (
            <section className="fg-empty-panel" role="status">
              <h1>Deletion in progress</h1>
              <p>Financial records are hidden while your deletion request is pending.</p>
              <button
                type="button"
                className="fg-button"
                onClick={() => handleNavigate("settings")}
              >
                Open Settings
              </button>
            </section>
          );
        }
        if (isDemoMode) {
          return (
            <TransactionHistoryPage
              transactions={demoList}
              total={demoList.length}
              offset={0}
              limit={50}
              documentMetadata={demoDocMeta}
              analysisKpis={{
                total_inflow: 125000,
                total_outflow: 28649,
                closing_balance: 142350.5,
              }}
              onSelectTransaction={(tx) => {
                setSelectedTx(tx);
                setLedgerCtxId("demo");
              }}
              onNavigateUpload={() => handleNavigate("home")}
            />
          );
        }

        if (docContext.metadata?.document_type === "balance_sheet") {
          return (
            <section className="fg-empty-panel">
              <h1>Balance sheet selected</h1>
              <p>Transaction history is available for bank statements. View the balance sheet in the dashboard.</p>
              <button type="button" className="fg-button" onClick={() => handleNavigate("dashboard")}>Open dashboard</button>
            </section>
          );
        }

        if (!ledger.workspaceId) {
          return (
            <section className="fg-empty-panel">
              <h1>No workspace selected</h1>
              <p>Upload a bank statement or open a workspace from Recent Documents.</p>
              <button
                type="button"
                className="fg-button fg-button--primary"
                onClick={() => handleNavigate("home")}
              >
                Go to documents <span aria-hidden="true">↗</span>
              </button>
            </section>
          );
        }

        return (
          <TransactionHistoryPage
            transactions={ledger.transactions}
            total={ledger.total}
            offset={ledger.offset}
            limit={transactionsLimit}
            loading={ledger.loading}
            error={ledger.error}
            documentMetadata={ledger.documentMetadata}
            analysisKpis={null}
            onPageChange={handlePageChange}
            onRetry={handleRetry}
            onSelectTransaction={(tx) => {
              setSelectedTx(tx);
              setLedgerCtxId(ledger.workspaceId);
            }}
            onNavigateUpload={() => handleNavigate("home")}
          />
        );

      case "settings":
        return (
          <SettingsPage
            onDeletionState={handleDeletionState}
            resumeDeletionWithoutKey={deletionState === "resume"}
          />
        );

      case "dashboard":
        return (
          <DashboardPage
            isDemoMode={isDemoMode}
            workspaceId={isDemoMode ? null : docContext.workspaceId}
            analysis={isDemoMode ? demoDashboardAnalysis : null}
            analysisRequest={isDemoMode ? null : { ...summary.analysis, retry: summary.retryAnalysis }}
            chartMotion={{ seen: chartAppearances.current, key: isDemoMode ? "demo" : docContext.workspaceId }}
            documentMetadata={
              isDemoMode ? demoDocMeta : docContext.metadata
            }
            transactions={isDemoMode ? demoList : ledger.transactions}
            total={isDemoMode ? demoList.length : ledger.total}
            offset={isDemoMode ? 0 : ledger.offset}
            limit={transactionsLimit}
            userId={user?.id ?? null}
            loading={!isDemoMode && docContext.loading}
            error={isDemoMode ? null : docContext.error}
            transactionError={isDemoMode ? null : ledger.error}
            transactionLoading={!isDemoMode && ledger.loading}
            deletionPending={Boolean(deletionState)}
            SummaryComponent={FinancialSummary}
            summaryProps={summaryProps}
            onPageChange={handlePageChange}
            onRetry={handleRetry}
            onNavigate={handleNavigate}
          />
        );

      case "summary":
        return (
          <AISummaryPage
            key={isDemoMode ? "demo" : `${currentUserId ?? "anonymous"}:${docContext.workspaceId ?? "none"}:${docContext.metadata?.id ?? "none"}`}
            {...summaryProps}
          />
        );

      case "assistant":
        return (
          <AssistantPage
            key={JSON.stringify([
              currentUserId,
              assistantWorkspaceId,
              assistantDocument?.id,
              assistantDemo,
            ])}
            conversation={assistantConversation}
            workspaceId={assistantWorkspaceId}
            document={assistantDocument}
            documentType={
              assistantDemo
                ? demoDocumentType
                : assistantLedger.workspace?.document_type
            }
            loading={assistantLedger.loading}
            documentError={assistantLedger.documentError}
            token={session?.access_token}
            demo={assistantDemo}
            onDemoDocumentChange={setDemoDocumentType}
            onRetryDocument={handleRetry}
            onChooseDocument={() => handleNavigate("home")}
          />
        );

      default:
        return <UploadPage onSelectWorkspace={handleSelectWorkspace} workspaceList={workspaceList} deletionPending={Boolean(deletionState)} />;
    }
  }

  // The drawer is only shown when:
  // 1. A transaction is selected
  // 2. The active page is 'transactions' (navigating away closes it)
  // 3. The drawer's context matches the current workspace (workspace switch closes it)
  // Demo mode uses its own context ('demo') distinct from any real workspace ID.
  const drawerOpen =
    Boolean(selectedTx) &&
    !deletionState &&
    activePage === "transactions" &&
    (isDemoMode
      ? ledgerCtxId === "demo"
      : ledgerCtxId === ledger.workspaceId && Boolean(ledger.workspaceId));

  return (
    <>
      <AppLayout
        activePage={activePage}
        onNavigate={handleNavigate}
        user={user || (isDemoMode ? { email: "Demo Mode (Preview)" } : null)}
        onLogout={handleLogout}
        workspaceList={workspaceList}
        selectedWorkspaceId={docContext.workspaceId}
        workspaceLabel={ledger.workspace?.name || docContext.metadata?.original_filename}
        onPrepareWorkspaces={() => setWorkspacePickerScope(scope)}
        onSelectWorkspace={accessToken && !deletionState ? (id, workspace) => handleSelectWorkspace(id, workspace, true) : undefined}
      >
        {renderPageContent()}
      </AppLayout>

      <TransactionDetailDrawer
        transaction={selectedTx}
        isOpen={drawerOpen}
        onClose={() => setSelectedTx(null)}
      />
    </>
  );
}

export default App;
