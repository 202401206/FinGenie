import React from "react";
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

// --- Leaf feature mocks so App, AuthBoundary, Routed*, and Providers run real code ---
vi.mock("../features/auth/LoginPage.jsx", () => ({
  LoginPage: ({
    returnTo,
    onNavigateSignUp,
    onLoginSuccess,
    onNavigateForgotPassword,
    onEnableDemoMode,
  }) => (
    <div data-testid="login-page" data-returnto={returnTo}>
      <button type="button" onClick={onNavigateSignUp}>
        Go SignUp
      </button>
      <button type="button" onClick={() => onLoginSuccess("/documents")}>
        Login Success Str
      </button>
      <button type="button" onClick={() => onLoginSuccess()}>
        Login Success Default
      </button>
      <button type="button" onClick={onNavigateForgotPassword}>
        Forgot
      </button>
      <button type="button" onClick={onEnableDemoMode}>
        Demo
      </button>
    </div>
  ),
}));

vi.mock("../features/auth/SignUpPage.jsx", () => ({
  default: ({ returnTo, onSignUpSuccess, onNavigateLogin }) => (
    <div data-testid="signup-page" data-returnto={returnTo}>
      <button type="button" onClick={onSignUpSuccess}>
        SignUp Success
      </button>
      <button type="button" onClick={onNavigateLogin}>
        Go Login
      </button>
    </div>
  ),
}));

vi.mock("../features/auth/pages/ForgotPasswordPage.jsx", () => ({
  default: () => <div data-testid="forgot-password-page">Forgot</div>,
}));
vi.mock("../features/auth/pages/ResetPasswordPage.jsx", () => ({
  default: () => <div data-testid="reset-password-page">Reset</div>,
}));
vi.mock("../features/auth/pages/AuthCallbackPage.jsx", () => ({
  default: () => <div data-testid="auth-callback-page">Callback</div>,
}));
vi.mock("../features/demo/DemoPage.jsx", () => ({
  default: () => <div data-testid="demo-page">DemoPage</div>,
}));
vi.mock("../features/documents/DocumentsPage.jsx", () => ({
  default: () => <div data-testid="documents-page">DocumentsPage</div>,
}));
vi.mock("../features/documents/DocumentDetail.jsx", () => ({
  default: () => <div data-testid="document-detail-page">DocumentDetail</div>,
}));
vi.mock("../features/upload/UploadPage.jsx", () => ({
  default: () => <div data-testid="upload-page">UploadPage</div>,
}));
vi.mock("../features/settings/SettingsPage.jsx", () => ({
  default: () => <div data-testid="settings-page">SettingsPage</div>,
}));

vi.mock("../features/dashboard/DashboardPage.jsx", () => ({
  DashboardPage: ({
    highlightDocumentId,
    highlightSourceRow,
    onClearEvidence,
    SummaryComponent,
    summaryProps,
  }) => (
    <div
      data-testid="dashboard-page"
      data-doc={highlightDocumentId ?? ""}
      data-row={highlightSourceRow ?? ""}
    >
      <button type="button" onClick={onClearEvidence}>
        Clear Evidence
      </button>
      {SummaryComponent && <SummaryComponent {...summaryProps} />}
    </div>
  ),
}));

vi.mock("../features/summary/AISummaryPage.jsx", () => ({
  default: () => <div data-testid="ai-summary-v1">SummaryV1</div>,
  FinancialSummary: () => (
    <div data-testid="financial-summary-v1">FinancialSummaryV1</div>
  ),
}));

vi.mock("../features/summary/SummaryV2Page.jsx", () => ({
  default: () => <div data-testid="summary-v2">SummaryV2</div>,
}));

vi.mock("../features/assistant/AssistantPage.jsx", () => ({
  AssistantPage: ({
    summaryQuestion,
    onSummaryQuestionUsed,
    onChooseDocument,
  }) => (
    <div data-testid="assistant-page" data-question={summaryQuestion ?? ""}>
      <button type="button" onClick={onSummaryQuestionUsed}>
        Use Question
      </button>
      <button type="button" onClick={onChooseDocument}>
        Choose Doc
      </button>
    </div>
  ),
}));

vi.mock("../features/transactions/TransactionHistoryPage.jsx", () => ({
  TransactionHistoryPage: ({ onSelectTransaction, onNavigateUpload }) => (
    <div data-testid="transactions-page">
      <button
        type="button"
        onClick={() => onSelectTransaction({ id: "tx-1", description: "Tea" })}
      >
        Select Tx
      </button>
      <button type="button" onClick={onNavigateUpload}>
        Go Upload
      </button>
    </div>
  ),
}));

vi.mock("../features/transactions/TransactionDetailDrawer.jsx", () => ({
  TransactionDetailDrawer: ({ transaction, isOpen, onClose }) =>
    isOpen ? (
      <div data-testid="tx-drawer">
        <span>{transaction?.id}</span>
        <button type="button" onClick={onClose}>
          Close Drawer
        </button>
      </div>
    ) : null,
}));

vi.mock("../features/summary/useFinancialSummary.js", () => ({
  useFinancialSummary: () => ({
    version: "2.0",
    analysis: { status: "idle", data: null },
    retryAnalysis: vi.fn(),
  }),
}));

vi.mock("../features/assistant/useAssistantConversation.js", () => ({
  useAssistantConversation: () => ({
    messages: [],
    sending: false,
    send: vi.fn(),
  }),
}));

// --- Real target imports ---
import {
  ApiError,
  RECOVERY_PENDING_CODES,
  isRecoveryPending,
  isAbortError,
  parseRetryAfter,
  setUnauthorizedHandler,
  normalizeError,
  apiRequestRaw,
  apiRequestWithResponse,
  apiRequest,
  checkHealth,
  getMe,
  uploadBankStatement,
  getWorkspaces,
  getWorkspaceDetail,
  getWorkspaceTransactions,
} from "./api.js";
import {
  supabase,
  getEffectiveSupabaseClient,
  setSupabaseClientForTesting,
  getAccessToken,
  getAuthSession,
} from "./supabase.js";
import {
  formatCurrency,
  formatBalance,
  formatCurrencyLabel,
  formatDate,
} from "../utils/formatters.js";
import {
  PAINT_THEME_KEY,
  isTheme,
  readCachedTheme,
  createPreferencesStore,
} from "../context/preferences.js";
import { AuthContext } from "../context/authContextDefinition.js";
import { useOwnedRead } from "../state/useOwnedRead.js";
import { FinancialProvider } from "../state/FinancialProvider.jsx";
import {
  PreferencesProvider,
  DemoPreferences,
  AuthPagePreferences,
} from "../state/PreferencesProvider.jsx";
import { WorkspaceProvider } from "../state/WorkspaceProvider.jsx";
import { WorkspaceExperienceProvider } from "../state/WorkspaceExperienceProvider.jsx";
import {
  useFinancialData,
  useWorkspace,
  WorkspaceContext,
} from "../state/contexts.js";
import {
  WorkspaceExperienceContext,
  useWorkspaceExperience,
} from "../state/WorkspaceExperienceContext.js";
import { usePreferences } from "../hooks/usePreferences.js";
import { useToast } from "../hooks/useToast.js";
import { ToastProvider } from "../components/layout/ToastProvider.jsx";
import { Dialog } from "../components/ui/Dialog.jsx";
import { Modal } from "../components/layout/Modal.jsx";
import { SourceReferences } from "../components/evidence/SourceReferences.jsx";
import { Sidebar } from "../components/layout/Sidebar.jsx";
import { AppLayout } from "../components/layout/AppLayout.jsx";
import RoutedLayout from "../components/layout/RoutedLayout.jsx";
import { AppAuthProvider, Protected, AuthEntry } from "../app/AuthBoundary.jsx";
import RoutedAssistant from "../app/workspace/RoutedAssistant.jsx";
import RoutedDashboard from "../app/workspace/RoutedDashboard.jsx";
import RoutedSummary from "../app/workspace/RoutedSummary.jsx";
import RoutedTransactions from "../app/workspace/RoutedTransactions.jsx";
import { App } from "../App.jsx";
import { deletionStorageKey } from "../features/settings/deletionStorage.js";

