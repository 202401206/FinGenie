import React, { useState, useEffect, useRef, useCallback } from "react";
import { useAuth } from "./hooks/useAuth.js";
import { LoginPage } from "./features/auth/LoginPage.jsx";
import { SignUpPage } from "./features/auth/SignUpPage.jsx";
import {
  ForgotPasswordPage,
  ResetPasswordPage,
  AuthCallbackPage,
} from "./features/auth/index.js";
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
import { sanitizeReturnPath } from "./features/auth/utils/urlSecurity.js";
import { DEMO_TRANSACTIONS } from "./features/summary/summaryMock.js";

function PlaceholderPage({ title, description }) {
  return (
    <section
      className="fg-placeholder-page"
      style={{ padding: "64px 24px", textAlign: "center" }}
    >
      <span
        style={{
          display: "inline-block",
          fontSize: "11px",
          fontWeight: 700,
          color: "#1D8A60",
          background: "#E7F3EB",
          padding: "4px 10px",
          borderRadius: "20px",
          marginBottom: "12px",
          letterSpacing: "0.8px",
        }}
      >
        SPRINT 2 ROADMAP
      </span>
      <h2
        style={{
          fontSize: "22px",
          fontWeight: 700,
          margin: "8px 0",
          color: "#18352F",
        }}
      >
        {title}
      </h2>
      <p
        style={{
          color: "#66776D",
          fontSize: "14px",
          maxWidth: "480px",
          margin: "0 auto 16px auto",
          lineHeight: 1.5,
        }}
      >
        {description}
      </p>
      <div style={{ fontSize: "12px", color: "#88998E" }}>
        This module is scheduled for Sprint 2 per team specification.
      </div>
    </section>
  );
}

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

function resolveRouteTarget(pathname) {
  const cleanPath = (pathname || "/").split("?")[0].split("#")[0];
  if (cleanPath.startsWith("/workspaces/")) {
    const parts = cleanPath.split("/");
    const rawWsId = parts[2];
    const wsId = rawWsId ? decodeURIComponent(rawWsId) : null;
    const subRoute = parts[3] || "";
    let page = "transactions";
    if (subRoute === "dashboard") {
      page = "dashboard";
    } else if (subRoute === "transactions") {
      page = "transactions";
    } else if (subRoute === "summary") {
      page = "summary";
    } else if (subRoute === "chat" || subRoute === "assistant") {
      page = "assistant";
    }
    return { page, workspaceId: wsId };
  }
  if (cleanPath.startsWith("/dashboard")) {
    return { page: "dashboard", workspaceId: null };
  }
  if (cleanPath.startsWith("/summary")) {
    return { page: "summary", workspaceId: null };
  }
  if (cleanPath.startsWith("/assistant")) {
    return { page: "assistant", workspaceId: null };
  }
  if (cleanPath.startsWith("/transactions")) {
    return { page: "transactions", workspaceId: null };
  }
  if (cleanPath.startsWith("/upload")) {
    return { page: "upload", workspaceId: null };
  }
  if (cleanPath.startsWith("/settings")) {
    return { page: "settings", workspaceId: null };
  }
  return { page: "home", workspaceId: null };
}

