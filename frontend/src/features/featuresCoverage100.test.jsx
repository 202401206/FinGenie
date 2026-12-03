import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

import {
  PreferencesContext,
  FinancialContext,
  WorkspaceContext,
} from "../state/contexts.js";
import { ToastProvider } from "../components/layout/ToastProvider.jsx";
import { INTERFACE_DEFAULTS } from "../context/interfacePreferences.js";
import { setSupabaseClientForTesting } from "../services/supabase.js";
import * as apiService from "../services/api.js";

import { TransactionHistoryPage } from "./transactions/TransactionHistoryPage.jsx";
import { TransactionDetailDrawer } from "./transactions/TransactionDetailDrawer.jsx";
import SettingsPage from "./settings/SettingsPage.jsx";
import AccountControls from "./settings/AccountControls.jsx";
import DemoPage from "./demo/DemoPage.jsx";
import DemoUploadPage from "./demo/DemoUploadPage.jsx";
import SampleDashboard from "./demo/SampleDashboard.jsx";
import { requestDemoChatV2 } from "./demo/demoChatV2.js";
import { buildDemoAnswer } from "./demo/demoConversation.js";
import { demoDocuments, loadDemoReport } from "./demo/demoDocuments.js";
import UploadPage from "./upload/UploadPage.jsx";
import { UploadDocumentScreen } from "./upload/UploadDocumentScreen.jsx";
import RecoveryPanel from "./upload/RecoveryPanel.jsx";
import {
  validateAttempt,
  listAttempts,
  readAttempt,
  recoverAttempt,
} from "./upload/recoveryService.js";

import { AuthContext } from "./auth/context/authContextDefinition.js";
import { AuthProvider } from "./auth/context/AuthContext.jsx";
import { useAuth } from "./auth/hooks/useAuth.js";
import { RequireAuth } from "./auth/components/RequireAuth.jsx";
import { GoogleSignInButton } from "./auth/components/GoogleSignInButton.jsx";
import { PasswordField } from "./auth/AuthShell.jsx";
import { SignUpPage } from "./auth/SignUpPage.jsx";
import { LoginPage } from "./auth/pages/LoginPage.jsx";
import { SignupPage } from "./auth/pages/SignupPage.jsx";
import { ForgotPasswordPage } from "./auth/pages/ForgotPasswordPage.jsx";
import { ResetPasswordPage } from "./auth/pages/ResetPasswordPage.jsx";
import { AuthCallbackPage } from "./auth/pages/AuthCallbackPage.jsx";
import { completeAuthCallback } from "./auth/pages/callbackFlow.js";
import {
  getInFlightCallbackPromise,
  setInFlightCallbackPromise,
  clearInFlightCallbackPromise,
  recordRecoveryIntent,
  getRecoveryIntent,
  isRecoveryIntentForSession,
  consumeRecoveryIntent,
  resetCallbackPromiseForTesting,
} from "./auth/pages/callbackCoordinator.js";
import {
  rememberOAuthReturnTo,
  clearOAuthReturnTo,
  consumeOAuthReturnTo,
} from "./auth/utils/oauthRedirect.js";
import { sanitizeReturnPath } from "./auth/utils/urlSecurity.js";
import {
  signInWithGoogle,
  signInWithPassword,
  signUpWithPassword,
  resendConfirmationEmail,
  signOutClient,
  sendPasswordResetEmail,
  updateUserPassword,
  updateUserProfile,
  updateUserEmail,
  getCurrentSession,
  onAuthStateChange,
} from "./auth/services/authClient.js";

import { DashboardPage } from "./dashboard/DashboardPage.jsx";
import {
  getWorkspaceAnalysis,
  isValidAnalysisPayload,
} from "./dashboard/dashboardService.js";
import { useDashboardAnalysis } from "./dashboard/useDashboardAnalysis.js";
import { BalanceSheetDashboardView } from "./dashboard/components/BalanceSheetDashboardView.jsx";
import {
  DashboardLoadingState,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardDeletionPendingState,
} from "./dashboard/components/DashboardStates.jsx";
import { EvidenceFocusBanner } from "./dashboard/components/EvidenceFocusBanner.jsx";
import { FinancialMetricsChart } from "./dashboard/components/FinancialMetricsChart.jsx";
import { FinancialSummaryMount } from "./dashboard/components/FinancialSummaryMount.jsx";
import { MetricCard } from "./dashboard/components/MetricCard.jsx";
import { ReliabilityBanner } from "./dashboard/components/ReliabilityBanner.jsx";
import { TransactionExplorer } from "./dashboard/components/TransactionExplorer.jsx";

function makePrefs(overrides = {}) {
  return {
    settings: { currency: "USD", theme: "light" },
    theme: "light",
    status: "ready",
    error: null,
    errorField: null,
    saving: null,
    updateSetting: vi.fn(),
    retryPreferences: vi.fn(),
    interface: { ...INTERFACE_DEFAULTS, ...(overrides.interface || {}) },
    updateInterface: vi.fn(),
    setAppearance: vi.fn(),
    ...overrides,
  };
}

function makeAuth(overrides = {}) {
  return {
    user: {
      id: "user-1",
      email: "user@example.com",
      user_metadata: { full_name: "Test User" },
    },
    session: { access_token: "tok-1", user: { id: "user-1" } },
    status: "authenticated",
    error: null,
    loading: false,
    signIn: vi.fn().mockResolvedValue({ session: { access_token: "tok-1" } }),
    signInWithGoogle: vi.fn().mockResolvedValue({ redirecting: false }),
    signUp: vi.fn().mockResolvedValue({ user: { id: "u1" }, session: null }),
    resendConfirmationEmail: vi.fn().mockResolvedValue({}),
    signOut: vi.fn().mockResolvedValue({ success: true }),
    sendPasswordReset: vi.fn().mockResolvedValue({}),
    completePasswordReset: vi.fn().mockResolvedValue({}),
    updateProfile: vi.fn().mockResolvedValue({}),
    updateEmail: vi.fn().mockResolvedValue({ confirmationRequired: true }),
    updatePassword: vi.fn().mockResolvedValue({}),
    retrySessionVerification: vi.fn(),
    ...overrides,
  };
}

function makeFinancial(overrides = {}) {
  return {
    financialEpoch: 1,
    deletionPending: false,
    invalidateFinancialData: vi.fn(),
    deletionOperation: null,
    deletionError: null,
    deletionBusy: false,
    deletionMessage: "",
    beginDeletion: vi.fn(),
    resumeDeletion: vi.fn(),
    stopWaiting: vi.fn(),
    ...overrides,
  };
}

function makeWorkspace(overrides = {}) {
  return {
    workspaceId: "ws-1",
    workspace: { id: "ws-1", name: "Main Workspace" },
    documents: [],
    status: "ready",
    error: null,
    refreshWorkspaces: vi.fn(),
    refreshWorkspace: vi.fn(),
    workspaces: [{ id: "ws-1", name: "Main Workspace" }],
    page: { items: [], total: 1, limit: 50, offset: 0 },
    listStatus: "ready",
    listError: null,
    offset: 0,
    setOffset: vi.fn(),
    selectWorkspace: vi.fn(),
    ...overrides,
  };
}