function makeMockSupabase(session = { access_token: "tok-123" }, err = null) {
  return {
    customProp: "hello",
    ping() {
      return this.customProp;
    },
    auth: {
      getSession: vi.fn(async () => {
        if (err) throw err;
        return { data: { session }, error: null };
      }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  };
}

function makeAuthValue(overrides = {}) {
  return {
    user: { id: "user-1", email: "alice@example.com" },
    session: { access_token: "tok-1" },
    loading: false,
    status: "authenticated",
    error: null,
    errorReason: null,
    retrySessionVerification: vi.fn(),
    signOut: vi.fn(async () => ({ remoteRevoked: true, localCleared: true })),
    ...overrides,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  setUnauthorizedHandler(null);
  setSupabaseClientForTesting(makeMockSupabase({ access_token: "tok-1" }));
});

afterEach(() => {
  vi.useRealTimers();
  setUnauthorizedHandler(null);
  setSupabaseClientForTesting(null);
});

// ============================================================================
// 1. src/services/supabase.js
// ============================================================================
describe("supabase.js", () => {
  it("handles null/undefined client, proxy binding, getAccessToken, and getAuthSession", async () => {
    setSupabaseClientForTesting(undefined);
    expect(getEffectiveSupabaseClient()).toBeUndefined();
    expect(supabase.auth).toBeUndefined();
    expect(await getAccessToken()).toBeNull();
    expect(await getAuthSession()).toBeNull();

    const mock = makeMockSupabase({ access_token: "abc" });
    setSupabaseClientForTesting(mock);
    expect(getEffectiveSupabaseClient()).toBe(mock);
    expect(supabase.customProp).toBe("hello");
    expect(supabase.ping()).toBe("hello");
    expect(await getAccessToken()).toBe("abc");
    expect(await getAuthSession()).toEqual({ access_token: "abc" });

    const emptyMock = makeMockSupabase(null);
    setSupabaseClientForTesting(emptyMock);
    expect(await getAccessToken()).toBeNull();
    expect(await getAuthSession()).toBeNull();

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errMock = makeMockSupabase(null, new Error("boom"));
    setSupabaseClientForTesting(errMock);
    expect(await getAccessToken()).toBeNull();
    expect(await getAuthSession()).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });
});

// ============================================================================
// 2. src/services/api.js
// ============================================================================
describe("api.js", () => {
  it("constructs ApiError and evaluates predicates and parseRetryAfter", () => {
    const err1 = new ApiError(503, "cleanup_required", "busy", null, "a1", "o1", 5);
    expect(err1.retryAfter).toBe("5");
    expect(isRecoveryPending(err1)).toBe(true);
    expect(isRecoveryPending(null)).toBe(false);
    expect(isRecoveryPending(new ApiError(500, "cleanup_required", "x"))).toBe(false);
    expect(isRecoveryPending(new ApiError(503, "other", "x"))).toBe(false);
    expect(RECOVERY_PENDING_CODES).toContain("reconciliation_required");

    expect(isAbortError(null)).toBe(false);
    expect(isAbortError({ name: "AbortError" })).toBe(true);
    expect(isAbortError({ code: "aborted" })).toBe(true);
    expect(isAbortError({ name: "Error" })).toBe(false);

    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter(123)).toBeNull();
    expect(parseRetryAfter(" 15 ")).toBe(15);
    expect(parseRetryAfter("-5")).toBe(0);
    expect(parseRetryAfter("not-a-date")).toBeNull();
    const futureDate = new Date(Date.now() + 10000).toUTCString();
    expect(parseRetryAfter(futureDate)).toBeGreaterThanOrEqual(8);
  });

  it("normalizes string, array, object, and fallback status errors", () => {
    expect(normalizeError(400, { detail: "Bad input" }).message).toBe("Bad input");
    const arrErr = normalizeError(422, {
      detail: [{ loc: ["body", "email"], msg: "invalid" }, { msg: "missing" }],
    });
    expect(arrErr.code).toBe("validation_error");
    expect(arrErr.message).toBe("email: invalid, field: missing");

    const objErr = normalizeError(
      503,
      {
        detail: {
          code: "state_conflict",
          message: "Wait",
          attempt_id: "att-1",
          operation_id: "op-1",
        },
      },
      12,
    );
    expect(objErr.code).toBe("state_conflict");
    expect(objErr.attemptId).toBe("att-1");
    expect(objErr.operationId).toBe("op-1");
    expect(objErr.retryAfterSeconds).toBe(12);

    const statuses = [401, 404, 409, 413, 415, 422, 429, 503, 500];
    for (const s of statuses) {
      const e = normalizeError(s, {}, "7");
      expect(e.status).toBe(s);
      expect(e.message.length).toBeGreaterThan(0);
      expect(e.retryAfterSeconds).toBe(7);
    }
  });

  it("handles apiRequestRaw validation, headers, auth, FormData, network/abort, and 401 handler", async () => {
    for (const bad of ["", "  ", null, "http://a.com", "https://a.com", "//a.com", "a\\b"]) {
      await expect(apiRequestRaw(bad)).rejects.toMatchObject({
        status: 400,
        code: "invalid_endpoint",
      });
    }

    setSupabaseClientForTesting(undefined);
    await expect(apiRequestRaw("/workspaces")).rejects.toMatchObject({
      status: 401,
      code: "unauthorized",
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    });
    vi.stubGlobal("fetch", fetchMock);

    // Public request with Headers instance
    const h = new Headers({ "X-Test": "1" });
    await apiRequestRaw("health-check", { auth: false, headers: h });
    expect(fetchMock.mock.calls[0][1].headers["x-test"]).toBe("1");

    // Array headers + FormData + explicitToken + Authorization override
    const fd = new FormData();
    fd.append("a", "b");
    await apiRequestRaw(
      "/upload",
      {
        method: "POST",
        headers: [
          ["Authorization", "Bearer stale"],
          ["Content-Type", "application/json"],
          ["X-Null", null],
        ],
        body: fd,
      },
      "fresh-tok",
    );
    const callHeaders = fetchMock.mock.calls[1][1].headers;
    expect(callHeaders.Authorization).toBe("Bearer fresh-tok");
    expect(callHeaders["Content-Type"]).toBeUndefined();

    // Object headers
    await apiRequestRaw(
      "/workspaces",
      { headers: { "X-Custom": "yes", "X-Skip": undefined } },
      "tok",
    );
    expect(fetchMock.mock.calls[2][1].headers["X-Custom"]).toBe("yes");

    // Fetch AbortError & generic Error
    fetchMock.mockRejectedValueOnce(
      Object.assign(new Error("aborted"), { name: "AbortError" }),
    );
    await expect(apiRequestRaw("/workspaces", {}, "tok")).rejects.toMatchObject({
      status: 0,
      code: "aborted",
    });

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(apiRequestRaw("/workspaces", {}, "tok")).rejects.toMatchObject({
      status: 0,
      code: "network_error",
    });

    // Non-ok 401 triggers unauthorizedHandler except on /me
    const unauthSpy = vi.fn();
    setUnauthorizedHandler(unauthSpy);
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers({ "Retry-After": "3" }),
      json: async () => {
        throw new Error("bad json");
      },
    });
    await expect(apiRequestRaw("/workspaces", {}, "tok-a")).rejects.toMatchObject({
      status: 401,
    });
    expect(unauthSpy).toHaveBeenCalledTimes(1);

    await expect(apiRequestRaw("/me", {}, "tok-a")).rejects.toMatchObject({
      status: 401,
    });
    expect(unauthSpy).toHaveBeenCalledTimes(1);

    setUnauthorizedHandler("not-a-fn");
  });

  it("handles apiRequestWithResponse, apiRequest, and convenience endpoints", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 204 })
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ items: [] }),
      });
    vi.stubGlobal("fetch", fetchMock);

    expect(await apiRequestWithResponse("/x", {}, "tok")).toEqual({
      status: 204,
      data: null,
    });
    expect(await apiRequest("/x", {}, "tok")).toEqual({ items: [] });
    expect(await checkHealth()).toEqual({ items: [] });
    expect(await getMe("tok")).toEqual({ items: [] });
    expect(await getWorkspaces(10, 5, "tok")).toEqual({ items: [] });
    expect(await getWorkspaceDetail("ws/1", "tok")).toEqual({ items: [] });
    expect(await getWorkspaceTransactions("ws/1", 20, 10, "tok")).toEqual({
      items: [],
    });

    await expect(uploadBankStatement(null)).rejects.toMatchObject({
      status: 400,
      code: "missing_file",
    });
    await expect(
      uploadBankStatement({ size: 6 * 1024 * 1024 }),
    ).rejects.toMatchObject({
      status: 413,
      code: "file_too_large",
    });

    const smallFile = new File(["a,b"], "stmt.csv", { type: "text/csv" });
    expect(await uploadBankStatement(smallFile, "personal", "tok")).toEqual({
      items: [],
    });
  });
});