export function App() {
  const {
    session,
    user,
    status,
    error: authError,
    retrySessionVerification,
    signOut,
  } = useAuth();
  const initialPathname =
    typeof window !== "undefined" ? window.location.pathname : "/";
  const initialRoute = resolveRouteTarget(initialPathname);

  const [authView, setAuthView] = useState("login"); // 'login' | 'signup'
  const [activePage, setActivePage] = useState(initialRoute.page);
  const [demoRequested, setDemoRequested] = useState(false);
  const isDemoMode = demoRequested && status !== "authenticated";
  const [demoDocumentType, setDemoDocumentType] = useState("bank_statement");
  const [logoutNotice, setLogoutNotice] = useState(null);
  const [currentPath, setCurrentPath] = useState(initialPathname);

  // The drawer binds to the workspace it was opened from.
  // Clearing ledger also closes the drawer.
  const [selectedTx, setSelectedTx] = useState(null);
  const [ledgerCtxId, setLedgerCtxId] = useState(null); // workspace context the drawer belongs to

  // Single atomic ledger state — never partially updated across workspaces
  const [ledger, setLedger] = useState(EMPTY_LEDGER);
  const [selectedDocument, setSelectedDocument] = useState(EMPTY_DOCUMENT);
  const [deletionByUser, setDeletionByUser] = useState({});

  // Request-generation counter: incremented on every new workspace selection,
  // account change, or unmount. Any response carrying an older generation is dropped.
  const requestGenRef = useRef(0);
  const transactionsLimit = 50;
  const lastUserIdRef = useRef(null);
  const pendingWorkspaceIdRef = useRef(initialRoute.workspaceId);

  // ── Account boundary ────────────────────────────────────────────────────────
  // When the authenticated user ID changes (login, logout, account switch),
  // invalidate all in-flight requests and clear all workspace/ledger state.
  const currentUserId = user?.id ?? null;
  const assistantDemo = isDemoMode && status !== "authenticated";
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
    setLedger(EMPTY_LEDGER);
    setSelectedDocument(EMPTY_DOCUMENT);
    setSelectedTx(null);
    setLedgerCtxId(null);
    setDemoDocumentType("bank_statement");
  }, []);

  const handleDeletionState = useCallback((userId, state) => {
    setDeletionByUser((previous) => ({ ...previous, [userId]: state }));
  }, []);

  useEffect(() => {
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
      window.removeEventListener(
        "fingenie:financial-data-deleted",
        handleDeleted,
      );
    };
  }, [currentUserId, clearWorkspace, handleDeletionState]);

  const deletionState = currentUserId ? deletionByUser[currentUserId] : null;
  const docContext =
    selectedDocument.userId === currentUserId
      ? selectedDocument
      : EMPTY_DOCUMENT;
  const summary = useFinancialSummary({
    userId: currentUserId,
    workspaceId: docContext.workspaceId,
    documentId: docContext.metadata?.id,
    ready:
      !isDemoMode && !deletionState && docContext.metadata?.status === "parsed",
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
      if (!workspaceId) return;

      // Stamp this request so stale responses can be discarded
      const gen = ++requestGenRef.current;
      const scope = { accountId: currentUserId, workspaceId };
      const context = { ...EMPTY_DOCUMENT, userId: currentUserId, workspaceId };
      const failedDetails = (error) =>
        setSelectedDocument({ ...context, error });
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
        const details = await getWorkspaceDetail(workspaceId);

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

        if (documentMetadata)
          documentMetadata.document_type = workspace?.document_type;
        detailsLoaded = true;
        setSelectedDocument({
          ...context,
          metadata: documentMetadata,
          error: preError,
        });

        const isBalanceSheet = workspace?.document_type === "balance_sheet";
        if (isBalanceSheet && selecting) {
          setActivePage((page) =>
            page === "transactions" ? "dashboard" : page,
          );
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

  // ── Account boundary & deep-link workspace loading ──────────────────────────
  // When the authenticated user ID changes (login, logout, account switch),
  // invalidate all in-flight requests and clear all workspace/ledger state.
  // After verified authentication, load any pending deep-linked workspace.
  useEffect(() => {
    if (lastUserIdRef.current !== currentUserId) {
      clearWorkspace();
      setDemoRequested(false);
      lastUserIdRef.current = currentUserId;
    }

    if (status === "authenticated" && currentUserId) {
      setLogoutNotice(null);
      if (pendingWorkspaceIdRef.current) {
        const wsId = pendingWorkspaceIdRef.current;
        pendingWorkspaceIdRef.current = null;
        loadWorkspaceLedger(wsId, 0);
      }
    }
  }, [currentUserId, status, clearWorkspace, loadWorkspaceLedger]);

  const navigateToDestination = useCallback(
    (dest) => {
      const target = sanitizeReturnPath(dest);
      let nextPath = target.split("?")[0].split("#")[0] || "/";
      if (typeof window !== "undefined") {
        const parsed = new URL(target, window.location.origin);
        nextPath = parsed.pathname;
        window.history.pushState({}, "", target);
        setCurrentPath(nextPath);
      }
      setLogoutNotice(null);

      const resolved = resolveRouteTarget(nextPath);
      setActivePage(resolved.page);
      if (resolved.workspaceId) {
        if (
          status === "authenticated" &&
          currentUserId &&
          lastUserIdRef.current === currentUserId
        ) {
          pendingWorkspaceIdRef.current = null;
          loadWorkspaceLedger(resolved.workspaceId, 0);
        } else {
          pendingWorkspaceIdRef.current = resolved.workspaceId;
        }
      }
    },
    [status, currentUserId, loadWorkspaceLedger],
  );

  useEffect(() => {
    const handlePopState = () => {
      if (typeof window !== "undefined") {
        const nextPath = window.location.pathname;
        setCurrentPath(nextPath);
        const resolved = resolveRouteTarget(nextPath);
        setActivePage(resolved.page);
        if (
          resolved.workspaceId &&
          status === "authenticated" &&
          resolved.workspaceId !== ledger.workspaceId
        ) {
          loadWorkspaceLedger(resolved.workspaceId, 0);
        }
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [status, ledger.workspaceId, loadWorkspaceLedger]);

  // ── Workspace selection ─────────────────────────────────────────────────────
  const handleSelectWorkspace = useCallback(
    (workspaceId, workspace) => {
      setActivePage(
        workspace?.document_type === "balance_sheet"
          ? "dashboard"
          : "transactions",
      );
      loadWorkspaceLedger(workspaceId, 0, true);
    },
    [loadWorkspaceLedger],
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
    const result = await signOut();
    if (result && !result.remoteRevoked) {
      setLogoutNotice(
        result.error ||
          "You have been signed out on this device. Remote session revocation could not be confirmed.",
      );
    } else if (result && !result.localCleared) {
      setLogoutNotice(
        "Unable to clear your local session automatically. Please clear browser storage.",
      );
    } else {
      setLogoutNotice(null);
    }
  };

  // ── Auth route mounting ────────────────────────────────────────────────────
  if (currentPath === "/auth/callback") {
    return <AuthCallbackPage />;
  }

  if (currentPath === "/reset-password") {
    return <ResetPasswordPage />;
  }

  if (currentPath === "/forgot-password") {
    return <ForgotPasswordPage />;
  }

  if (currentPath === "/signup") {
    return (
      <SignUpPage
        onSignUpSuccess={() => {
          if (typeof window !== "undefined") {
            window.history.pushState({}, "", "/login");
            setCurrentPath("/login");
          }
        }}
        onNavigateLogin={() => {
          if (typeof window !== "undefined") {
            window.history.pushState({}, "", "/login");
            setCurrentPath("/login");
          }
        }}
      />
    );
  }

  if (currentPath === "/login") {
    return (
      <div>
        {logoutNotice && (
          <div
            data-testid="logout-notice"
            style={{
              background: "#FEF2F2",
              border: "1px solid #F87171",
              color: "#991B1B",
              padding: "12px 16px",
              borderRadius: "8px",
              margin: "16px auto",
              maxWidth: "440px",
              fontSize: "14px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>{logoutNotice}</span>
            <button
              type="button"
              onClick={() => setLogoutNotice(null)}
              style={{
                background: "transparent",
                border: "none",
                cursor: "pointer",
                fontWeight: "bold",
                color: "#991B1B",
              }}
            >
              ✕
            </button>
          </div>
        )}
        <LoginPage
          onLoginSuccess={(dest) => {
            navigateToDestination(dest);
          }}
          onEnableDemoMode={() => setDemoRequested(true)}
          onNavigateSignUp={() => {
            if (typeof window !== "undefined") {
              window.history.pushState({}, "", "/signup");
              setCurrentPath("/signup");
            }
          }}
          onNavigateForgotPassword={() => {
            if (typeof window !== "undefined") {
              window.history.pushState({}, "", "/forgot-password");
              setCurrentPath("/forgot-password");
            }
          }}
        />
      </div>
    );
  }

  // ── Auth loading screen (initializing) ─────────────────────────────────────
  if (status === "initializing") {
    return (
      <div
        style={{
          display: "flex",
          height: "100vh",
          alignItems: "center",
          justifyContent: "center",
          background: "#F4F7F5",
          color: "#18352F",
          fontFamily: "sans-serif",
        }}
      >
        <div>Loading FinGenie authentication...</div>
      </div>
    );
  }

  // ── Auth outage / unavailable screen ───────────────────────────────────────
  if (status === "unavailable" && !isDemoMode) {
    return (
      <div
        style={{
          display: "flex",
          height: "100vh",
          alignItems: "center",
          justifyContent: "center",
          background: "#F4F7F5",
          fontFamily: "sans-serif",
          padding: "24px",
        }}
      >
        <div
          style={{
            maxWidth: "440px",
            width: "100%",
            background: "white",
            padding: "36px",
            borderRadius: "12px",
            border: "1px solid #E5EBE7",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "36px", marginBottom: "12px" }}>⚠️</div>
          <h2
            style={{
              fontSize: "20px",
              fontWeight: 700,
              margin: "0 0 8px 0",
              color: "#B91C1C",
            }}
          >
            Authentication Service Unavailable
          </h2>
          <p
            style={{
              color: "#66776D",
              fontSize: "14px",
              lineHeight: 1.5,
              margin: "0 0 20px 0",
            }}
          >
            {authError ||
              "Unable to connect to the authentication service. Please check your connection or retry."}
          </p>
          <div
            style={{ display: "flex", flexDirection: "column", gap: "10px" }}
          >
            <button
              type="button"
              onClick={retrySessionVerification}
              style={{
                background: "#18352F",
                color: "white",
                border: "none",
                padding: "10px 18px",
                borderRadius: "8px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Retry Connection
            </button>
            <button
              type="button"
              onClick={() => setDemoRequested(true)}
              style={{
                background: "transparent",
                color: "#1D8A60",
                border: "1px solid #1D8A60",
                padding: "10px 18px",
                borderRadius: "8px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              ✨ Explore Demo Mode Instead
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Unauthenticated: show login/signup ────────────────────────────────────
  if (status === "unauthenticated" && !isDemoMode) {
    if (authView === "signup") {
      return (
        <SignUpPage
          onSignUpSuccess={() => setAuthView("login")}
          onNavigateLogin={() => setAuthView("login")}
        />
      );
    }
    return (
      <div>
        {logoutNotice && (
          <div
            data-testid="logout-notice"
            style={{
              background: "#FEF2F2",
              border: "1px solid #F87171",
              color: "#991B1B",
              padding: "12px 16px",
              borderRadius: "8px",
              margin: "16px auto",
              maxWidth: "440px",
              fontSize: "14px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>{logoutNotice}</span>
            <button
              type="button"
              onClick={() => setLogoutNotice(null)}
              style={{
                background: "transparent",
                border: "none",
                cursor: "pointer",
                fontWeight: "bold",
                color: "#991B1B",
              }}
            >
              ✕
            </button>
          </div>
        )}
        <LoginPage
          defaultReturnTo={
            typeof window !== "undefined" &&
            currentPath !== "/" &&
            currentPath !== "/login"
              ? `${currentPath}${window.location.search}${window.location.hash}`
              : "/documents"
          }
          onLoginSuccess={(dest) => {
            navigateToDestination(dest || currentPath);
          }}
          onEnableDemoMode={() => setDemoRequested(true)}
          onNavigateSignUp={() => setAuthView("signup")}
          onNavigateForgotPassword={() => {
            if (typeof window !== "undefined") {
              window.history.pushState({}, "", "/forgot-password");
              setCurrentPath("/forgot-password");
            }
          }}
        />
      </div>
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
        return <UploadPage onSelectWorkspace={handleSelectWorkspace} />;

      case "transactions":
        if (deletionState) {
          return (
            <p role="status">
              Transactions are hidden while financial data deletion is pending.
              Open Settings to check progress.
            </p>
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
            <section className="fg-placeholder-page">
              <h2>Balance sheet selected</h2>
              <p>
                Transaction history is available for bank statements. View the
                balance sheet in the dashboard.
              </p>
              <button type="button" onClick={() => handleNavigate("dashboard")}>
                Open dashboard
              </button>
            </section>
          );
        }

        if (!ledger.workspaceId) {
          return (
            <div style={{ padding: "64px 32px", textAlign: "center" }}>
              <div
                style={{
                  maxWidth: "480px",
                  margin: "0 auto",
                  background: "white",
                  padding: "36px",
                  borderRadius: "12px",
                  border: "1px solid #e5ebe7",
                }}
              >
                <div style={{ fontSize: "32px", marginBottom: "12px" }}>📊</div>
                <h2
                  style={{
                    fontSize: "20px",
                    fontWeight: 700,
                    margin: "0 0 8px 0",
                    color: "#18352f",
                  }}
                >
                  No workspace selected
                </h2>
                <p
                  style={{
                    color: "#66776d",
                    fontSize: "14px",
                    lineHeight: 1.5,
                    margin: "0 0 20px 0",
                  }}
                >
                  Upload a bank statement or select an existing workspace from
                  your Recent Documents.
                </p>
                <button
                  type="button"
                  onClick={() => setActivePage("home")}
                  style={{
                    background: "#1d8a60",
                    color: "white",
                    border: "none",
                    padding: "10px 18px",
                    borderRadius: "8px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Go to Upload / Recent Documents →
                </button>
              </div>
            </div>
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
            documentMetadata={isDemoMode ? demoDocMeta : docContext.metadata}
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
            key={
              isDemoMode
                ? "demo"
                : `${currentUserId ?? "anonymous"}:${docContext.workspaceId ?? "none"}:${docContext.metadata?.id ?? "none"}`
            }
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

      case "chat-history":
        return (
          <PlaceholderPage
            title="Audit & Chat History"
            description="Your past AI questions and calculation provenance traces will be stored here."
          />
        );

      default:
        return <UploadPage onSelectWorkspace={handleSelectWorkspace} />;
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