function renderWithProviders(
  ui,
  {
    prefs = makePrefs(),
    auth = makeAuth(),
    financial = makeFinancial(),
    workspace = makeWorkspace(),
    route = "/",
  } = {},
) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <ToastProvider>
        <AuthContext.Provider value={auth}>
          <PreferencesContext.Provider value={prefs}>
            <FinancialContext.Provider value={financial}>
              <WorkspaceContext.Provider value={workspace}>
                {ui}
              </WorkspaceContext.Provider>
            </FinancialContext.Provider>
          </PreferencesContext.Provider>
        </AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  setSupabaseClientForTesting(null);
  resetCallbackPromiseForTesting();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setSupabaseClientForTesting(null);
});

describe("Transactions feature", () => {
  const sampleTxs = [
    {
      id: "tx-1",
      date: "2026-01-05",
      description: "Salary Deposit",
      type: "credit",
      debit: null,
      credit: 5000,
      amount: 5000,
      balance: 15000,
      currency: "USD",
      source_row: 2,
      source_file: "bank.csv",
    },
    {
      id: "tx-2",
      date: "2026-01-06",
      description: "Grocery Mart",
      type: "debit",
      debit: 120,
      credit: null,
      amount: 120,
      balance: 14880,
      currency: "USD",
      source_row: 3,
      source_file: "bank.csv",
    },
  ];

  it("renders loading, error, retry, and privacy-masked error states", () => {
    const onRetry = vi.fn();
    const { rerender } = renderWithProviders(
      <TransactionHistoryPage loading={true} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      /Loading transactions from workspace/,
    );

    rerender(
      <PreferencesContext.Provider value={makePrefs()}>
        <TransactionHistoryPage error="DB timeout" onRetry={onRetry} />
      </PreferencesContext.Provider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("DB timeout");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <PreferencesContext.Provider
        value={makePrefs({ interface: { privacy: true } })}
      >
        <TransactionHistoryPage error="Sensitive error" />
      </PreferencesContext.Provider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Try loading the transactions again.",
    );
  });

  it("filters by search and type, paginates, selects rows, and handles empty states", () => {
    const onPageChange = vi.fn();
    const onSelectTransaction = vi.fn();
    const onNavigateUpload = vi.fn();

    const { rerender } = renderWithProviders(
      <TransactionHistoryPage
        transactions={sampleTxs}
        total={5}
        offset={2}
        limit={2}
        documentMetadata={{
          original_filename: "january.csv",
          currency: "USD",
          status: "parsed",
        }}
        analysisKpis={{
          closing_balance: 14880,
          total_inflow: 5000,
          total_outflow: 120,
        }}
        onPageChange={onPageChange}
        onSelectTransaction={onSelectTransaction}
        onNavigateUpload={onNavigateUpload}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Upload Another Statement/ }),
    );
    expect(onNavigateUpload).toHaveBeenCalledTimes(1);

    // Select a row
    fireEvent.click(screen.getByText("Salary Deposit"));
    expect(onSelectTransaction).toHaveBeenCalledWith(sampleTxs[0]);

    // Filter by type
    fireEvent.change(screen.getByLabelText("Filter by movement type"), {
      target: { value: "debit" },
    });
    expect(screen.queryByText("Salary Deposit")).not.toBeInTheDocument();
    expect(screen.getByText("Grocery Mart")).toBeInTheDocument();

    // Search with no match
    fireEvent.change(screen.getByLabelText("Search transactions on this page"), {
      target: { value: "nonexistent" },
    });
    expect(
      screen.getByText("No transactions match your page search."),
    ).toBeInTheDocument();

    // Pagination buttons
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(onPageChange).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(onPageChange).toHaveBeenCalledWith(4);

    // Privacy mode + no onSelectTransaction + failed status + empty transactions
    rerender(
      <PreferencesContext.Provider
        value={makePrefs({ interface: { privacy: true } })}
      >
        <TransactionHistoryPage
          transactions={[]}
          total={0}
          offset={0}
          limit={50}
          documentMetadata={{
            filename: "fallback.csv",
            status: "failed",
          }}
        />
      </PreferencesContext.Provider>,
    );
    expect(screen.getByText("Hidden")).toBeInTheDocument();
    expect(screen.getByText("FAILED")).toBeInTheDocument();
    expect(
      screen.getByText("This workspace has no transaction rows in this page."),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Search transactions on this page"),
    ).toBeDisabled();

    // Non-selectable rows in privacy mode & empty description fallback
    rerender(
      <PreferencesContext.Provider
        value={makePrefs({ interface: { privacy: true } })}
      >
        <TransactionHistoryPage
          transactions={[{ ...sampleTxs[0], description: "" }]}
          total={1}
        />
      </PreferencesContext.Provider>,
    );
    expect(screen.getByText("Transaction row 2")).toBeInTheDocument();

    rerender(
      <PreferencesContext.Provider value={makePrefs()}>
        <TransactionHistoryPage
          transactions={[{ ...sampleTxs[0], description: "" }]}
          total={1}
          onSelectTransaction={onSelectTransaction}
        />
      </PreferencesContext.Provider>,
    );
    expect(screen.getByText("View transaction")).toBeInTheDocument();
  });

  it("renders TransactionDetailDrawer for credit, debit, privacy, and closed states", () => {
    const onClose = vi.fn();
    const { rerender } = renderWithProviders(
      <TransactionDetailDrawer
        isOpen={false}
        transaction={sampleTxs[0]}
        onClose={onClose}
      />,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(
      <PreferencesContext.Provider value={makePrefs()}>
        <TransactionDetailDrawer
          isOpen={true}
          transaction={{ ...sampleTxs[0], description: "", source_file: "" }}
          onClose={onClose}
        />
      </PreferencesContext.Provider>,
    );
    expect(screen.getByText("Credit / Inflow")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Close transaction detail"));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <PreferencesContext.Provider
        value={makePrefs({ interface: { privacy: true } })}
      >
        <TransactionDetailDrawer
          isOpen={true}
          transaction={sampleTxs[1]}
          onClose={onClose}
        />
      </PreferencesContext.Provider>,
    );
    expect(screen.getByText("Debit / Outflow")).toBeInTheDocument();
    expect(
      screen.getByText("Narration hidden in Privacy mode"),
    ).toBeInTheDocument();
    expect(screen.getByText("Hidden")).toBeInTheDocument();
  });
});