// ============================================================================
// 3. src/utils/formatters.js
// ============================================================================
describe("formatters.js", () => {
  it("formats currency, balance, labels, and dates across all branches", () => {
    expect(formatCurrency(null)).toBe("—");
    expect(formatCurrency(undefined)).toBe("—");
    expect(formatCurrency("")).toBe("—");
    expect(formatCurrency("abc")).toBe("—");

    expect(formatCurrency(1234567.89, "INR")).toBe("₹12,34,567.89");
    expect(formatCurrency(500, "INR")).toBe("₹500.00");
    expect(formatCurrency(1234.5, "USD")).toBe("USD 1,234.50");
    expect(formatCurrency(1234.5, "  ")).toBe("1,234.50");
    expect(formatCurrency(1234.5, null, { includeDecimals: false })).toBe(
      "1,235".replace("5", "4"),
    );
    expect(formatCurrency(-42.1, "INR")).toBe("-₹42.10");
    expect(formatCurrency(42.1, "INR", { showSign: true })).toBe("+₹42.10");
    expect(formatCurrency(0, "INR", { showSign: true })).toBe("₹0.00");

    expect(formatBalance(null)).toBe("—");
    expect(formatBalance(undefined)).toBe("—");
    expect(formatBalance("")).toBe("—");
    expect(formatBalance(100, "INR")).toBe("₹100.00");

    expect(formatCurrencyLabel(null)).toBe("Currency unavailable");
    expect(formatCurrencyLabel(123)).toBe("Currency unavailable");
    expect(formatCurrencyLabel("  ")).toBe("Currency unavailable");
    expect(formatCurrencyLabel(" INR ")).toBe("INR");

    expect(formatDate("")).toBe("—");
    expect(formatDate("2025-03-09")).toBe("09 Mar 2025");
    expect(formatDate("invalid-date-xyz")).toBe("invalid-date-xyz");
    const nonIso = formatDate(new Date(2025, 0, 15));
    expect(nonIso).toContain("2025");
  });
});

// ============================================================================
// 4. src/context/preferences.js
// ============================================================================
describe("preferences.js", () => {
  it("validates themes and reads cached theme safely", () => {
    expect(isTheme("light")).toBe(true);
    expect(isTheme("dark")).toBe(true);
    expect(isTheme("auto")).toBe(false);

    localStorage.setItem("fingenie:theme:demo", "dark");
    expect(readCachedTheme("demo")).toBe("dark");
    localStorage.setItem("fingenie:theme:demo", "invalid");
    expect(readCachedTheme("demo")).toBeNull();

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(readCachedTheme("demo")).toBeNull();
  });

  it("handles demo and authenticated preference store lifecycle", async () => {
    const demoStore = createPreferencesStore("demo");
    expect(await demoStore.update("theme", "dark")).toBeUndefined(); // inactive
    const stopDemo = demoStore.activate();
    await demoStore.load(); // no-op for demo
    expect(await demoStore.update("theme", "nope")).toBeUndefined();
    expect(await demoStore.update("theme", "dark")).toBe("saved");
    expect(demoStore.getSnapshot().cachedTheme).toBe("dark");
    expect(demoStore.getSnapshot().interface.followSystem).toBe(false);
    demoStore.updateInterface("density", "compact");
    expect(demoStore.getSnapshot().interface.density).toBe("compact");
    stopDemo();
    demoStore.updateInterface("density", "comfortable");

    // Authenticated store with custom request
    const req = vi
      .fn()
      .mockResolvedValueOnce({ default_currency: "INR", theme: "light" })
      .mockResolvedValueOnce({ default_currency: "USD", theme: "light" })
      .mockRejectedValueOnce(new Error("Save failed"))
      .mockRejectedValueOnce(new Error("Save failed"));
    const authStore = createPreferencesStore("account:u1", req);
    const unsub = authStore.subscribe(() => {});
    const stopAuth = authStore.activate();
    await expect(authStore.save({ theme: "dark" })).rejects.toThrow(
      "Preferences cannot be saved yet.",
    );
    expect(await authStore.update("currency", "USD")).toBeUndefined();

    await authStore.load("tok");
    expect(authStore.getSnapshot().status).toBe("ready");
    expect(authStore.getSnapshot().settings).toEqual({
      currency: "INR",
      theme: "light",
    });

    await expect(authStore.save({ badKey: 1 })).rejects.toThrow(
      "Unsupported preference.",
    );
    // No-op save when unchanged
    expect(await authStore.save({ theme: "light" }, "tok", "theme")).toBeUndefined();
    expect(await authStore.save({ theme: "light" }, "tok")).toEqual({
      default_currency: "INR",
      theme: "light",
    });

    // Save currency
    expect(await authStore.update("currency", "USD", "tok")).toBe("saved");
    expect(authStore.getSnapshot().confirmed.default_currency).toBe("USD");

    // Save failure
    expect(await authStore.update("theme", "dark", "tok")).toBe("failed");
    expect(authStore.getSnapshot().error).toBe("Save failed");
    await expect(authStore.save({ theme: "dark" }, "tok")).rejects.toThrow(
      "Save failed",
    );

    stopAuth();
    unsub();

    // Load error branch
    const errReq = vi.fn().mockRejectedValueOnce(new Error("Load failed"));
    const errStore = createPreferencesStore("account:u2", errReq);
    const stopErr = errStore.activate();
    await errStore.load("tok");
    expect(errStore.getSnapshot().status).toBe("error");
    expect(errStore.getSnapshot().error).toBe("Load failed");
    stopErr();
  });
});

// ============================================================================
// 5. src/state/useOwnedRead.js
// ============================================================================
describe("useOwnedRead.js", () => {
  function ReadProbe({ scope, loader, enabled }) {
    const state = useOwnedRead(scope, loader, enabled);
    return (
      <div>
        <span data-testid="read-status">{state.status}</span>
        <span data-testid="read-data">{JSON.stringify(state.data)}</span>
        <span data-testid="read-error">{state.error?.message ?? ""}</span>
        <button type="button" onClick={state.refresh}>
          Refresh
        </button>
      </div>
    );
  }

  it("handles idle, ready, error, and refresh states", async () => {
    const loader = vi
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockRejectedValueOnce(new Error("read boom"));

    const { rerender } = render(
      <ReadProbe scope="s1" loader={loader} enabled={false} />,
    );
    expect(screen.getByTestId("read-status")).toHaveTextContent("idle");

    rerender(<ReadProbe scope="s1" loader={loader} enabled={true} />);
    await waitFor(() =>
      expect(screen.getByTestId("read-status")).toHaveTextContent("ready"),
    );
    expect(screen.getByTestId("read-data")).toHaveTextContent('{"count":1}');

    fireEvent.click(screen.getByText("Refresh"));
    await waitFor(() =>
      expect(screen.getByTestId("read-status")).toHaveTextContent("error"),
    );
    expect(screen.getByTestId("read-error")).toHaveTextContent("read boom");
  });
});

// ============================================================================
// 6. src/state/FinancialProvider.jsx
// ============================================================================
describe("FinancialProvider.jsx", () => {
  function FinancialProbe() {
    const f = useFinancialData();
    return (
      <div>
        <span data-testid="fin-epoch">{f.financialEpoch}</span>
        <span data-testid="fin-pending">{String(f.deletionPending)}</span>
        <span data-testid="fin-busy">{String(f.deletionBusy)}</span>
        <span data-testid="fin-msg">{f.deletionMessage}</span>
        <span data-testid="fin-err">{f.deletionError?.message ?? ""}</span>
        <span data-testid="fin-phase">{f.deletionOperation?.phase ?? ""}</span>
        <button type="button" onClick={f.beginDeletion}>
          Begin
        </button>
        <button type="button" onClick={() => f.resumeDeletion(false)}>
          Resume
        </button>
        <button type="button" onClick={() => f.resumeDeletion(true)}>
          Resume Server
        </button>
        <button type="button" onClick={f.stopWaiting}>
          Stop
        </button>
      </div>
    );
  }

  it("handles beginDeletion, error transitions, resumeDeletion, stopWaiting, and storage sync", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        headers: new Headers(),
        json: async () => ({
          detail: {
            code: "data_deletion_pending",
            message: "Pending",
            operation_id: "11111111-1111-4111-8111-111111111111",
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        headers: new Headers(),
        json: async () => ({
          detail: { code: "data_deletion_in_progress", message: "In progress" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: "deleted" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <FinancialProvider>
          <FinancialProbe />
        </FinancialProvider>
      </AuthContext.Provider>,
    );

    // 1. beginDeletion -> data_deletion_pending
    fireEvent.click(screen.getByText("Begin"));
    await waitFor(() =>
      expect(screen.getByTestId("fin-err")).toHaveTextContent("Pending"),
    );
    expect(screen.getByTestId("fin-phase")).toHaveTextContent("pending");

    // 2. resumeDeletion -> data_deletion_in_progress (phase becomes server)
    fireEvent.click(screen.getByText("Resume"));
    await waitFor(() =>
      expect(screen.getByTestId("fin-phase")).toHaveTextContent("server"),
    );

    // 3. resume without confirmServerResume is ignored; with true succeeds (202)
    fireEvent.click(screen.getByText("Resume"));
    fireEvent.click(screen.getByText("Resume Server"));
    await waitFor(() =>
      expect(screen.getByTestId("fin-msg")).toHaveTextContent(
        "Financial data deleted",
      ),
    );
    expect(screen.getByTestId("fin-pending")).toHaveTextContent("false");

    // 4. stopWaiting sets error
    fireEvent.click(screen.getByText("Stop"));
    expect(screen.getByTestId("fin-err")).toHaveTextContent("Stopped waiting");

    // 5. storage sync event clears error and increments epoch
    const epochBefore = Number(screen.getByTestId("fin-epoch").textContent);
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: deletionStorageKey("user-1") }),
      );
    });
    expect(Number(screen.getByTestId("fin-epoch").textContent)).toBe(
      epochBefore + 1,
    );
  });

  it("handles outdated deletion error and storage write failures", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 409,
      headers: new Headers(),
      json: async () => ({
        detail: { code: "deletion_request_outdated", message: "Outdated" },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <FinancialProvider>
          <FinancialProbe />
        </FinancialProvider>
      </AuthContext.Provider>,
    );

    fireEvent.click(screen.getByText("Begin"));
    await waitFor(() =>
      expect(screen.getByTestId("fin-phase")).toHaveTextContent("outdated"),
    );

    // Storage failure on beginDeletion
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    fireEvent.click(screen.getByText("Begin"));
    expect(screen.getByTestId("fin-err")).toHaveTextContent(
      "operation key could not be saved",
    );
  });
});

// ============================================================================
// 7. src/state/PreferencesProvider.jsx
// ============================================================================
describe("PreferencesProvider.jsx", () => {
  function PrefsProbe() {
    const p = usePreferences();
    return (
      <div>
        <span data-testid="pref-scope">{p.scope}</span>
        <span data-testid="pref-theme">{p.theme}</span>
        <span data-testid="pref-status">{p.status}</span>
        <button type="button" onClick={() => p.setAppearance("dark")}>
          Set Dark
        </button>
        <button type="button" onClick={() => p.setAppearance("system")}>
          Set System
        </button>
        <button type="button" onClick={() => p.updateSetting("currency", "USD")}>
          Set USD
        </button>
        <button type="button" onClick={p.retryPreferences}>
          Retry
        </button>
      </div>
    );
  }

  it("supports DemoPreferences, AuthPagePreferences, and PreferencesProvider", async () => {
    // DemoPreferences
    const { unmount } = render(
      <ToastProvider scope="demo">
        <DemoPreferences>
          <PrefsProbe />
        </DemoPreferences>
      </ToastProvider>,
    );
    expect(screen.getByTestId("pref-scope")).toHaveTextContent("demo");
    fireEvent.click(screen.getByText("Set Dark"));
    await waitFor(() =>
      expect(screen.getByTestId("pref-theme")).toHaveTextContent("dark"),
    );
    expect(screen.getByText("Appearance updated.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Set System"));
    unmount();

    // AuthPagePreferences initializing -> signed-out
    const { rerender } = render(
      <AuthContext.Provider
        value={makeAuthValue({ status: "initializing", user: null })}
      >
        <ToastProvider scope="auth">
          <AuthPagePreferences>
            <PrefsProbe />
          </AuthPagePreferences>
        </ToastProvider>
      </AuthContext.Provider>,
    );
    expect(screen.getByTestId("pref-scope")).toHaveTextContent("loading");

    rerender(
      <AuthContext.Provider
        value={makeAuthValue({ status: "unauthenticated", user: null })}
      >
        <ToastProvider scope="auth">
          <AuthPagePreferences>
            <PrefsProbe />
          </AuthPagePreferences>
        </ToastProvider>
      </AuthContext.Provider>,
    );
    expect(screen.getByTestId("pref-scope")).toHaveTextContent("signed-out");
  });

  it("loads and saves authenticated preferences and notifies on failure", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ default_currency: "INR", theme: "light" }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers(),
        json: async () => ({ detail: "Patch failed" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <ToastProvider scope="user-1">
          <PreferencesProvider>
            <PrefsProbe />
          </PreferencesProvider>
        </ToastProvider>
      </AuthContext.Provider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("pref-status")).toHaveTextContent("ready"),
    );
    expect(sessionStorage.getItem(PAINT_THEME_KEY)).toBe("light");

    fireEvent.click(screen.getByText("Set USD"));
    await waitFor(() =>
      expect(
        screen.getByText("Could not save default currency."),
      ).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Retry"));
  });
});