describe("Settings feature", () => {
  it("exercises all SettingsPage interface controls, currency, theme, demo, and error states", () => {
    const prefs = makePrefs();
    const { rerender } = renderWithProviders(<SettingsPage />, { prefs });

    fireEvent.click(screen.getByRole("button", { name: /Dark mode/i }));
    expect(prefs.setAppearance).toHaveBeenCalledWith("dark");

    fireEvent.click(screen.getByLabelText(/Follow system appearance/i));
    expect(prefs.updateInterface).toHaveBeenCalledWith("followSystem", true);

    fireEvent.click(screen.getByLabelText(/Interface animations/i));
    expect(prefs.updateInterface).toHaveBeenCalledWith("animations", false);

    fireEvent.change(screen.getByLabelText(/Default landing page/i), {
      target: { value: "dashboard" },
    });
    expect(prefs.updateInterface).toHaveBeenCalledWith(
      "landingPage",
      "dashboard",
    );

    fireEvent.click(screen.getByLabelText(/Remember sidebar state/i));
    expect(prefs.updateInterface).toHaveBeenCalledWith(
      "rememberSidebar",
      false,
    );

    fireEvent.change(screen.getByLabelText(/Interface density/i), {
      target: { value: "compact" },
    });
    expect(prefs.updateInterface).toHaveBeenCalledWith("density", "compact");

    fireEvent.click(screen.getByLabelText(/Privacy mode/i));
    expect(prefs.updateInterface).toHaveBeenCalledWith("privacy", true);

    fireEvent.change(screen.getByLabelText(/Default currency/i), {
      target: { value: "EUR" },
    });
    expect(prefs.updateSetting).toHaveBeenCalledWith("currency", "EUR");

    // Demo mode branch
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider
              value={makePrefs({ status: "demo", error: null })}
            >
              <FinancialContext.Provider value={makeFinancial()}>
                <SettingsPage />
              </FinancialContext.Provider>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Demo appearance is saved in this browser."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Demo documents are synthetic."),
    ).toBeInTheDocument();

    // Error + saving theme branches
    const retryPreferences = vi.fn();
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider
              value={makePrefs({
                status: "error",
                error: new Error("Failed prefs"),
                errorField: "theme",
                saving: "theme",
                retryPreferences,
              })}
            >
              <FinancialContext.Provider value={makeFinancial()}>
                <SettingsPage />
              </FinancialContext.Provider>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Saving theme preference...")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry loading preferences" }),
    );
    expect(retryPreferences).toHaveBeenCalledTimes(1);

    // Loading and currency-saving/error branches
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider
              value={makePrefs({
                status: "loading",
              })}
            >
              <FinancialContext.Provider value={makeFinancial()}>
                <SettingsPage />
              </FinancialContext.Provider>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Loading saved preferences…")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider
              value={makePrefs({
                status: "ready",
                error: "Currency save failed",
                errorField: "currency",
                saving: "currency",
              })}
            >
              <FinancialContext.Provider value={makeFinancial()}>
                <SettingsPage />
              </FinancialContext.Provider>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Currency save failed")).toBeInTheDocument();
    expect(
      screen.getByText("Saving currency preference..."),
    ).toBeInTheDocument();
  });

  it("exercises AccountControls validation, success messages, and unavailable service notices", async () => {
    const auth = makeAuth({
      updateEmail: vi.fn().mockResolvedValue({
        confirmationRequired: false,
        user: { email: "new@example.com" },
      }),
    });
    const { rerender } = renderWithProviders(<AccountControls />, { auth });

    // Empty name triggers validation error (lines 29-30)
    const nameInput = screen.getByLabelText("Full name");
    fireEvent.change(nameInput, { target: { value: "   " } });
    fireEvent.submit(nameInput.closest("form"));
    expect(await screen.findByText("Enter your full name.")).toBeInTheDocument();

    // Valid name update triggers "Name saved." (line 53)
    fireEvent.change(nameInput, { target: { value: "Updated Name" } });
    fireEvent.submit(nameInput.closest("form"));
    expect(await screen.findByText("Name saved.")).toBeInTheDocument();

    // Immediate email update
    const emailInput = screen.getByLabelText("New email");
    fireEvent.change(emailInput, { target: { value: "new@example.com" } });
    fireEvent.submit(emailInput.closest("form"));
    expect(await screen.findByText("Email updated.")).toBeInTheDocument();

    // Unavailable account service methods
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider
            value={makeAuth({
              updateProfile: undefined,
              updateEmail: undefined,
              updatePassword: undefined,
              signOut: undefined,
            })}
          >
            <AccountControls />
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Name changes are awaiting the account service."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Email changes are awaiting the account service."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Password changes are awaiting the account service."),
    ).toBeInTheDocument();
  });
});