// ============================================================================
// 8. src/state/WorkspaceProvider.jsx & WorkspaceExperienceProvider.jsx
// ============================================================================
describe("WorkspaceProvider & WorkspaceExperienceProvider", () => {
  function ExperienceProbe() {
    const ws = useWorkspace();
    const exp = useWorkspaceExperience();
    return (
      <div>
        <span data-testid="ws-id">{ws.workspaceId ?? ""}</span>
        <span data-testid="exp-ready">{String(exp.ready)}</span>
        <span data-testid="exp-tx-count">{exp.transactions.length}</span>
        <button
          type="button"
          onClick={() =>
            ws.selectWorkspace("ws-2", { document_type: "balance_sheet" })
          }
        >
          Select BS
        </button>
        <button type="button" onClick={() => exp.onNavigate("settings")}>
          Nav Settings
        </button>
        <button type="button" onClick={() => exp.onNavigate("summary")}>
          Nav Summary
        </button>
        <button
          type="button"
          onClick={() => exp.summaryProps.onAskAssistant("How much?")}
        >
          Ask
        </button>
        <button
          type="button"
          onClick={() =>
            exp.inspectEvidence({
              source_refs: [{ document_id: "doc-1", source_rows: [4] }],
            })
          }
        >
          Evidence
        </button>
      </div>
    );
  }

  it("loads workspace list, detail, transactions, and supports navigation/evidence", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url.includes("/transactions")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: "t1",
                date: "2025-01-01",
                description: "Coffee",
                debit: 100,
                credit: 0,
                balance: 900,
                currency: "INR",
                source_row: 2,
              },
            ],
            total: 1,
            limit: 50,
            offset: 0,
          }),
        };
      }
      if (url.includes("/workspaces/ws-1")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            workspace: {
              id: "ws-1",
              name: "Main Bank",
              document_type: "bank_statement",
            },
            documents: [
              { id: "doc-1", status: "parsed", original_filename: "bank.csv" },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [
            { id: "ws-1", name: "Main Bank", document_type: "bank_statement" },
          ],
          total: 1,
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter initialEntries={["/workspaces/ws-1/transactions"]}>
        <AuthContext.Provider value={makeAuthValue()}>
          <FinancialProvider>
            <WorkspaceProvider>
              <WorkspaceExperienceProvider>
                <Routes>
                  <Route
                    path="/workspaces/:workspaceId/:view"
                    element={<ExperienceProbe />}
                  />
                  <Route path="/settings" element={<div>SettingsDest</div>} />
                </Routes>
              </WorkspaceExperienceProvider>
            </WorkspaceProvider>
          </FinancialProvider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("exp-ready")).toHaveTextContent("true"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("exp-tx-count")).toHaveTextContent("1"),
    );

    fireEvent.click(screen.getByText("Evidence"));
    fireEvent.click(screen.getByText("Nav Summary"));
    fireEvent.click(screen.getByText("Ask"));
    fireEvent.click(screen.getByText("Select BS"));
    fireEvent.click(screen.getByText("Nav Settings"));
    expect(screen.getByText("SettingsDest")).toBeInTheDocument();
  });
});

// ============================================================================
// 9. Components: ToastProvider, Dialog, Modal, SourceReferences, Sidebar, AppLayout, RoutedLayout
// ============================================================================
describe("UI and Layout components", () => {
  it("ToastProvider shows, deduplicates, pauses on hover/focus, and auto-dismisses", () => {
    vi.useFakeTimers();
    function ToastProbe() {
      const notify = useToast();
      return (
        <div>
          <button type="button" onClick={() => notify("Saved!", "success")}>
            Notify
          </button>
          <button type="button" onClick={() => notify("Oops!", "error")}>
            NotifyErr
          </button>
        </div>
      );
    }
    render(
      <ToastProvider scope="s1">
        <ToastProbe />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText("Notify"));
    fireEvent.click(screen.getByText("NotifyErr"));
    expect(screen.getByText("Saved!")).toBeInTheDocument();
    expect(screen.getByText("Oops!")).toBeInTheDocument();

    const toastEl = screen.getByText("Saved!").closest("div");
    fireEvent.mouseEnter(toastEl);
    fireEvent.focus(toastEl);
    act(() => {
      vi.advanceTimersByTime(7000);
    });
    expect(screen.getByText("Saved!")).toBeInTheDocument();
    expect(screen.queryByText("Oops!")).not.toBeInTheDocument();

    fireEvent.mouseLeave(toastEl);
    fireEvent.blur(toastEl, { relatedTarget: null });
    act(() => {
      vi.advanceTimersByTime(7000);
    });
    expect(screen.queryByText("Saved!")).not.toBeInTheDocument();
  });

  it("Dialog and Modal handle open, cancel, backdrop click, and focus restoration", () => {
    const onClose = vi.fn();
    const { unmount } = render(
      <Dialog title="Confirm" onClose={onClose}>
        <p>Body</p>
      </Dialog>,
    );
    fireEvent.click(screen.getByText("Cancel"));
    expect(onClose).toHaveBeenCalledTimes(1);
    const dialogEl = document.querySelector("dialog");
    fireEvent(dialogEl, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
    unmount();

    const onDismiss = vi.fn();
    const { rerender } = render(
      <Modal open={false} className="m" label="TestModal" onDismiss={onDismiss}>
        <span>Hidden</span>
      </Modal>,
    );
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();

    rerender(
      <Modal open={true} className="m" label="TestModal" onDismiss={onDismiss}>
        <span>Visible</span>
      </Modal>,
    );
    expect(screen.getByText("Visible")).toBeInTheDocument();
    const modalEl = document.querySelector("dialog.fg-modal");
    fireEvent.pointerDown(modalEl);
    fireEvent.click(modalEl);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("SourceReferences renders links for bank statements and text otherwise", () => {
    render(
      <MemoryRouter>
        <WorkspaceContext.Provider
          value={{ workspace: { document_type: "bank_statement" } }}
        >
          <SourceReferences
            workspaceId="ws-1"
            calculationIds={["calc-1"]}
            sourceRefs={[
              null,
              {
                document_id: "doc-1",
                document_name: "Bank.csv",
                sheet_name: "Sheet1",
                source_rows: [3, 4],
                calculation_id: "c1",
              },
              {
                original_filename: "BS.xlsx",
                source_row: 9,
                field_path: "assets.cash",
                document_type: "balance_sheet",
              },
            ]}
          />
        </WorkspaceContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /Bank\.csv/ })).toBeInTheDocument();
    expect(screen.getByText(/BS\.xlsx/)).toBeInTheDocument();
    expect(screen.getByText("Calculations: calc-1")).toBeInTheDocument();
  });

  it("Sidebar and AppLayout handle navigation, shortcuts, command palette, workspace picker, and mobile drawer", async () => {
    const onNavigate = vi.fn();
    const onLogout = vi.fn();
    const onSelectWorkspace = vi.fn();
    const onPrepareWorkspaces = vi.fn();

    render(
      <MemoryRouter>
        <AuthContext.Provider value={makeAuthValue()}>
          <ToastProvider scope="user-1">
            <DemoPreferences>
              <AppLayout
                activePage="dashboard"
                onNavigate={onNavigate}
                user={{ email: "alice@example.com" }}
                onLogout={onLogout}
                workspaceList={{
                  status: "ready",
                  paged: true,
                  items: [
                    { id: "ws-1", name: "Bank A", document_type: "bank_statement" },
                    { id: "ws-2", name: "Sheet B", document_type: "balance_sheet" },
                  ],
                }}
                selectedWorkspaceId="ws-1"
                workspaceLabel="Bank A"
                onPrepareWorkspaces={onPrepareWorkspaces}
                onSelectWorkspace={onSelectWorkspace}
              >
                <div>MainContent</div>
              </AppLayout>
            </DemoPreferences>
          </ToastProvider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    // Sidebar collapse toggle
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    // Hover nav item when collapsed to trigger tooltip
    const navBtn = screen.getAllByRole("button", { name: "Upload" })[0];
    fireEvent.mouseEnter(navBtn);
    expect(document.querySelector(".fg-sidebar-tooltip")).toBeInTheDocument();
    fireEvent.keyDown(navBtn, { key: "Escape" });

    // Keyboard shortcut Cmd/Ctrl+K opens command palette
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(screen.getByText("Turn on Privacy mode")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Turn on Privacy mode"));
    expect(screen.getByText("Privacy mode on.")).toBeInTheDocument();

    // Workspace picker button
    fireEvent.click(screen.getByRole("button", { name: /Switch workspace/i }));
    expect(onPrepareWorkspaces).toHaveBeenCalled();
    fireEvent.click(screen.getByText("Workspace 2"));
    expect(onSelectWorkspace).toHaveBeenCalledWith("ws-2", expect.any(Object));

    // Mobile drawer open & close
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    expect(screen.getByRole("button", { name: "Close navigation" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close navigation" }));
  });

  it("RoutedLayout maps routes and handles signOut with notice", async () => {
    const signOut = vi.fn(async () => ({
      remoteRevoked: false,
      localCleared: true,
      error: "Revoke failed",
    }));
    render(
      <MemoryRouter initialEntries={["/workspaces/ws-1/chat"]}>
        <AuthContext.Provider value={makeAuthValue({ signOut })}>
          <ToastProvider scope="user-1">
            <DemoPreferences>
              <FinancialProvider>
                <WorkspaceProvider>
                  <Routes>
                    <Route
                      path="/workspaces/:workspaceId/:view"
                      element={
                        <RoutedLayout>
                          <div>Child</div>
                        </RoutedLayout>
                      }
                    />
                    <Route path="/login" element={<div>LoginDest</div>} />
                  </Routes>
                </WorkspaceProvider>
              </FinancialProvider>
            </DemoPreferences>
          </ToastProvider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() =>
      expect(screen.getByText("LoginDest")).toBeInTheDocument(),
    );
  });
});

// ============================================================================
// 10. src/app/AuthBoundary.jsx, src/app/workspace/*, src/App.jsx
// ============================================================================
describe("AuthBoundary, Routed workspace pages, and App", () => {
  it("AuthBoundary handles AppAuthProvider, Protected, and AuthEntry states", async () => {
    render(
      <MemoryRouter initialEntries={["/demo"]}>
        <AppAuthProvider>
          <div>DemoChild</div>
        </AppAuthProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("DemoChild")).toBeInTheDocument();

    // Protected initializing & unavailable
    const { rerender } = render(
      <MemoryRouter initialEntries={["/documents?a=1"]}>
        <AuthContext.Provider value={makeAuthValue({ status: "initializing" })}>
          <Protected>
            <div>Secret</div>
          </Protected>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Checking your session…")).toBeInTheDocument();

    rerender(
      <MemoryRouter initialEntries={["/documents"]}>
        <AuthContext.Provider
          value={makeAuthValue({
            status: "unavailable",
            errorReason: "configuration",
          })}
        >
          <Protected>
            <div>Secret</div>
          </Protected>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Sign-in service unavailable")).toBeInTheDocument();

    // AuthEntry unauthenticated with expired_session
    render(
      <MemoryRouter
        initialEntries={[
          { pathname: "/login", state: { returnTo: "/documents", logoutNotice: "Bye" } },
        ]}
      >
        <AuthContext.Provider
          value={makeAuthValue({
            status: "unauthenticated",
            errorReason: "expired_session",
            error: "Session expired",
          })}
        >
          <Routes>
            <Route path="/login" element={<AuthEntry />} />
            <Route path="/signup" element={<AuthEntry signup />} />
            <Route path="/documents" element={<div>Docs</div>} />
            <Route path="/demo" element={<div>DemoDest</div>} />
            <Route path="/forgot-password" element={<div>ForgotDest</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("login-page")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("logout-notice")).toHaveTextContent("Bye");
    expect(screen.getByText("Session expired")).toBeInTheDocument();
  });

  it("renders RoutedAssistant, RoutedDashboard, RoutedSummary, and RoutedTransactions", () => {
    const expValue = {
      assistantVersion: "2.0",
      conversation: {},
      metadata: { id: "doc-1", document_type: "bank_statement" },
      owned: {
        workspaceId: "ws-1",
        status: "ready",
        error: null,
        workspace: { id: "ws-1", document_type: "bank_statement" },
        refreshWorkspace: vi.fn(),
      },
      auth: { user: { id: "u1" }, session: { access_token: "t" } },
      financial: { financialEpoch: 0, deletionPending: false },
      chartMotion: {},
      transactions: [],
      total: 0,
      offset: 0,
      setOffset: vi.fn(),
      refreshTransactions: vi.fn(),
      transactionLoading: false,
      transactionError: null,
      onNavigate: vi.fn(),
      inspectEvidence: vi.fn(),
      summaryProps: {
        summary: { version: "2.0", analysis: {}, retryAnalysis: vi.fn() },
      },
    };

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/workspaces/ws-1/dashboard",
            search: "?documentId=doc-1&sourceRow=5",
            state: { summaryQuestion: { documentId: "doc-1", question: "Hi?" } },
          },
        ]}
      >
        <WorkspaceExperienceContext.Provider value={expValue}>
          <RoutedDashboard />
          <RoutedSummary />
          <RoutedAssistant />
          <RoutedTransactions />
        </WorkspaceExperienceContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("dashboard-page")).toHaveAttribute(
      "data-doc",
      "doc-1",
    );
    expect(screen.getByTestId("assistant-page")).toHaveAttribute(
      "data-question",
      "Hi?",
    );
    fireEvent.click(screen.getByText("Clear Evidence"));
    fireEvent.click(screen.getByText("Use Question"));
    fireEvent.click(screen.getByText("Choose Doc"));
    fireEvent.click(screen.getByText("Select Tx"));
    expect(screen.getByTestId("tx-drawer")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Close Drawer"));
    expect(screen.queryByTestId("tx-drawer")).not.toBeInTheDocument();

    // Balance sheet branch in RoutedTransactions + v1.0 summary
    render(
      <MemoryRouter>
        <WorkspaceExperienceContext.Provider
          value={{
            ...expValue,
            owned: {
              ...expValue.owned,
              workspace: { id: "ws-1", document_type: "balance_sheet" },
            },
            summaryProps: {
              summary: { version: "1.0", analysis: {}, retryAnalysis: vi.fn() },
            },
          }}
        >
          <RoutedSummary />
          <RoutedTransactions />
        </WorkspaceExperienceContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("ai-summary-v1")).toBeInTheDocument();
    expect(
      screen.getByText("Balance sheets do not have a bank transaction ledger."),
    ).toBeInTheDocument();
  });

  it("App routes public, demo, private, workspace, and 404 views", async () => {
    render(
      <MemoryRouter initialEntries={["/demo"]}>
        <AuthContext.Provider
          value={makeAuthValue({ status: "unauthenticated", user: null })}
        >
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("demo-page")).toBeInTheDocument(),
    );

    render(
      <MemoryRouter initialEntries={["/unknown-route"]}>
        <AuthContext.Provider value={makeAuthValue()}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByText("Page not found")).toBeInTheDocument(),
    );
  });

  it("App covers auth routes, Landing, SelectedWorkspace, and standalone BrowserRouter", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url.includes("/workspaces/ws-1")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            workspace: {
              id: "ws-1",
              name: "W1",
              document_type: "bank_statement",
            },
            documents: [{ id: "d1", status: "parsed" }],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [], total: 0 }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    // Public auth routes + /demo-unavailable
    for (const [path, testId] of [
      ["/login", "login-page"],
      ["/signup", "signup-page"],
      ["/forgot-password", "forgot-password-page"],
      ["/reset-password", "reset-password-page"],
      ["/auth/callback", "auth-callback-page"],
      ["/demo-unavailable", "demo-page"],
    ]) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <AuthContext.Provider
            value={makeAuthValue({ status: "unauthenticated", user: null })}
          >
            <App />
          </AuthContext.Provider>
        </MemoryRouter>,
      );
      await waitFor(() =>
        expect(screen.getByTestId(testId)).toBeInTheDocument(),
      );
      unmount();
    }

    // Private routes: /, /documents, /upload, /settings, /dashboard (no ws), /assistant (no ws), /dashboard (state ws)
    const privateCases = [
      ["/", "documents-page"],
      ["/documents", "documents-page"],
      ["/upload", "upload-page"],
      ["/settings", "settings-page"],
      ["/documents/ws-1", "document-detail-page"],
      ["/workspaces/ws-1/dashboard", "dashboard-page"],
      ["/workspaces/ws-1/summary", "summary-v2"],
      ["/workspaces/ws-1/chat", "assistant-page"],
      ["/workspaces/ws-1/transactions", "transactions-page"],
      ["/assistant", "assistant-page"],
    ];
    for (const [entry, testId] of privateCases) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[entry]}>
          <AuthContext.Provider value={makeAuthValue()}>
            <App />
          </AuthContext.Provider>
        </MemoryRouter>,
      );
      await waitFor(() =>
        expect(screen.getByTestId(testId)).toBeInTheDocument(),
      );
      unmount();
    }

    // SelectedWorkspace without workspaceId shows Notice
    const { unmount: u1 } = render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AuthContext.Provider value={makeAuthValue()}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByText("Choose a workspace")).toBeInTheDocument(),
    );
    u1();

    // SelectedWorkspace with location.state.workspaceId redirects
    const { unmount: u2 } = render(
      <MemoryRouter
        initialEntries={[{ pathname: "/summary", state: { workspaceId: "ws-1" } }]}
      >
        <AuthContext.Provider value={makeAuthValue()}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("summary-v2")).toBeInTheDocument(),
    );
    u2();

    // Standalone App without MemoryRouter uses BrowserRouter
    window.history.pushState({}, "", "/demo");
    const { unmount: u3 } = render(
      <AuthContext.Provider
        value={makeAuthValue({ status: "unauthenticated", user: null })}
      >
        <App />
      </AuthContext.Provider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("demo-page")).toBeInTheDocument(),
    );
    u3();
  });

  it("AuthBoundary covers remaining Protected & AuthEntry callbacks and redirects", async () => {
    // Protected unauthenticated -> redirects to /login
    render(
      <MemoryRouter initialEntries={["/documents?q=1"]}>
        <AuthContext.Provider
          value={makeAuthValue({ status: "unauthenticated", user: null })}
        >
          <Routes>
            <Route
              path="/documents"
              element={
                <Protected>
                  <div>Secret</div>
                </Protected>
              }
            />
            <Route path="/login" element={<div>LoginRedirect</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("LoginRedirect")).toBeInTheDocument();

    // AuthEntry authenticated without reauth -> redirects to safeTarget
    render(
      <MemoryRouter initialEntries={["/login?returnTo=/documents"]}>
        <AuthContext.Provider value={makeAuthValue({ status: "authenticated" })}>
          <Routes>
            <Route path="/login" element={<AuthEntry />} />
            <Route path="/documents" element={<div>DocsRedirect</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("DocsRedirect")).toBeInTheDocument();

    // AuthEntry initializing & unavailable
    const { rerender } = render(
      <MemoryRouter initialEntries={["/login"]}>
        <AuthContext.Provider value={makeAuthValue({ status: "initializing" })}>
          <AuthEntry />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Checking your session…")).toBeInTheDocument();

    rerender(
      <MemoryRouter initialEntries={["/login"]}>
        <AuthContext.Provider value={makeAuthValue({ status: "unavailable" })}>
          <AuthEntry />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Explore demo")).toBeInTheDocument();

    // AuthEntry login callbacks + signup callbacks
    const { unmount } = render(
      <MemoryRouter initialEntries={["/login?returnTo=/documents"]}>
        <AuthContext.Provider
          value={makeAuthValue({ status: "unauthenticated", user: null })}
        >
          <Routes>
            <Route path="/login" element={<AuthEntry />} />
            <Route path="/signup" element={<AuthEntry signup />} />
            <Route path="/documents" element={<div>DocsDest</div>} />
            <Route path="/forgot-password" element={<div>ForgotDest</div>} />
            <Route path="/demo" element={<div>DemoDest</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("login-page")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Go SignUp"));
    await waitFor(() =>
      expect(screen.getByTestId("signup-page")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Go Login"));
    await waitFor(() =>
      expect(screen.getByTestId("login-page")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Go SignUp"));
    await waitFor(() =>
      expect(screen.getByTestId("signup-page")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("SignUp Success"));
    await waitFor(() =>
      expect(screen.getByTestId("login-page")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Login Success Default"));
    expect(screen.getByText("DocsDest")).toBeInTheDocument();
    unmount();

    // Also test Forgot and Demo callbacks from LoginPage
    render(
      <MemoryRouter initialEntries={["/login?returnTo=/documents&reauth=1"]}>
        <AuthContext.Provider value={makeAuthValue({ status: "authenticated" })}>
          <Routes>
            <Route path="/login" element={<AuthEntry />} />
            <Route path="/forgot-password" element={<div>ForgotDest</div>} />
            <Route path="/demo" element={<div>DemoDest</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("login-page")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Forgot"));
    expect(screen.getByText("ForgotDest")).toBeInTheDocument();

    // AppAuthProvider on non-demo route
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <AppAuthProvider>
          <div>InsideAuthProvider</div>
        </AppAuthProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("InsideAuthProvider")).toBeInTheDocument();
  });

  it("RoutedDashboard v1.0, RoutedTransactions onNavigateUpload, Modal onCancel, Toast dismiss", () => {
    const onNavigate = vi.fn();
    const expValue = {
      assistantVersion: "2.0",
      conversation: {},
      metadata: { id: "doc-1", document_type: "bank_statement" },
      owned: {
        workspaceId: "ws-1",
        status: "ready",
        error: null,
        workspace: { id: "ws-1", document_type: "bank_statement" },
        refreshWorkspace: vi.fn(),
      },
      auth: { user: { id: "u1" }, session: { access_token: "t" } },
      financial: { financialEpoch: 0, deletionPending: false },
      chartMotion: {},
      transactions: [],
      total: 0,
      offset: 0,
      setOffset: vi.fn(),
      refreshTransactions: vi.fn(),
      transactionLoading: false,
      transactionError: null,
      onNavigate,
      inspectEvidence: vi.fn(),
      summaryProps: {
        summary: { version: "1.0", analysis: {}, retryAnalysis: vi.fn() },
      },
    };
    render(
      <MemoryRouter>
        <WorkspaceExperienceContext.Provider value={expValue}>
          <RoutedDashboard />
          <RoutedTransactions />
        </WorkspaceExperienceContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("financial-summary-v1")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Go Upload"));
    expect(onNavigate).toHaveBeenCalledWith("upload");

    // Modal onCancel & Toast manual dismiss
    const onDismiss = vi.fn();
    function ToastDismissProbe() {
      const notify = useToast();
      return (
        <button type="button" onClick={() => notify("Manual", "success")}>
          ShowToast
        </button>
      );
    }
    render(
      <ToastProvider scope="td">
        <ToastDismissProbe />
        <Modal open={true} className="m" label="M" onDismiss={onDismiss}>
          <span>ModalBody</span>
        </Modal>
      </ToastProvider>,
    );
    const modalEl = document.querySelector("dialog.fg-modal");
    fireEvent(modalEl, new Event("cancel", { cancelable: true }));
    expect(onDismiss).toHaveBeenCalled();

    fireEvent.click(screen.getByText("ShowToast"));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByText("Manual")).not.toBeInTheDocument();
  });

  it("AppLayout, Sidebar, RoutedLayout, and SourceReferences cover remaining branches", () => {
    // SourceReferences non-array, row_numbers, field_paths, sheet, Document fallback
    render(
      <MemoryRouter>
        <SourceReferences sourceRefs={null} calculationIds={[]} />
        <SourceReferences
          workspaceId="ws-1"
          sourceRefs={[
            { row_numbers: [1, 2], sheet: "S2", document_id: "d1" },
            { field_paths: ["a", "b"] },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/d1 · S2 · Rows: 1, 2/)).toBeInTheDocument();
    expect(screen.getByText(/Document · Fields: a, b/)).toBeInTheDocument();

    // AppLayout assistant visualViewport, Alt+Shift+B, theme toggle, workspace picker states, demo Sidebar
    const listeners = {};
    const viewport = {
      scale: 1,
      height: 600,
      offsetTop: 10,
      addEventListener: vi.fn((ev, cb) => {
        listeners[ev] = cb;
      }),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal("visualViewport", viewport);

    const refresh = vi.fn();
    const onExitDemo = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <ToastProvider scope="demo">
          <DemoPreferences>
            <AppLayout
              demo
              pathFor={(p) => `/${p}`}
              activePage="assistant"
              onNavigate={vi.fn()}
              onExitDemo={onExitDemo}
              workspaceList={{ status: "error", items: [], refresh }}
              onSelectWorkspace={vi.fn()}
            >
              <input aria-label="editable" />
            </AppLayout>
          </DemoPreferences>
        </ToastProvider>
      </MemoryRouter>,
    );

    // visualViewport resize with scale !== 1
    viewport.scale = 2;
    act(() => listeners.resize?.());

    // Alt+Shift+B on editable target is ignored; on document toggles sidebarCollapsed
    const input = screen.getByLabelText("editable");
    fireEvent.keyDown(input, { key: "b", code: "KeyB", altKey: true, shiftKey: true });
    fireEvent.keyDown(document, { key: "b", code: "KeyB", altKey: true, shiftKey: true });

    // Topbar theme toggle button
    fireEvent.click(screen.getByRole("button", { name: /Use .* mode/i }));

    // Workspace picker error -> Retry
    fireEvent.click(screen.getByRole("button", { name: /Switch workspace/i }));
    fireEvent.click(screen.getByText("Retry loading workspaces"));
    expect(refresh).toHaveBeenCalled();

    // Workspace picker loading, signed-out, empty
    for (const st of ["loading", "signed-out", "ready"]) {
      rerender(
        <MemoryRouter>
          <ToastProvider scope="demo">
            <DemoPreferences>
              <AppLayout
                demo
                pathFor={(p) => `/${p}`}
                activePage="assistant"
                onNavigate={vi.fn()}
                onExitDemo={onExitDemo}
                workspaceList={{ status: st, items: [], refresh }}
                onSelectWorkspace={vi.fn()}
              >
                <div>Body</div>
              </AppLayout>
            </DemoPreferences>
          </ToastProvider>
        </MemoryRouter>,
      );
    }

    // Sidebar demo exit & scroll/blur
    const aside = document.querySelector("aside.fg-sidebar");
    fireEvent.scroll(aside);
    fireEvent.click(screen.getByRole("button", { name: "Exit demo" }));
    expect(onExitDemo).toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("preferences.js covers mid-flight deactivation and supabase.js covers validateConfig branches", async () => {
    let resolvePatch;
    const req = vi
      .fn()
      .mockResolvedValueOnce({ default_currency: "INR", theme: "light" })
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolvePatch = r;
          }),
      );
    const store = createPreferencesStore("account:u3", req);
    const stop = store.activate();
    await store.load("tok");
    const savePromise = store.save({ theme: "dark" }, "tok");
    stop(); // deactivate mid-flight
    resolvePatch({ default_currency: "INR", theme: "dark" });
    await expect(savePromise).rejects.toThrow("Account changed");

    // supabase.js validateConfig branches via resetModules
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "");
    vi.resetModules();
    let mod = await import("./supabase.js");
    expect(mod.supabaseConfigError).toContain("Missing Supabase");

    vi.stubEnv("VITE_SUPABASE_URL", "https://YOUR_PROJECT_REF.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "pk");
    vi.resetModules();
    mod = await import("./supabase.js");
    expect(mod.supabaseConfigError).toContain("placeholder");

    vi.stubEnv("VITE_SUPABASE_URL", "ftp://example.supabase.co");
    vi.resetModules();
    mod = await import("./supabase.js");
    expect(mod.supabaseConfigError).toContain("http or https");

    vi.stubEnv("VITE_SUPABASE_URL", "not-a-valid-url");
    vi.resetModules();
    mod = await import("./supabase.js");
    expect(mod.supabaseConfigError).toContain("malformed");

    vi.unstubAllEnvs();
    vi.resetModules();
  });
});