describe("Demo feature", () => {
  it("handles all requestDemoChatV2 scenarios including preflight, cooldown, slow, terminal, interrupted, and replay", async () => {
    const controller = new AbortController();

    // Local answer (no scenario)
    const localReply = await requestDemoChatV2({
      sample: "bank",
      message: "Show my spending categories",
      history: [],
      signal: controller.signal,
    });
    expect(localReply.text).toBeTruthy();

    await expect(
      requestDemoChatV2({
        sample: "bank",
        message: "hi",
        history: [],
        signal: controller.signal,
        scenario: "preflight",
      }),
    ).rejects.toThrow();

    await expect(
      requestDemoChatV2({
        sample: "bank",
        message: "hi",
        history: [],
        signal: controller.signal,
        scenario: "cooldown",
      }),
    ).rejects.toMatchObject({ status: 429, code: "rate_limit_exceeded" });

    // Slow scenario aborted
    const slowCtrl = new AbortController();
    const slowPromise = requestDemoChatV2({
      sample: "bank",
      message: "Show my spending categories",
      history: [],
      signal: slowCtrl.signal,
      scenario: "slow",
    });
    slowCtrl.abort(new DOMException("Aborted", "AbortError"));
    await expect(slowPromise).rejects.toThrow();

    // Slow scenario completing with fake timers
    vi.useFakeTimers();
    const runWithTimers = async (promise) => {
      let done = false;
      promise.then(
        () => {
          done = true;
        },
        () => {
          done = true;
        },
      );
      while (!done) {
        await vi.advanceTimersByTimeAsync(300);
      }
      return promise;
    };

    const slowOk = await runWithTimers(
      requestDemoChatV2({
        sample: "bank",
        message: "Show my spending categories",
        history: [],
        signal: new AbortController().signal,
        scenario: "slow",
      }),
    );
    expect(slowOk.text).toBeTruthy();

    // Replay on balance sample -> localAnswer
    const balanceReplay = await requestDemoChatV2({
      sample: "balance",
      message: "Summarize financial position",
      history: [],
      signal: new AbortController().signal,
      scenario: "replay",
    });
    expect(balanceReplay.text).toBeTruthy();

    // Replay on bank with recorded prompt & unknown prompt
    const bankRecorded = await runWithTimers(
      requestDemoChatV2({
        sample: "bank",
        message: "Flag any unusual or duplicate transactions",
        history: [],
        signal: new AbortController().signal,
        scenario: "replay",
      }),
    );
    expect(bankRecorded.version).toBe("2.0");

    const bankUnknown = await runWithTimers(
      requestDemoChatV2({
        sample: "bank",
        message: "Completely unknown prompt",
        history: [],
        signal: new AbortController().signal,
        scenario: "replay",
      }),
    );
    expect(bankUnknown.text).toContain("No recorded answer matches");

    // Terminal & interrupted error scenarios
    await expect(
      runWithTimers(
        requestDemoChatV2({
          sample: "bank",
          message: "hi",
          history: [],
          signal: new AbortController().signal,
          scenario: "terminal",
        }),
      ),
    ).rejects.toThrow();

    await expect(
      runWithTimers(
        requestDemoChatV2({
          sample: "bank",
          message: "hi",
          history: [],
          signal: new AbortController().signal,
          scenario: "interrupted",
        }),
      ),
    ).rejects.toThrow();
  });

  it("answers balance sheet single-item, gratitude, unavailable, and review prompts in buildDemoAnswer", async () => {
    const report = await loadDemoReport("balance");
    const doc = demoDocuments.balance.document;

    expect(
      buildDemoAnswer("balance", doc, report, "Thank you!").text,
    ).toContain("You’re welcome");
    expect(
      buildDemoAnswer("balance", doc, report, "What is my credit score?").text,
    ).toContain("isn’t in this sample document");
    expect(
      buildDemoAnswer("balance", doc, report, "What should I review?").blocks
        .length,
    ).toBeGreaterThan(0);
    expect(
      buildDemoAnswer("balance", doc, report, "Tell me about total assets")
        .text,
    ).toContain("Total Assets");
    expect(
      buildDemoAnswer("balance", doc, report, "Show liquidity ratios").text,
    ).toContain("liquidity");
  });

  it("renders DemoUploadPage and handles sample links, library link, and synthetic submission", () => {
    const onOpenDocument = vi.fn();
    const onOpenLibrary = vi.fn();
    const onComplete = vi.fn();

    renderWithProviders(
      <DemoUploadPage
        privacy={false}
        onOpenDocument={onOpenDocument}
        onOpenLibrary={onOpenLibrary}
        onComplete={onComplete}
      />,
    );

    fireEvent.click(screen.getByText("View document library"));
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);

    const firstSampleBtn = screen.getByRole("button", {
      name: demoDocuments.bank.name,
    });
    fireEvent.click(firstSampleBtn);
    expect(onOpenDocument).toHaveBeenCalledWith("bank");

    fireEvent.change(screen.getByLabelText("Workspace type"), {
      target: { value: "business" },
    });
    fireEvent.change(screen.getByLabelText("Document type"), {
      target: { value: "balance_sheet" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Simulate upload" }));
    expect(onComplete).toHaveBeenCalledWith("balance");
  });

  it("renders SampleDashboard in privacy mode, bank mode, and balance mode", async () => {
    const baseSummaryProps = {
      workspaceId: "demo-ws-bank",
      documentMetadata: demoDocuments.bank.document,
      summary: {
        status: "ready",
        summary: {
          version: "2.0",
          headline: "Demo headline",
          bullets: [],
          sections: [],
        },
        error: null,
        refresh: vi.fn(),
      },
      isDemoMode: true,
      onNavigate: vi.fn(),
      canInspectSource: () => false,
      onInspectSource: vi.fn(),
      onAskAssistant: vi.fn(),
    };

    const { rerender } = renderWithProviders(
      <SampleDashboard
        sample="bank"
        document={demoDocuments.bank.document}
        summaryProps={baseSummaryProps}
        context={{ workspaceId: "demo-ws-bank", bank: true, demo: true }}
        privacy={true}
      />,
    );
    expect(
      screen.getByText("Financial amounts hidden in Privacy mode"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Source document hidden/)).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ToastProvider>
          <PreferencesContext.Provider value={makePrefs()}>
            <SampleDashboard
              sample="unreconciled"
              document={demoDocuments.unreconciled.document}
              summaryProps={{
                ...baseSummaryProps,
                documentMetadata: demoDocuments.unreconciled.document,
              }}
              context={{
                workspaceId: "demo-ws-unreconciled",
                bank: false,
                demo: true,
              }}
              privacy={false}
            />
          </PreferencesContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(
      await screen.findByText("Unreconciled balance sheet"),
    ).toBeInTheDocument();
  });

  it("navigates DemoPage across missing sample, balance sheet transactions notice, and detail view", async () => {
    render(
      <MemoryRouter initialEntries={["/demo?view=dashboard"]}>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider
              value={makePrefs({ status: "demo", error: null })}
            >
              <Routes>
                <Route path="/demo" element={<DemoPage />} />
                <Route path="/login" element={<div>Login destination</div>} />
              </Routes>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("Choose a sample document"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Documents" }));
    expect(
      await screen.findByRole("heading", { name: "Documents" }),
    ).toBeInTheDocument();

    // Inspect a balance sheet sample and visit transactions view
    fireEvent.click(
      screen.getByRole("button", {
        name: `Inspect ${demoDocuments.balance.name}`,
      }),
    );
    expect(
      await screen.findByRole("heading", { name: demoDocuments.balance.name }),
    ).toBeInTheDocument();

    // Open dashboard from detail
    const detailDashboardBtn = screen
      .getAllByRole("button", { name: "Dashboard" })
      .at(-1);
    fireEvent.click(detailDashboardBtn);
    expect(
      await screen.findByRole("heading", { name: "Balance Sheet Dashboard" }),
    ).toBeInTheDocument();
  });

  it("shows balance-sheet no-transactions notice in DemoPage and navigates back to dashboard", async () => {
    render(
      <MemoryRouter initialEntries={["/demo?sample=balance&view=transactions"]}>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider
              value={makePrefs({ status: "demo", error: null })}
            >
              <Routes>
                <Route path="/demo" element={<DemoPage />} />
              </Routes>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("No transaction ledger for this balance sheet"),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Open financial position" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Balance Sheet Dashboard" }),
    ).toBeInTheDocument();
  });

  it("opens bank transactions and detail drawer in DemoPage", async () => {
    render(
      <MemoryRouter initialEntries={["/demo?sample=bank&view=transactions"]}>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider
              value={makePrefs({ status: "demo", error: null })}
            >
              <Routes>
                <Route path="/demo" element={<DemoPage />} />
              </Routes>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "Transactions" });
    const rowBtn = document.querySelector(".fg-ledger-detail-button");
    fireEvent.click(rowBtn);
    expect(
      await screen.findByRole("heading", { name: "Transaction detail" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Close transaction detail"));
  });
});

describe("Upload and Recovery feature", () => {
  it("validates recoveryService edge cases", async () => {
    await expect(listAttempts(-1)).rejects.toThrow(
      "Invalid attempt page offset.",
    );

    expect(() => validateAttempt({ attempt_id: "", status: "pending" })).toThrow(
      "Upload attempt could not be verified.",
    );
    expect(() =>
      validateAttempt({ attempt_id: "a1", status: "completed", receipt: {} }),
    ).toThrow("Completed upload receipt is unavailable.");
    expect(() =>
      validateAttempt({
        attempt_id: "a1",
        status: "pending",
        receipt: { workspace_id: "w1", document_id: "d1", status: "parsed" },
      }),
    ).toThrow("Unexpected upload receipt. Review is required.");
    expect(() =>
      validateAttempt({
        attempt_id: "a1",
        status: "completed",
        workspace_id: "w1",
        receipt: { workspace_id: "w2", document_id: "d1", status: "parsed" },
      }),
    ).toThrow("Upload receipt does not match the original document.");

    vi.spyOn(apiService, "apiRequest").mockResolvedValueOnce({
      attempt_id: "other",
      status: "pending",
    });
    await expect(readAttempt("a1")).rejects.toThrow(
      "Upload attempt identity could not be verified.",
    );

    vi.spyOn(apiService, "apiRequestWithResponse").mockResolvedValueOnce({
      status: 200,
      data: { attempt_id: "a1", status: "pending" },
    });
    await expect(recoverAttempt("a1")).rejects.toThrow(
      "Recovery completion could not be verified.",
    );

    vi.spyOn(apiService, "apiRequestWithResponse").mockResolvedValueOnce({
      status: 200,
      data: { attempt_id: "wrong", status: "cleaned" },
    });
    await expect(recoverAttempt("a1")).rejects.toThrow(
      "Recovery identity could not be verified.",
    );
  });

  it("handles UploadDocumentScreen drag/drop, file removal, validation, and personal/business reset", () => {
    const onSubmit = vi.fn();
    renderWithProviders(<UploadDocumentScreen onSubmit={onSubmit} />);

    // Submit without file
    fireEvent.click(screen.getByRole("button", { name: "Upload document" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Select a CSV or XLSX file.",
    );

    // Switch to business -> balance_sheet -> back to personal resets documentType
    fireEvent.change(screen.getByLabelText("Workspace type"), {
      target: { value: "business" },
    });
    fireEvent.change(screen.getByLabelText("Document type"), {
      target: { value: "balance_sheet" },
    });
    fireEvent.change(screen.getByLabelText("Workspace type"), {
      target: { value: "personal" },
    });
    expect(screen.getByLabelText("Document type")).toHaveValue(
      "bank_statement",
    );

    // Drag & drop events
    const dropZone = screen
      .getByText("Or drop one file here.")
      .closest(".drop-zone");
    fireEvent.dragEnter(dropZone, { dataTransfer: { types: ["Files"] } });
    expect(dropZone).toHaveAttribute("data-dragging", "true");
    fireEvent.dragOver(dropZone, { dataTransfer: {} });
    fireEvent.dragLeave(dropZone);
    expect(dropZone).not.toHaveAttribute("data-dragging");

    // Drop 2 files
    const f1 = new File(["a,b\n1,2"], "a.csv", { type: "text/csv" });
    const f2 = new File(["a,b\n1,2"], "b.csv", { type: "text/csv" });
    fireEvent.drop(dropZone, { dataTransfer: { files: [f1, f2] } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Choose exactly one file.",
    );

    // Drop 1 valid file and remove it
    fireEvent.drop(dropZone, { dataTransfer: { files: [f1] } });
    expect(screen.getByText("a.csv")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove file" }));
    expect(screen.queryByText("a.csv")).not.toBeInTheDocument();
  });

  it("handles UploadPage deletionPending, 429 cooldown, and list states", async () => {
    const { rerender } = renderWithProviders(<UploadPage />, {
      financial: makeFinancial({ deletionPending: true }),
    });
    expect(
      screen.getByText("Uploads paused during deletion"),
    ).toBeInTheDocument();

    vi.spyOn(apiService, "apiRequestWithResponse").mockRejectedValueOnce(
      Object.assign(new Error("Rate limited"), {
        status: 429,
        retryAfterSeconds: 15,
      }),
    );

    rerender(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider value={makePrefs()}>
              <FinancialContext.Provider value={makeFinancial()}>
                <WorkspaceContext.Provider
                  value={makeWorkspace({
                    listStatus: "loading",
                    workspaces: [],
                    listError: "Workspace fetch failed",
                  })}
                >
                  <UploadPage />
                </WorkspaceContext.Provider>
              </FinancialContext.Provider>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const fileInput = document.querySelector('input[type="file"]');
    const validFile = new File(["date,amount\n2026-01-01,10"], "ok.csv", {
      type: "text/csv",
    });
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    fireEvent.click(screen.getByRole("button", { name: "Upload document" }));

    expect(
      await screen.findByText(/Wait \d+ seconds before another deliberate/),
    ).toBeInTheDocument();
    expect(screen.getByText("Recent documents unavailable")).toBeInTheDocument();
  });

  it("handles RecoveryPanel deletionPending, refresh attempt details, and pagination", async () => {
    const { rerender } = renderWithProviders(<RecoveryPanel />, {
      financial: makeFinancial({ deletionPending: true }),
    });
    expect(
      screen.queryByText("Interrupted upload recovery"),
    ).not.toBeInTheDocument();

    const apiSpy = vi
      .spyOn(apiService, "apiRequest")
      .mockImplementation(async (path) => {
        if (path.startsWith("/upload-attempts?")) {
          return {
            items: [
              {
                attempt_id: "att-1",
                status: "pending",
                created_at: "2026-01-01",
              },
            ],
            total: 60,
            limit: 50,
            offset: 0,
          };
        }
        return {
          attempt_id: "att-1",
          status: "pending",
          document_type: "bank_statement",
        };
      });

    rerender(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider value={makeAuth()}>
            <PreferencesContext.Provider value={makePrefs()}>
              <FinancialContext.Provider value={makeFinancial()}>
                <WorkspaceContext.Provider value={makeWorkspace()}>
                  <RecoveryPanel knownAttemptId="att-1" />
                </WorkspaceContext.Provider>
              </FinancialContext.Provider>
            </PreferencesContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Find recent attempts" }),
    );
    expect(await screen.findByText(/att-1 · pending/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next attempts" }));
    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith(
        "/upload-attempts?limit=50&offset=50",
        expect.any(Object),
      );
    });

    fireEvent.click(
      await screen.findByRole("button", { name: "Refresh attempt details" }),
    );
    expect(apiSpy).toHaveBeenCalledWith(
      "/upload-attempts/att-1",
      expect.any(Object),
    );

    // Click attempt in list & recover it
    fireEvent.click(screen.getByText(/att-1 · pending/));
    const recoverSpy = vi
      .spyOn(apiService, "apiRequestWithResponse")
      .mockResolvedValueOnce({
        status: 200,
        data: {
          attempt_id: "att-1",
          status: "completed",
          receipt: { workspace_id: "ws-1", document_id: "d1", status: "parsed" },
        },
      });
    fireEvent.click(
      await screen.findByRole("button", { name: "Recover this attempt" }),
    );
    expect(
      await screen.findByText("The original document import is confirmed."),
    ).toBeInTheDocument();
    expect(recoverSpy).toHaveBeenCalled();
  });
});

describe("Auth feature", () => {
  it("sanitizes return paths and handles oauthRedirect storage", () => {
    expect(sanitizeReturnPath(null)).toBe("/documents");
    expect(sanitizeReturnPath("   ")).toBe("/documents");
    expect(sanitizeReturnPath("/doc\u0000")).toBe("/documents");
    expect(sanitizeReturnPath("/\\evil.com")).toBe("/documents");
    expect(sanitizeReturnPath("//evil.com")).toBe("/documents");
    expect(sanitizeReturnPath("https://evil.com/documents")).toBe("/documents");
    expect(sanitizeReturnPath("/login?next=1")).toBe("/documents");
    expect(sanitizeReturnPath("/")).toBe("/documents");
    expect(sanitizeReturnPath("/unknown/path")).toBe("/documents");
    expect(sanitizeReturnPath("/workspaces/ws-1/dashboard?tab=1#top")).toBe(
      "/workspaces/ws-1/dashboard?tab=1#top",
    );

    rememberOAuthReturnTo("/settings");
    expect(consumeOAuthReturnTo()).toBe("/settings");
    expect(consumeOAuthReturnTo()).toBeNull();

    window.sessionStorage.setItem(
      "fingenie.oauth.returnTo",
      JSON.stringify({ path: "/upload", createdAt: Date.now() - 20 * 60 * 1000 }),
    );
    expect(consumeOAuthReturnTo()).toBeNull();

    window.sessionStorage.setItem("fingenie.oauth.returnTo", "{bad-json");
    expect(consumeOAuthReturnTo()).toBeNull();
    clearOAuthReturnTo();
  });

  it("throws when useAuth is used outside AuthProvider", () => {
    function Broken() {
      useAuth();
      return null;
    }
    expect(() => render(<Broken />)).toThrow(
      "useAuth must be used within an AuthProvider.",
    );
  });

  it("renders RequireAuth across initializing, unavailable, unauthenticated, and authenticated states", () => {
    const retry = vi.fn();
    const { rerender } = render(
      <AuthContext.Provider value={makeAuth({ status: "initializing" })}>
        <RequireAuth>
          <div>Private</div>
        </RequireAuth>
      </AuthContext.Provider>,
    );
    expect(
      screen.getByText("Verifying your financial workspace session..."),
    ).toBeInTheDocument();

    rerender(
      <AuthContext.Provider
        value={makeAuth({
          status: "unavailable",
          error: "Auth down",
          retrySessionVerification: retry,
        })}
      >
        <RequireAuth>
          <div>Private</div>
        </RequireAuth>
      </AuthContext.Provider>,
    );
    expect(screen.getByText("Auth down")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry Connection" }));
    expect(retry).toHaveBeenCalledTimes(1);

    rerender(
      <AuthContext.Provider value={makeAuth({ status: "unauthenticated" })}>
        <RequireAuth>
          <div>Private</div>
        </RequireAuth>
      </AuthContext.Provider>,
    );
    expect(screen.getByText("Sign In Required")).toBeInTheDocument();

    const onRedirectToLogin = vi.fn();
    rerender(
      <AuthContext.Provider value={makeAuth({ status: "unauthenticated" })}>
        <RequireAuth
          fallback={<div>Redirecting...</div>}
          onRedirectToLogin={onRedirectToLogin}
        >
          <div>Private</div>
        </RequireAuth>
      </AuthContext.Provider>,
    );
    expect(screen.getByText("Redirecting...")).toBeInTheDocument();
    expect(onRedirectToLogin).toHaveBeenCalledTimes(1);

    rerender(
      <AuthContext.Provider value={makeAuth({ status: "authenticated" })}>
        <RequireAuth>
          <div>Private</div>
        </RequireAuth>
      </AuthContext.Provider>,
    );
    expect(screen.getByText("Private")).toBeInTheDocument();
  });

  it("exercises GoogleSignInButton, PasswordField, SignUpPage, SignupPage, LoginPage, ForgotPasswordPage, and ResetPasswordPage", async () => {
    // GoogleSignInButton error & redirecting
    const onError = vi.fn();
    const onBusyChange = vi.fn();
    const signInWithGoogleMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("OAuth failed"))
      .mockResolvedValueOnce({ redirecting: true });
    const { rerender } = render(
      <AuthContext.Provider
        value={makeAuth({ signInWithGoogle: signInWithGoogleMock })}
      >
        <GoogleSignInButton
          returnTo={() => "/settings"}
          onError={onError}
          onBusyChange={onBusyChange}
        />
      </AuthContext.Provider>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    await waitFor(() => expect(onError).toHaveBeenCalledWith("OAuth failed"));

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    await waitFor(() =>
      expect(screen.getByText("Connecting to Google…")).toBeInTheDocument(),
    );

    // PasswordField toggle
    const onToggle = vi.fn();
    rerender(
      <PasswordField
        id="pw"
        value="secret"
        onChange={() => {}}
        visible={false}
        onToggle={onToggle}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(onToggle).toHaveBeenCalledTimes(1);

    // SignUpPage wrapper + SignupPage validation, confirmation notice, and resend
    const onSignUpSuccess = vi.fn();
    const onNavigateLogin = vi.fn();
    const resendConfirmationEmailMock = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("Resend failed"));
    const signUpMock = vi.fn().mockResolvedValueOnce({
      user: { id: "u1" },
      session: null,
    });
    rerender(
      <AuthContext.Provider
        value={makeAuth({
          signUp: signUpMock,
          resendConfirmationEmail: resendConfirmationEmailMock,
        })}
      >
        <SignUpPage
          onSignUpSuccess={onSignUpSuccess}
          onNavigateLogin={onNavigateLogin}
        />
      </AuthContext.Provider>,
    );
    fireEvent.change(screen.getByLabelText("Full name"), {
      target: { value: "Jane Doe" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "bad-email" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "12345678" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Create account" }).closest("form"),
    );
    expect(
      screen.getByText("Please enter a valid email address."),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "short" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Create account" }).closest("form"),
    );
    expect(
      screen.getByText("Password must be at least 8 characters long."),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "strongpass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Check your inbox")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Resend confirmation email" }),
    );
    expect(
      await screen.findByText(/A new confirmation email has been dispatched/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(onNavigateLogin).toHaveBeenCalledTimes(1);

    // SignupPage immediate session success
    const signUpSession = vi
      .fn()
      .mockResolvedValue({ user: { id: "u2" }, session: { access_token: "t" } });
    rerender(
      <AuthContext.Provider value={makeAuth({ signUp: signUpSession })}>
        <SignupPage onSignUpSuccess={onSignUpSuccess} />
      </AuthContext.Provider>,
    );
    fireEvent.change(screen.getByLabelText("Full name"), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "strongpass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(onSignUpSuccess).toHaveBeenCalledTimes(1));

    // LoginPage
    const onLoginSuccess = vi.fn();
    const onNavigateForgotPassword = vi.fn();
    const onNavigateSignUp = vi.fn();
    const onEnableDemoMode = vi.fn();
    rerender(
      <AuthContext.Provider value={makeAuth()}>
        <LoginPage
          returnTo="/settings"
          onLoginSuccess={onLoginSuccess}
          onNavigateForgotPassword={onNavigateForgotPassword}
          onNavigateSignUp={onNavigateSignUp}
          onEnableDemoMode={onEnableDemoMode}
        />
      </AuthContext.Provider>,
    );
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() =>
      expect(onLoginSuccess).toHaveBeenCalledWith("/settings"),
    );
    fireEvent.click(screen.getByText("Forgot password?"));
    expect(onNavigateForgotPassword).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Create an account"));
    expect(onNavigateSignUp).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Explore demo/i }));
    expect(onEnableDemoMode).toHaveBeenCalledTimes(1);

    // ForgotPasswordPage
    const sendPasswordResetMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Service unavailable"))
      .mockResolvedValueOnce({});
    rerender(
      <AuthContext.Provider
        value={makeAuth({ sendPasswordReset: sendPasswordResetMock })}
      >
        <ForgotPasswordPage />
      </AuthContext.Provider>,
    );
    fireEvent.submit(
      screen.getByRole("button", { name: "Send Reset Link" }).closest("form"),
    );
    expect(
      screen.getByText("Please enter your email address."),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "user@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Reset Link" }));
    expect(await screen.findByText("Service unavailable")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Send Reset Link" }));
    expect(
      await screen.findByText(/password reset link has been dispatched/),
    ).toBeInTheDocument();

    // ResetPasswordPage with invalid session, then valid session
    setSupabaseClientForTesting({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      },
    });
    rerender(
      <AuthContext.Provider value={makeAuth()}>
        <ResetPasswordPage />
      </AuthContext.Provider>,
    );
    expect(
      await screen.findByText("Invalid or Expired Link"),
    ).toBeInTheDocument();

    setSupabaseClientForTesting({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: "rec-tok" } },
        }),
      },
    });
    const completePasswordResetMock = vi.fn().mockResolvedValue({});
    rerender(
      <AuthContext.Provider
        value={makeAuth({ completePasswordReset: completePasswordResetMock })}
      >
        <ResetPasswordPage key="valid-reset" />
      </AuthContext.Provider>,
    );
    expect(await screen.findByText("Set new password")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "newpassword123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "newpassword123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Password" }));
    expect(
      await screen.findByText(/Your password has been successfully updated/),
    ).toBeInTheDocument();
  });

  it("exercises callbackCoordinator, callbackFlow, and AuthCallbackPage", async () => {
    const p = Promise.resolve("ok");
    setInFlightCallbackPromise(p, "k1");
    expect(getInFlightCallbackPromise("k1")).toBe(p);
    expect(getInFlightCallbackPromise()).toBe(p);
    clearInFlightCallbackPromise("k1");
    expect(getInFlightCallbackPromise("k1")).toBeNull();

    recordRecoveryIntent({ user: { id: "u1" }, access_token: "t1" });
    expect(getRecoveryIntent()).toMatchObject({ userId: "u1" });
    expect(isRecoveryIntentForSession({ user: { id: "u1" } })).toBe(true);
    expect(isRecoveryIntentForSession({ user: { id: "u2" } })).toBe(false);
    expect(consumeRecoveryIntent()).toMatchObject({ userId: "u1" });
    expect(getRecoveryIntent()).toBeNull();

    // completeAuthCallback with PKCE code exchange and missing verifier
    const mockClient = {
      auth: {
        initialize: vi.fn().mockResolvedValue({}),
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        exchangeCodeForSession: vi.fn().mockResolvedValue({
          error: { code: "pkce_code_verifier_not_found" },
        }),
        onAuthStateChange: vi.fn(() => ({
          data: { subscription: { unsubscribe: vi.fn() } },
        })),
      },
    };
    window.history.replaceState({}, "", "/auth/callback?code=abc123");
    const noticeResult = await completeAuthCallback(
      mockClient,
      new URL(window.location.href),
    );
    expect(noticeResult.notice.title).toBe("Continue to sign in");

    // AuthCallbackPage with error query param
    window.history.replaceState(
      {},
      "",
      "/auth/callback?error_description=Access+denied",
    );
    render(<AuthCallbackPage />);
    expect(await screen.findByText("Access denied")).toBeInTheDocument();
    window.history.replaceState({}, "", "/");
  });

  it("exercises all authClient operations with mock Supabase client", async () => {
    setSupabaseClientForTesting(false);
    await expect(signInWithPassword({ email: "", password: "" })).rejects.toThrow(
      "Supabase authentication is not configured",
    );

    const mockAuth = {
      signInWithOAuth: vi.fn().mockResolvedValue({
        data: { url: "https://accounts.google.com/o/oauth2/auth" },
        error: null,
      }),
      signInWithPassword: vi.fn().mockResolvedValue({
        data: { session: { access_token: "tok" } },
        error: null,
      }),
      signUp: vi.fn().mockResolvedValue({
        data: { user: { id: "u1" }, session: null },
        error: null,
      }),
      resend: vi.fn().mockResolvedValue({ data: {}, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      getSession: vi.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ data: {}, error: null }),
      updateUser: vi.fn().mockResolvedValue({ data: { user: {} }, error: null }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    };
    setSupabaseClientForTesting({ auth: mockAuth });

    await expect(signInWithGoogle()).resolves.toMatchObject({
      url: "https://accounts.google.com/o/oauth2/auth",
    });
    await expect(
      signInWithPassword({ email: "a@b.com", password: "pw" }),
    ).resolves.toBeTruthy();
    await expect(
      signUpWithPassword({
        email: "a@b.com",
        password: "pw",
        fullName: "Alice",
      }),
    ).resolves.toBeTruthy();
    await expect(
      resendConfirmationEmail({ email: "a@b.com" }),
    ).resolves.toBeTruthy();
    await expect(signOutClient()).resolves.toMatchObject({
      success: true,
      localCleared: true,
      remoteRevoked: true,
    });
    await expect(
      sendPasswordResetEmail({ email: "a@b.com" }),
    ).resolves.toBeTruthy();
    await expect(
      updateUserPassword({ password: "newpassword123" }),
    ).resolves.toBeTruthy();
    await expect(
      updateUserProfile({ fullName: "Alice" }),
    ).resolves.toBeTruthy();
    await expect(
      updateUserEmail({ email: "new@b.com" }),
    ).resolves.toBeTruthy();
    await expect(getCurrentSession()).resolves.toBeNull();
    expect(onAuthStateChange(() => {})).toBeTruthy();
  });

  it("initializes AuthProvider with mock Supabase client", async () => {
    vi.spyOn(apiService, "getMe").mockResolvedValue({
      id: "u1",
      email: "a@b.com",
    });
    setSupabaseClientForTesting({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: {
            session: { access_token: "t1", user: { id: "u1", email: "a@b.com" } },
          },
          error: null,
        }),
        onAuthStateChange: vi.fn(() => ({
          data: { subscription: { unsubscribe: vi.fn() } },
        })),
      },
    });
    function Child() {
      const { status, user } = useAuth();
      return (
        <div>
          {status}:{user?.email}
        </div>
      );
    }
    render(
      <AuthProvider>
        <Child />
      </AuthProvider>,
    );
    expect(
      await screen.findByText("authenticated:a@b.com"),
    ).toBeInTheDocument();
  });
});

describe("Dashboard feature", () => {
  it("validates dashboardService functions", async () => {
    await expect(getWorkspaceAnalysis("")).rejects.toThrow(
      "workspaceId is required",
    );

    const apiSpy = vi
      .spyOn(apiService, "apiRequest")
      .mockResolvedValueOnce({ ok: true });
    const ac = new AbortController();
    await expect(getWorkspaceAnalysis("ws-1", ac.signal)).resolves.toEqual({
      ok: true,
    });
    expect(apiSpy).toHaveBeenCalledWith("/workspaces/ws-1/analysis", {
      method: "GET",
      signal: ac.signal,
    });

    expect(isValidAnalysisPayload(null)).toBe(false);
    expect(isValidAnalysisPayload({})).toBe(false);
    expect(isValidAnalysisPayload({ workspace_id: "w1" })).toBe(false);
    expect(
      isValidAnalysisPayload({
        workspace_id: "w1",
        document_type: "bank_statement",
        metrics: "bad",
      }),
    ).toBe(false);
    expect(
      isValidAnalysisPayload({
        workspace_id: "w1",
        document_type: "bank_statement",
        metrics: [],
        reliability: "unknown",
      }),
    ).toBe(false);
    expect(
      isValidAnalysisPayload({
        workspace_id: "w1",
        document_type: "bank_statement",
        metrics: [],
        reliability: "valid",
      }),
    ).toBe(true);
  });

  it("handles useDashboardAnalysis 404, 409, 503, invalid payload, and reload", async () => {
    const apiSpy = vi
      .spyOn(apiService, "apiRequest")
      .mockRejectedValueOnce(Object.assign(new Error("Missing"), { status: 404 }))
      .mockRejectedValueOnce(Object.assign(new Error(""), { status: 409 }))
      .mockRejectedValueOnce(Object.assign(new Error("Down"), { status: 503 }))
      .mockResolvedValueOnce({ bad: true })
      .mockResolvedValueOnce({
        workspace_id: "ws-1",
        document_type: "bank_statement",
        metrics: [],
        reliability: "valid",
      });

    function Probe() {
      const { analysis, loading, error, reload } = useDashboardAnalysis("ws-1");
      return (
        <div>
          <span>{loading ? "loading" : error || analysis?.workspace_id || "none"}</span>
          <button type="button" onClick={reload}>
            Reload
          </button>
        </div>
      );
    }

    render(<Probe />);
    expect(
      await screen.findByText(/Workspace analysis not found/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(
      await screen.findByText(/Document is not yet ready/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(
      await screen.findByText(/Financial analysis database service is temporarily unavailable/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(
      await screen.findByText(/Received an unexpected analysis response format/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByText("ws-1")).toBeInTheDocument();
    expect(apiSpy).toHaveBeenCalledTimes(5);
  });

  it("renders DashboardStates, ReliabilityBanner, EvidenceFocusBanner, and BalanceSheetDashboardView", () => {
    const onRetry = vi.fn();
    const onNav = vi.fn();
    const onClear = vi.fn();
    renderWithProviders(
      <>
        <DashboardLoadingState />
        <DashboardEmptyState onNavigateUpload={onNav} />
        <DashboardErrorState
          error="409 document_not_ready"
          onRetry={onRetry}
          onNavigateUpload={onNav}
        />
        <DashboardErrorState error="404 not found" />
        <DashboardDeletionPendingState />
        <ReliabilityBanner reliability="valid" warnings={[]} />
        <ReliabilityBanner
          reliability="unreliable"
          warnings={["Balance mismatch"]}
        />
        <ReliabilityBanner reliability="insufficient_data" warnings={[]} />
        <EvidenceFocusBanner sourceRow={0} />
        <EvidenceFocusBanner
          sourceRow={4}
          documentId="doc-1"
          isBalanceSheet={true}
          onClearFocus={onClear}
        />
        <EvidenceFocusBanner
          sourceRow={5}
          documentId="doc-1"
          isRowLoaded={true}
        />
        <EvidenceFocusBanner
          sourceRow={99}
          documentId="doc-1"
          isRowLoaded={false}
          offset={0}
          limit={50}
          total={10}
        />
        <BalanceSheetDashboardView
          metrics={[
            { key: "working_capital", value: 1000, status: "available" },
          ]}
          currency="USD"
        >
          <div>Child content</div>
        </BalanceSheetDashboardView>
      </>,
    );

    expect(screen.getByText("Document Still Processing")).toBeInTheDocument();
    expect(screen.getByText("Workspace Not Found")).toBeInTheDocument();
    expect(screen.getByText("Deletion In Progress")).toBeInTheDocument();
    expect(screen.getByText("Verified Analysis")).toBeInTheDocument();
    expect(screen.getByText("Balance mismatch")).toBeInTheDocument();
    expect(screen.getByText("Insufficient Data")).toBeInTheDocument();
    expect(screen.getByText("Child content")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss evidence focus" }));
    expect(onClear).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Retry Request" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders MetricCard, FinancialMetricsChart, FinancialSummaryMount, TransactionExplorer, and DashboardPage", () => {
    const onInspect = vi.fn();
    const onPageChange = vi.fn();
    const onNav = vi.fn();
    const FakeSummary = ({ onError }) => (
      <button type="button" onClick={() => onError(new Error("Summary boom"))}>
        Trigger Summary Error
      </button>
    );

    const { rerender } = renderWithProviders(
      <>
        <MetricCard metric={null} />
        <MetricCard
          metric={{
            key: "custom_metric",
            value: -250,
            status: "available",
            calculation_id: "calc-1",
            source_refs: [
              { document_id: "d1", sheet_name: "Sheet1", source_rows: [2, 3] },
            ],
          }}
          currency="USD"
          onInspectEvidence={onInspect}
        />
        <MetricCard
          metric={{
            key: "current_ratio",
            value: null,
            unit: "ratio",
            status: "unavailable",
            reason: "Zero liabilities",
          }}
        />
        <FinancialMetricsChart metrics={[]} />
        <FinancialMetricsChart
          documentType="balance_sheet"
          currency="USD"
          metrics={[
            { key: "working_capital", value: -500, status: "available" },
            { key: "current_ratio", value: 1.1, status: "available" },
            { key: "balance_difference", value: 25, status: "available" },
          ]}
        />
        <FinancialMetricsChart
          documentType="bank_statement"
          currency="USD"
          metrics={[
            { key: "total_credit", value: 2000, status: "available" },
            { key: "total_debit", value: 2500, status: "available" },
            { key: "net_cash_flow", value: -500, status: "available" },
          ]}
        />
        <FinancialSummaryMount
          workspaceId="ws-1"
          SummaryComponent={FakeSummary}
          onNavigateChat={() => onNav("assistant")}
        />
        <TransactionExplorer
          transactions={[
            {
              id: "t1",
              source_row: 2,
              document_id: "d1",
              date: "2026-01-01",
              description: "Rent",
              debit: 1000,
              credit: null,
              balance: 4000,
            },
          ]}
          total={100}
          offset={50}
          limit={50}
          currency="USD"
          highlightSourceRow={2}
          highlightDocumentId="d1"
          onPageChange={onPageChange}
        />
      </>,
    );

    // MetricCard evidence toggle
    fireEvent.click(screen.getByRole("button", { name: "Evidence (1)" }));
    expect(onInspect).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Sheet1")).toBeInTheDocument();

    // FinancialSummaryMount generate -> error -> retry
    fireEvent.click(screen.getByRole("button", { name: "Generate AI Summary" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Trigger Summary Error" }),
    );
    expect(
      screen.getByText(/AI summary generation failed: Summary boom/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry AI Summary" }));
    expect(
      screen.getByRole("button", { name: "Trigger Summary Error" }),
    ).toBeInTheDocument();

    // TransactionExplorer row keyboard selection + close + pagination
    const row = screen.getByRole("button", { name: /Rent/ });
    fireEvent.keyDown(row, { key: "Enter" });
    expect(screen.getByText("Transaction Audit Provenance")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close detail drawer" }));
    expect(
      screen.queryByText("Transaction Audit Provenance"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(onPageChange).toHaveBeenCalledWith(0);

    // DashboardPage empty state, balance sheet, and privacy mode
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <PreferencesContext.Provider value={makePrefs()}>
            <DashboardPage workspaceId={null} onNavigate={onNav} />
          </PreferencesContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("No Document Loaded")).toBeInTheDocument();

    // DashboardPage full bank_statement render + balance_sheet render
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <PreferencesContext.Provider value={makePrefs()}>
            <DashboardPage
              workspaceId="ws-1"
              analysis={{
                workspace_id: "ws-1",
                document_type: "bank_statement",
                currency: "USD",
                reliability: "valid",
                metrics: [
                  { key: "total_credit", value: 100, status: "available" },
                ],
                warnings: [],
              }}
              documentMetadata={{
                original_filename: "stmt.csv",
                document_type: "bank_statement",
                currency: "USD",
              }}
              transactions={[{ id: "t1", source_row: 2, document_id: "d1" }]}
              total={1}
              highlightSourceRow={2}
              highlightDocumentId="d1"
              onNavigate={onNav}
            />
          </PreferencesContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Financial Statement Dashboard"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Upload Document/i }));
    expect(onNav).toHaveBeenCalledWith("upload");
  });
});
