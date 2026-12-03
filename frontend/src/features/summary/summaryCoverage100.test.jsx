import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PreferencesContext } from "../../hooks/usePreferences.js";
import { ToastContext } from "../../hooks/useToast.js";
import { apiRequest } from "../../services/api.js";
import { requestSummaryV2 } from "../ai-v2/api.js";
import { decodeSummary } from "../ai-v2/contracts.js";
import bankRaw from "../../../../contracts/examples/ai-v2/summary-bank.json?raw";
import AISummaryPage from "./AISummaryPage.jsx";
import SummaryV2Page, { SummaryV2Report } from "./SummaryV2Page.jsx";
import {
  buildReportInsights,
  formatReportMoney,
  formatReportRatio,
  formatShare,
  isAvailable,
} from "./reportInsights.js";
import {
  createSummarySession,
  getReportAnalysis,
  getSummaryBlockedReason,
  requestSummary,
  summaryErrorState,
} from "./summaryService.js";
import {
  useDemoSummary,
  useFinancialSummary,
} from "./useFinancialSummary.js";

vi.mock("../../services/api.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    apiRequest: vi.fn(),
  };
});

vi.mock("../ai-v2/api.js", () => ({
  requestSummaryV2: vi.fn(),
}));

const VALID_BANK_ANALYSIS = {
  workspace_id: "ws-1",
  document_type: "bank_statement",
  currency: "USD",
  reliability: "valid",
  warnings: ["Check manual adjustments."],
  metrics: [
    {
      key: "total_credit",
      status: "available",
      value: 5000,
      unit: "USD",
      calculation_id: "bank.total_credit.v1",
      source_refs: [
        {
          document_id: "doc-1",
          sheet_name: "Sheet1",
          source_rows: [2, 3],
          field_paths: ["amount"],
        },
      ],
    },
    {
      key: "total_debit",
      status: "available",
      value: 3000,
      unit: "USD",
      calculation_id: "bank.total_debit.v1",
      source_refs: [
        {
          document_id: "doc-1",
          sheet_name: "Sheet1",
          source_rows: [4],
          field_paths: ["amount"],
        },
      ],
    },
    {
      key: "net_cash_flow",
      status: "available",
      value: 2000,
      unit: "USD",
      calculation_id: "bank.net_cash_flow.v1",
      source_refs: [],
    },
    {
      key: "closing_balance",
      status: "available",
      value: 8000,
      unit: "USD",
      calculation_id: "bank.closing_balance.v1",
      source_refs: [],
    },
  ],
};

const VALID_BALANCE_ANALYSIS = {
  workspace_id: "ws-1",
  document_type: "balance_sheet",
  currency: "INR",
  reliability: "valid",
  warnings: [],
  metrics: [
    {
      key: "balance_difference",
      status: "available",
      value: 0,
      unit: "INR",
      calculation_id: "balance_sheet.balance_difference.v1",
      source_refs: [],
    },
    {
      key: "working_capital",
      status: "available",
      value: 15000000000,
      unit: "INR",
      calculation_id: "balance_sheet.working_capital.v1",
      source_refs: [],
    },
    {
      key: "current_ratio",
      status: "available",
      value: 2.5,
      unit: "ratio",
      calculation_id: "balance_sheet.current_ratio.v1",
      source_refs: [],
    },
  ],
};

const VALID_SUMMARY_RESPONSE = {
  text: "Deposits exceeded withdrawals during the period.",
  disclaimer: "Informational only.",
  calculation_ids: ["bank.net_cash_flow.v1", "custom.calc.v1"],
  source_refs: [
    {
      document_id: "doc-1",
      sheet_name: null,
      source_rows: [1, 2],
      field_paths: ["credits", "debits"],
    },
  ],
};

function renderWithProviders(
  ui,
  { privacy = false, notify = vi.fn() } = {},
) {
  return render(
    <MemoryRouter>
      <ToastContext.Provider value={notify}>
        <PreferencesContext.Provider value={{ interface: { privacy } }}>
          {ui}
        </PreferencesContext.Provider>
      </ToastContext.Provider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("summaryService", () => {
  it("validates report analysis payloads and rejects malformed responses", async () => {
    const valid = {
      workspace_id: "ws-1",
      document_id: "doc-1",
      document_type: "bank_statement",
      analysis: VALID_BANK_ANALYSIS,
    };
    apiRequest.mockResolvedValueOnce(valid);
    await expect(
      getReportAnalysis("ws-1", "doc-1", undefined, "tok"),
    ).resolves.toEqual(valid);

    const invalidCases = [
      null,
      { ...valid, workspace_id: "other" },
      { ...valid, document_id: "other" },
      { ...valid, analysis: null },
      {
        ...valid,
        analysis: { ...VALID_BANK_ANALYSIS, workspace_id: "other" },
      },
      {
        ...valid,
        analysis: { ...VALID_BANK_ANALYSIS, document_type: "balance_sheet" },
      },
    ];
    for (const payload of invalidCases) {
      apiRequest.mockResolvedValueOnce(payload);
      await expect(getReportAnalysis("ws-1", "doc-1")).rejects.toThrow(
        "The server returned an unexpected report analysis.",
      );
    }
  });

  it("validates summary responses and rejects malformed payloads", async () => {
    apiRequest.mockResolvedValueOnce(VALID_SUMMARY_RESPONSE);
    await expect(requestSummary("ws-1", "doc-1")).resolves.toEqual(
      VALID_SUMMARY_RESPONSE,
    );

    const invalidCases = [
      null,
      { ...VALID_SUMMARY_RESPONSE, text: "   " },
      { ...VALID_SUMMARY_RESPONSE, disclaimer: 123 },
      { ...VALID_SUMMARY_RESPONSE, disclaimer: " " },
      { ...VALID_SUMMARY_RESPONSE, calculation_ids: "bad" },
      { ...VALID_SUMMARY_RESPONSE, calculation_ids: [123] },
      { ...VALID_SUMMARY_RESPONSE, source_refs: "bad" },
      {
        ...VALID_SUMMARY_RESPONSE,
        source_refs: [{ ...VALID_SUMMARY_RESPONSE.source_refs[0], document_id: "other" }],
      },
      {
        ...VALID_SUMMARY_RESPONSE,
        source_refs: [{ ...VALID_SUMMARY_RESPONSE.source_refs[0], sheet_name: 42 }],
      },
      {
        ...VALID_SUMMARY_RESPONSE,
        source_refs: [{ ...VALID_SUMMARY_RESPONSE.source_refs[0], source_rows: [1.5] }],
      },
      {
        ...VALID_SUMMARY_RESPONSE,
        source_refs: [{ ...VALID_SUMMARY_RESPONSE.source_refs[0], field_paths: [1] }],
      },
    ];
    for (const payload of invalidCases) {
      apiRequest.mockResolvedValueOnce(payload);
      await expect(requestSummary("ws-1", "doc-1")).rejects.toThrow(
        "The server returned an unexpected summary.",
      );
    }
  });

  it("computes getSummaryBlockedReason for all branches", () => {
    expect(getSummaryBlockedReason(null)).toBeNull();
    expect(
      getSummaryBlockedReason({ ...VALID_BANK_ANALYSIS, currency: "" }),
    ).toContain("Confirm the document currency");
    expect(
      getSummaryBlockedReason({
        ...VALID_BANK_ANALYSIS,
        reliability: "unreliable",
      }),
    ).toContain("complete, reliable analysis");
    expect(getSummaryBlockedReason(VALID_BANK_ANALYSIS)).toBeNull();
    expect(getSummaryBlockedReason(VALID_BALANCE_ANALYSIS)).toBeNull();
    expect(
      getSummaryBlockedReason({
        ...VALID_BALANCE_ANALYSIS,
        metrics: VALID_BALANCE_ANALYSIS.metrics.slice(0, 2),
      }),
    ).toContain("One or more required calculations are unavailable");
  });

  it("maps every summaryErrorState code and HTTP status", () => {
    const retryableCodes = [
      "invalid_summary_response",
      "rate_limit_exceeded",
      "rate_limit_unavailable",
      "ai_validation_failed",
      "provider_unavailable",
      "ai_provider_error",
      "database_unavailable",
      "auth_unavailable",
    ];
    for (const code of retryableCodes) {
      expect(summaryErrorState({ code }).retryable).toBe(true);
    }

    const fatalCodes = [
      "data_deletion_in_progress",
      "data_deletion_pending",
      "document_not_ready",
      "analysis_not_ready",
      "workspace_not_found",
      "invalid_workspace_data",
      "validation_error",
    ];
    for (const code of fatalCodes) {
      expect(summaryErrorState({ code }).retryable).toBe(false);
    }

    expect(summaryErrorState({ status: 401 })).toEqual({
      message: expect.stringContaining("session has expired"),
      retryable: false,
    });
    expect(summaryErrorState({ status: 403 }).retryable).toBe(false);
    expect(summaryErrorState({ status: 404 }).retryable).toBe(false);
    expect(summaryErrorState({ status: 429 }).retryable).toBe(true);
    expect(summaryErrorState({ status: 500 }).retryable).toBe(true);
  });

  it("manages createSummarySession lifecycle, cooldowns, aborts, and retention", async () => {
    let clock = 1000;
    const extend = vi.fn();
    let sharedDeadline = 0;
    const cooldown = {
      getSnapshot: () => sharedDeadline,
      extend: (d) => {
        sharedDeadline = d;
        extend(d);
      },
    };
    const request = vi.fn();
    const session = createSummarySession({
      request,
      now: () => clock,
      cooldown,
    });
    const listener = vi.fn();
    const unsub = session.subscribe(listener);

    // Guard when key is null
    await session.generate(null, "ws-1", "doc-1");
    expect(request).not.toHaveBeenCalled();

    session.setContext("k1", "u1");
    // Same context is no-op
    session.setContext("k1", "u1");
    expect(listener).toHaveBeenCalledTimes(1);

    // Rate limit with numeric Retry-After
    request.mockRejectedValueOnce({ status: 429, retryAfter: "5" });
    await session.generate("k1", "ws-1", "doc-1");
    expect(session.getSnapshot().retryAt).toBe(6000);
    expect(extend).toHaveBeenCalledWith(6000);

    // Blocked while cooldown active
    await session.generate("k1", "ws-1", "doc-1");
    expect(request).toHaveBeenCalledTimes(1);

    // Expire before deadline -> no-op
    session.expireCooldown();
    expect(session.getSnapshot().retryAt).toBe(6000);

    // Expire after deadline
    clock = 7000;
    sharedDeadline = 0;
    session.expireCooldown();
    expect(session.getSnapshot().retryAt).toBe(0);

    // 429 without Retry-After uses default 10s when cooldown provided
    request.mockRejectedValueOnce({ status: 429 });
    await session.generate("k1", "ws-1", "doc-1");
    expect(session.getSnapshot().retryAt).toBe(17000);

    // HTTP-date Retry-After on rate_limit_unavailable
    clock = 20000;
    sharedDeadline = 0;
    session.expireCooldown();
    const futureIso = new Date(25000).toISOString();
    request.mockRejectedValueOnce({
      code: "rate_limit_unavailable",
      retryAfter: futureIso,
    });
    await session.generate("k1", "ws-1", "doc-1");
    expect(session.getSnapshot().retryAt).toBe(25000);

    // Expired/invalid Retry-After returns 0
    clock = 30000;
    sharedDeadline = 0;
    session.expireCooldown();
    request.mockRejectedValueOnce({
      status: 429,
      retryAfter: "invalid-date",
    });
    await session.generate("k1", "ws-1", "doc-1");
    expect(session.getSnapshot().retryAt).toBe(0);

    // Success and retainReport
    clock = 50000;
    sharedDeadline = 0;
    session.expireCooldown();
    request.mockResolvedValueOnce({ id: "r1" });
    await session.generate("k1", "ws-1", "doc-1");
    expect(session.getSnapshot().report).toEqual({ id: "r1" });

    // Non-retryable error clears retained report
    request.mockRejectedValueOnce({ status: 403 });
    await session.generate("k1", "ws-1", "doc-1", { retainReport: true });
    expect(session.getSnapshot().report).toBeNull();
    expect(session.getSnapshot().error.retryable).toBe(false);

    // Blocked when error is non-retryable
    await session.generate("k1", "ws-1", "doc-1");
    expect(request).toHaveBeenCalledTimes(6);

    // Context switch to same user preserves retryAt; different user resets retryAt
    session.setContext("k1b", "u1");
    request.mockRejectedValueOnce({ status: 429 });
    await session.generate("k1b", "ws-1", "doc-1");
    expect(session.getSnapshot().retryAt).toBe(60000);
    session.setContext("k2", "u1");
    expect(session.getSnapshot().retryAt).toBe(60000);
    session.setContext("k3", "u2");
    expect(session.getSnapshot().retryAt).toBe(0);

    // In-flight request ignored after context change (success and error)
    clock = 70000;
    sharedDeadline = 0;
    let resolveInFlight;
    request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInFlight = resolve;
        }),
    );
    const pendingSuccess = session.generate("k3", "ws-1", "doc-1");
    // Concurrent generate while active is ignored
    await session.generate("k3", "ws-1", "doc-1");
    session.setContext("k4", "u2");
    resolveInFlight({ id: "stale" });
    await pendingSuccess;
    expect(session.getSnapshot().report).toBeNull();

    let rejectInFlight;
    request.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectInFlight = reject;
        }),
    );
    const pendingError = session.generate("k4", "ws-1", "doc-1");
    session.setContext("k5", "u2");
    rejectInFlight({ status: 500 });
    await pendingError;
    expect(session.getSnapshot().status).toBe("idle");

    unsub();
  });
});

describe("useFinancialSummary", () => {
  it("handles useDemoSummary enable, disable, success, and error scenarios", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ enabled }) => useDemoSummary(enabled),
      { initialProps: { enabled: false } },
    );
    expect(result.current).toBeNull();

    rerender({ enabled: true });
    expect(result.current.status).toBe("idle");

    act(() => {
      result.current.generate();
    });
    expect(result.current.status).toBe("loading");
    // Second call while timer running is a no-op
    act(() => {
      result.current.generate();
    });
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(result.current.status).toBe("success");
    expect(result.current.report).toBeTruthy();

    act(() => {
      result.current.setScenario("error");
    });
    act(() => {
      result.current.generate();
    });
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(result.current.status).toBe("error");
    expect(result.current.scenario).toBe("success");

    rerender({ enabled: false });
    expect(result.current).toBeNull();
  });

  it("fetches analysis, retries, handles v1/v2 generation, and expires cooldown", async () => {
    vi.useFakeTimers();
    const analysisPayload = {
      workspace_id: "ws-1",
      document_id: "doc-1",
      document_type: "bank_statement",
      analysis: VALID_BANK_ANALYSIS,
    };
    apiRequest.mockRejectedValueOnce({ status: 500 });

    let deadline = 0;
    const cooldownListeners = new Set();
    const cooldown = {
      subscribe: (fn) => {
        cooldownListeners.add(fn);
        return () => cooldownListeners.delete(fn);
      },
      getSnapshot: () => deadline,
      extend: (next) => {
        deadline = next;
        cooldownListeners.forEach((fn) => fn());
      },
      expire: vi.fn(() => {
        deadline = 0;
        cooldownListeners.forEach((fn) => fn());
      }),
    };

    const { result, rerender } = renderHook(
      (props) => useFinancialSummary(props),
      {
        initialProps: {
          userId: "u1",
          workspaceId: "ws-1",
          documentId: "doc-1",
          visible: false,
          ready: true,
          token: "tok-1",
          documentType: "bank_statement",
          version: "1.0",
          cooldown,
        },
      },
    );

    // Not visible -> does not fetch yet; generate is no-op
    expect(apiRequest).not.toHaveBeenCalled();
    act(() => {
      result.current.generate();
    });

    // Make visible -> fetches analysis (fails first)
    rerender({
      userId: "u1",
      workspaceId: "ws-1",
      documentId: "doc-1",
      visible: true,
      ready: true,
      token: "tok-1",
      documentType: "bank_statement",
      version: "1.0",
      cooldown,
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.analysis.error?.retryable).toBe(true);

    // Retry analysis succeeds
    apiRequest.mockResolvedValueOnce(analysisPayload);
    act(() => {
      result.current.retryAnalysis();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.analysis.data).toEqual(analysisPayload);
    expect(result.current.blockedReason).toBeNull();

    // v1 generate
    apiRequest.mockResolvedValueOnce(VALID_SUMMARY_RESPONSE);
    await act(async () => {
      await result.current.generate();
    });
    expect(result.current.status).toBe("success");

    // Switch to v2 without token -> generate returns early
    rerender({
      userId: "u1",
      workspaceId: "ws-1",
      documentId: "doc-1",
      visible: true,
      ready: true,
      token: null,
      documentType: "bank_statement",
      version: "2.0",
      cooldown,
    });
    act(() => {
      result.current.generate();
    });
    expect(requestSummaryV2).not.toHaveBeenCalled();

    // v2 with token -> calls requestSummaryV2; simulate 429 cooldown & timer expiration
    rerender({
      userId: "u1",
      workspaceId: "ws-1",
      documentId: "doc-1",
      visible: true,
      ready: true,
      token: "tok-2",
      documentType: "bank_statement",
      version: "2.0",
      cooldown,
    });
    requestSummaryV2.mockRejectedValueOnce({ status: 429, retryAfter: "2" });
    await act(async () => {
      await result.current.generate();
    });
    expect(result.current.retryAt).toBeGreaterThan(0);

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(cooldown.expire).toHaveBeenCalled();

    requestSummaryV2.mockResolvedValueOnce({ id: "v2-report" });
    await act(async () => {
      await result.current.generate();
    });
    expect(result.current.report).toEqual({ id: "v2-report" });

    // Missing ready -> key is null
    rerender({
      userId: "u1",
      workspaceId: "ws-1",
      documentId: "doc-1",
      visible: false,
      ready: false,
      token: "tok-2",
      documentType: "bank_statement",
      version: "2.0",
      cooldown,
    });
    expect(result.current.status).toBe("idle");
  });

  it("handles omitted cooldown and aborted analysis requests on unmount", async () => {
    let resolveAnalysis;
    apiRequest.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAnalysis = resolve;
        }),
    );
    const { unmount } = renderHook(() =>
      useFinancialSummary({
        userId: "u1",
        workspaceId: "ws-1",
        documentId: "doc-1",
        visible: true,
        ready: true,
        token: "tok-1",
        documentType: "bank_statement",
      }),
    );
    unmount();
    resolveAnalysis({
      workspace_id: "ws-1",
      document_id: "doc-1",
      document_type: "bank_statement",
      analysis: VALID_BANK_ANALYSIS,
    });

    let rejectAnalysis;
    apiRequest.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectAnalysis = reject;
        }),
    );
    const hook2 = renderHook(() =>
      useFinancialSummary({
        userId: "u1",
        workspaceId: "ws-1",
        documentId: "doc-2",
        visible: true,
        ready: true,
        token: "tok-1",
        documentType: "bank_statement",
      }),
    );
    hook2.unmount();
    rejectAnalysis(new Error("aborted"));
    await act(async () => {
      await Promise.resolve();
    });
  });
});

describe("reportInsights", () => {
  it("formats money, ratios, shares, and availability", () => {
    expect(formatReportMoney(NaN, "USD")).toBe("—");
    expect(formatReportMoney(1234.5, "INR")).toContain("1,234.5");
    expect(formatReportMoney(1234.5, "USD", true)).toContain("USD");
    expect(formatReportMoney(1234.5, "bad")).toBe("1,234.5");
    expect(formatReportRatio(2.5)).toBe("2.5×");
    expect(formatShare(0.25)).toBe("25%");
    expect(isAvailable({ status: "available", value: 10 })).toBe(true);
    expect(isAvailable({ status: "unavailable", value: 10 })).toBe(false);
  });

  it("handles invalid reliability or currency", () => {
    expect(
      buildReportInsights({
        document_type: "bank_statement",
        analysis: { reliability: "unreliable", currency: "USD", metrics: [] },
      }),
    ).toEqual({
      items: [],
      note: "Financial interpretations require reliable analysis and a confirmed currency.",
    });
    expect(
      buildReportInsights({
        document_type: "bank_statement",
        analysis: { reliability: "valid", currency: "??", metrics: [] },
      }).items,
    ).toEqual([]);
  });

  it("builds bank_statement insights across all movement, balance, category, rank, and trend branches", () => {
    const baseData = {
      document_type: "bank_statement",
      metadata: { period_start: "2026-01-01", period_end: "2026-05-31" },
      analysis: {
        reliability: "valid",
        currency: "USD",
        metrics: [
          { key: "total_credit", unit: "USD", status: "available", value: 1000, source_refs: [] },
          { key: "total_debit", unit: "USD", status: "available", value: 500, source_refs: [] },
          { key: "net_cash_flow", unit: "USD", status: "available", value: 500, source_refs: [] },
          { key: "opening_balance", unit: "USD", status: "available", value: 100, source_refs: [] },
          { key: "closing_balance", unit: "USD", status: "available", value: 600, source_refs: [] },
          { key: "average_balance", unit: "USD", status: "available", value: 350, source_refs: [] },
        ],
      },
      charts: [
        {
          key: "debit_categories",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "debit",
              points: [
                { label: "food", value: 250, source_refs: [] },
                { label: "custom_cat", value: 250, source_refs: [] },
              ],
            },
          ],
        },
        {
          key: "monthly_flows",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "net_flow",
              points: [
                { label: "2026-01", value: 100, source_refs: [] },
                { label: "2026-03", value: 200, source_refs: [] },
                { label: "2026-04", value: 300, source_refs: [] },
                { label: "2026-05", value: 400, source_refs: [] },
              ],
            },
          ],
        },
      ],
      largest_inflows: [
        { unit: "USD", amount: 600, description: "Payroll", date: "2026-01-15", source_refs: [] },
      ],
      largest_outflows: [
        { unit: "USD", amount: 800, description: "", date: "2026-01-20", source_refs: [] },
      ],
    };

    const res = buildReportInsights(baseData);
    expect(res.items.map((i) => i.key)).toEqual([
      "movement",
      "balances",
      "categories",
      "transactions",
      "trend",
    ]);
    expect(res.note).toBeNull();
    expect(res.items.find((i) => i.key === "categories").text).toContain(
      "tied for the largest category",
    );
    expect(res.items.find((i) => i.key === "trend").text).toBe(
      "Net flow rose in each month.",
    );

    // Zero withdrawals, negative closing only, falling trend, non-reconciling categories, no period note
    const variant = buildReportInsights({
      document_type: "bank_statement",
      metadata: { period_start: "2026-01-01", period_end: "2026-03-31" },
      analysis: {
        reliability: "valid",
        currency: "USD",
        metrics: [
          { key: "total_credit", unit: "USD", status: "available", value: 100, source_refs: [] },
          { key: "total_debit", unit: "USD", status: "available", value: 0, source_refs: [] },
          { key: "closing_balance", unit: "USD", status: "available", value: -50, source_refs: [] },
        ],
      },
      charts: [
        {
          key: "monthly_flows",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "net_flow",
              points: [
                { label: "2026-01", value: 300, source_refs: [] },
                { label: "2026-02", value: 200, source_refs: [] },
                { label: "2026-03", value: 100, source_refs: [] },
              ],
            },
          ],
        },
      ],
      largest_outflows: [
        { unit: "USD", amount: 50, description: "Fee", date: "2026-02-01", source_refs: [] },
      ],
    });
    expect(variant.items.find((i) => i.key === "movement").text).toContain(
      "no withdrawals",
    );
    expect(variant.items.find((i) => i.key === "balances").text).toContain(
      "negative balance",
    );
    expect(variant.items.find((i) => i.key === "trend").text).toBe(
      "Net flow fell in each month.",
    );
    expect(variant.items.find((i) => i.key === "transactions").text).toBe(
      "The largest recorded transactions are listed by amount.",
    );

    // Opening only, average only, equal trend, missing trend note
    const equalVariant = buildReportInsights({
      document_type: "bank_statement",
      metadata: { period_start: "2026-01-01", period_end: "2026-03-31" },
      analysis: {
        reliability: "valid",
        currency: "USD",
        metrics: [
          { key: "opening_balance", unit: "USD", status: "available", value: 50, source_refs: [] },
        ],
      },
      charts: [
        {
          key: "monthly_flows",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "net_flow",
              points: [
                { label: "2026-01", value: 100, source_refs: [] },
                { label: "2026-02", value: 50, source_refs: [] },
                { label: "2026-03", value: 100, source_refs: [] },
              ],
            },
          ],
        },
      ],
    });
    expect(equalVariant.items.find((i) => i.key === "trend").text).toBe(
      "The first and last months had the same net flow.",
    );

    const avgOnly = buildReportInsights({
      document_type: "bank_statement",
      metadata: { period_start: "2026-01-01", period_end: "2026-06-30" },
      analysis: {
        reliability: "valid",
        currency: "USD",
        metrics: [
          { key: "average_balance", unit: "USD", status: "available", value: 50, source_refs: [] },
        ],
      },
      charts: [
        {
          key: "monthly_flows",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "net_flow",
              points: [
                { label: "2026-01", value: 10, source_refs: [] },
                { label: "2026-02", value: 20, source_refs: [] },
                { label: "2026-04", value: 30, source_refs: [] },
                { label: "2026-06", value: 40, source_refs: [] },
              ],
            },
          ],
        },
      ],
    });
    expect(avgOnly.note).toContain("three consecutive");
    expect(avgOnly.items[0].text).toContain("weights each verified balance");
  });

  it("builds balance_sheet insights across liquidity, leverage, composition, and reconciliation", () => {
    const res = buildReportInsights({
      document_type: "balance_sheet",
      analysis: {
        reliability: "valid",
        currency: "USD",
        metrics: [
          { key: "working_capital", unit: "USD", status: "available", value: 100, source_refs: [] },
          { key: "current_ratio", unit: "ratio", status: "available", value: 2, source_refs: [] },
          { key: "debt_to_equity", unit: "ratio", status: "available", value: 0.5, source_refs: [] },
          { key: "balance_difference", unit: "USD", status: "available", value: 0, source_refs: [] },
        ],
      },
      charts: [
        {
          key: "reported_totals",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "reported",
              points: [
                { label: "assets", value: 1000, source_refs: [] },
                { label: "equity", value: 500, source_refs: [] },
              ],
            },
          ],
        },
        {
          key: "balance_components",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "components",
              points: [
                { label: "assets_current", value: 400, source_refs: [] },
                { label: "assets_non_current", value: 600, source_refs: [] },
              ],
            },
          ],
        },
      ],
    });
    expect(res.items.map((i) => i.key)).toEqual([
      "liquidity",
      "leverage",
      "composition",
      "reconciliation",
    ]);

    // Negative working capital, negative equity, non-reconciling composition
    const neg = buildReportInsights({
      document_type: "balance_sheet",
      analysis: {
        reliability: "valid",
        currency: "USD",
        metrics: [
          { key: "working_capital", unit: "USD", status: "available", value: -10, source_refs: [] },
          { key: "debt_to_equity", unit: "ratio", status: "available", value: 1.5, source_refs: [] },
        ],
      },
      charts: [
        {
          key: "reported_totals",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "reported",
              points: [
                { label: "assets", value: 1000, source_refs: [] },
                { label: "equity", value: -100, source_refs: [] },
              ],
            },
          ],
        },
        {
          key: "balance_components",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "components",
              points: [
                { label: "assets_current", value: 100, source_refs: [] },
                { label: "assets_non_current", value: 100, source_refs: [] },
              ],
            },
          ],
        },
      ],
    });
    expect(neg.items.find((i) => i.key === "liquidity").text).toContain(
      "Current liabilities exceeded current assets.",
    );
    expect(neg.items.find((i) => i.key === "leverage").text).toContain(
      "Reported equity was negative",
    );
    expect(neg.items.find((i) => i.key === "composition").text).toContain(
      "The available components are shown below.",
    );
  });
});

describe("AISummaryPage", () => {
  it("renders deletion, empty, loading, error, and analysis error states", () => {
    const onNavigate = vi.fn();
    const onRetryWorkspace = vi.fn();
    const retryAnalysis = vi.fn();
    const baseSummary = {
      status: "idle",
      report: null,
      error: null,
      generatedAt: null,
      retryAt: 0,
      blockedReason: null,
      analysis: { data: null, error: null, loading: false },
      retryAnalysis,
      generate: vi.fn(),
    };

    const { rerender } = renderWithProviders(
      <AISummaryPage
        deletionPending
        onNavigate={onNavigate}
        summary={baseSummary}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(onNavigate).toHaveBeenCalledWith("settings");

    rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage onNavigate={onNavigate} summary={baseSummary} />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Start with a financial document"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Choose a document/ }));
    expect(onNavigate).toHaveBeenCalledWith("home");

    rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage
            workspaceId="ws-1"
            workspaceLoading
            onNavigate={onNavigate}
            summary={baseSummary}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Loading statement details")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: true } }}>
          <AISummaryPage
            workspaceId="ws-1"
            workspaceError="Boom"
            onRetryWorkspace={onRetryWorkspace}
            onNavigate={onNavigate}
            summary={baseSummary}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("The selected document could not be opened."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload document" }));
    expect(onRetryWorkspace).toHaveBeenCalled();

    rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage
            workspaceId="ws-1"
            documentMetadata={{ status: "parsed", period_end: "2026-01-31" }}
            onNavigate={onNavigate}
            summary={{
              ...baseSummary,
              analysis: {
                data: null,
                error: { message: "Analysis failed", retryable: true },
                loading: false,
              },
            }}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry analysis" }));
    expect(retryAnalysis).toHaveBeenCalled();

    rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage
            workspaceId="ws-1"
            documentMetadata={{ status: "parsed" }}
            onNavigate={onNavigate}
            summary={baseSummary}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Loading verified calculations"),
    ).toBeInTheDocument();
  });

  it("renders full report, evidence, copy success/error, and demo controls", async () => {
    const user = userEvent.setup();
    const notify = vi.fn();
    const onNavigate = vi.fn();
    const setScenario = vi.fn();
    const writeText = vi.fn().mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const summary = {
      status: "success",
      report: VALID_SUMMARY_RESPONSE,
      error: null,
      generatedAt: Date.UTC(2026, 0, 15, 10, 30),
      retryAt: Date.UTC(2026, 0, 15, 10, 35),
      blockedReason: null,
      scenario: "success",
      setScenario,
      analysis: {
        data: {
          workspace_id: "ws-1",
          document_id: "doc-1",
          document_type: "bank_statement",
          metadata: { period_start: "2026-01-01", period_end: "2026-01-31" },
          analysis: VALID_BANK_ANALYSIS,
          charts: [],
        },
        error: null,
        loading: false,
      },
      generate: vi.fn(),
    };

    const view = renderWithProviders(
      <AISummaryPage
        workspaceId="ws-1"
        documentMetadata={{
          status: "parsed",
          original_filename: "bank.pdf",
          period_start: "2026-01-01",
          period_end: "2026-01-31",
        }}
        onNavigate={onNavigate}
        summary={summary}
        isDemoMode
      />,
      { notify },
    );

    expect(screen.getByText("Demo · Sample data")).toBeInTheDocument();
    expect(screen.getByText("Demo report")).toBeInTheDocument();
    expect(screen.getByText(/Retry available after/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy summary" }));
    expect(notify).toHaveBeenCalledWith("Summary copied.");

    writeText.mockRejectedValueOnce(new Error("denied"));
    await user.click(screen.getByRole("button", { name: "Copy summary" }));
    expect(notify).toHaveBeenCalledWith("Could not copy the summary.", "error");
    expect(screen.getByText(/Copy unavailable/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Open transaction ledger/ }),
    );
    expect(onNavigate).toHaveBeenCalledWith("transactions");

    await user.selectOptions(
      screen.getByLabelText("Next generation"),
      "error",
    );
    expect(setScenario).toHaveBeenCalledWith("error");

    // Balance sheet + embedded + privacy mode
    view.rerender(
      <MemoryRouter>
        <ToastContext.Provider value={notify}>
          <PreferencesContext.Provider value={{ interface: { privacy: true } }}>
            <AISummaryPage
              workspaceId="ws-1"
              embedded
              documentMetadata={{
                status: "parsed",
                document_type: "balance_sheet",
                reporting_date: "2026-03-31",
              }}
              onNavigate={onNavigate}
              summary={{
                ...summary,
                analysis: {
                  data: {
                    workspace_id: "ws-1",
                    document_id: "doc-1",
                    document_type: "balance_sheet",
                    analysis: VALID_BALANCE_ANALYSIS,
                  },
                  error: null,
                  loading: false,
                },
              }}
            />
          </PreferencesContext.Provider>
        </ToastContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("The narrative is hidden in Privacy mode."),
    ).toBeInTheDocument();
  });

  it("renders InsightEvidence disclosure and ExecutiveReport loading/blocked/error states", () => {
    const baseSummary = {
      status: "loading",
      report: null,
      error: null,
      generatedAt: null,
      retryAt: 0,
      blockedReason: null,
      analysis: {
        data: {
          workspace_id: "ws-1",
          document_id: "doc-1",
          document_type: "balance_sheet",
          analysis: VALID_BALANCE_ANALYSIS,
          charts: [],
        },
        error: null,
        loading: false,
      },
      generate: vi.fn(),
    };

    const view = renderWithProviders(
      <AISummaryPage
        workspaceId="ws-1"
        documentMetadata={{ status: "parsed", document_type: "balance_sheet" }}
        onNavigate={vi.fn()}
        summary={baseSummary}
      />,
    );
    expect(
      screen.getByText("Preparing a narrative from the verified calculations."),
    ).toBeInTheDocument();

    const details = document.querySelector(".fg-report-insight-evidence");
    expect(details).toBeTruthy();
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(
      screen.getAllByText("No source references are available.").length,
    ).toBeGreaterThan(0);

    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage
            workspaceId="ws-1"
            documentMetadata={{
              status: "parsed",
              document_type: "balance_sheet",
            }}
            onNavigate={vi.fn()}
            summary={{
              ...baseSummary,
              status: "error",
              error: { message: "Temporary failure", retryable: true },
            }}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();

    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage
            workspaceId="ws-1"
            documentMetadata={{
              status: "parsed",
              document_type: "balance_sheet",
            }}
            onNavigate={vi.fn()}
            summary={{
              ...baseSummary,
              status: "idle",
              blockedReason: "Confirm currency first.",
            }}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Confirm currency first.")).toBeInTheDocument();
  });

  it("covers MetricStrip lead variants, mergeEvidence, reporting_date, and empty insights fallback", () => {
    // Bank statement with negative net_cash_flow, unavailable metric reason, warnings when unreliable, and mergeEvidence
    const unreliableBank = {
      workspace_id: "ws-1",
      document_id: "doc-1",
      document_type: "bank_statement",
      metadata: { reporting_date: "2026-03-31" },
      analysis: {
        reliability: "valid",
        currency: "USD",
        warnings: ["Verify opening balance"],
        metrics: [
          {
            key: "net_cash_flow",
            status: "available",
            value: -250,
            unit: "unknown",
            calculation_id: "bank.net_cash_flow.v1",
            source_refs: [
              {
                document_id: "doc-1",
                sheet_name: "Ledger",
                source_rows: [5, 2],
                field_paths: ["net"],
              },
            ],
          },
          {
            key: "total_credit",
            status: "available",
            value: 500,
            unit: "USD",
            calculation_id: "bank.total_credit.v1",
            source_refs: [
              {
                document_id: "doc-1",
                sheet_name: "Ledger",
                source_rows: [3],
                field_paths: ["credit"],
              },
            ],
          },
          {
            key: "total_debit",
            status: "unavailable",
            value: null,
            reason: "Debits missing",
            unit: "USD",
            source_refs: [],
          },
        ],
      },
      charts: [
        {
          key: "debit_categories",
          status: "available",
          unit: "USD",
          series: [
            {
              key: "debit",
              points: [{ label: "food", value: 200, source_refs: [] }],
            },
          ],
        },
      ],
      largest_inflows: [
        {
          unit: "USD",
          amount: 500,
          description: "Deposit",
          date: "2026-03-10",
          source_refs: [],
        },
      ],
    };

    const view = renderWithProviders(
      <AISummaryPage
        workspaceId="ws-1"
        documentMetadata={{ status: "parsed", period_end: "2026-03-31" }}
        onNavigate={vi.fn()}
        summary={{
          status: "idle",
          report: null,
          error: null,
          generatedAt: null,
          retryAt: 0,
          blockedReason: null,
          analysis: { data: unreliableBank, error: null, loading: false },
          generate: vi.fn(),
        }}
      />,
    );
    expect(
      screen.getByText("Withdrawals exceeded deposits over the statement period."),
    ).toBeInTheDocument();
    expect(screen.getByText("Debits missing")).toBeInTheDocument();
    expect(screen.getByText("As of 31 Mar 2026")).toBeInTheDocument();

    // Zero net_cash_flow and empty insights fallback
    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage
            workspaceId="ws-1"
            documentMetadata={{ status: "parsed" }}
            onNavigate={vi.fn()}
            summary={{
              status: "idle",
              report: null,
              error: null,
              generatedAt: null,
              retryAt: 0,
              blockedReason: null,
              analysis: {
                data: {
                  workspace_id: "ws-1",
                  document_id: "doc-1",
                  document_type: "bank_statement",
                  analysis: {
                    reliability: "valid",
                    currency: "USD",
                    metrics: [
                      {
                        key: "net_cash_flow",
                        status: "available",
                        value: 0,
                        unit: "USD",
                        source_refs: [],
                      },
                    ],
                  },
                  charts: [],
                },
                error: null,
                loading: false,
              },
              generate: vi.fn(),
            }}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText(
        "Deposits and withdrawals were equal over the statement period.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The available figures do not support a financial interpretation for this document.",
      ),
    ).toBeInTheDocument();

    // Balance sheet negative and zero working_capital
    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage
            workspaceId="ws-1"
            documentMetadata={{
              status: "parsed",
              document_type: "balance_sheet",
            }}
            onNavigate={vi.fn()}
            summary={{
              status: "idle",
              report: null,
              error: null,
              generatedAt: null,
              retryAt: 0,
              blockedReason: null,
              analysis: {
                data: {
                  workspace_id: "ws-1",
                  document_id: "doc-1",
                  document_type: "balance_sheet",
                  analysis: {
                    reliability: "valid",
                    currency: "USD",
                    metrics: [
                      {
                        key: "working_capital",
                        status: "available",
                        value: -50,
                        unit: "USD",
                        source_refs: [],
                      },
                    ],
                  },
                  charts: [],
                },
                error: null,
                loading: false,
              },
              generate: vi.fn(),
            }}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Current liabilities exceed current assets."),
    ).toBeInTheDocument();

    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AISummaryPage
            workspaceId="ws-1"
            documentMetadata={{
              status: "parsed",
              document_type: "balance_sheet",
            }}
            onNavigate={vi.fn()}
            summary={{
              status: "idle",
              report: null,
              error: null,
              generatedAt: null,
              retryAt: 0,
              blockedReason: null,
              analysis: {
                data: {
                  workspace_id: "ws-1",
                  document_id: "doc-1",
                  document_type: "balance_sheet",
                  analysis: {
                    reliability: "valid",
                    currency: "USD",
                    metrics: [
                      {
                        key: "working_capital",
                        status: "available",
                        value: 0,
                        unit: "USD",
                        source_refs: [],
                      },
                    ],
                  },
                  charts: [],
                },
                error: null,
                loading: false,
              },
              generate: vi.fn(),
            }}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Current assets equal current liabilities."),
    ).toBeInTheDocument();
  });
});

describe("SummaryV2Page", () => {
  it("covers empty, deletion, loading, workspace error, embedded, and error/retry states", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const onRetryWorkspace = vi.fn();
    const report = decodeSummary(bankRaw);

    const view = renderWithProviders(
      <SummaryV2Page
        summary={{ status: "idle", report: null, generate: vi.fn() }}
        deletionPending
        onNavigate={onNavigate}
      />,
    );
    expect(
      screen.getByText("Reports are paused during financial-data deletion."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Change document" }));
    expect(onNavigate).toHaveBeenCalledWith("documents");

    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <SummaryV2Page
            summary={{ status: "idle", report: null, generate: vi.fn() }}
            workspaceLoading
            onNavigate={onNavigate}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Loading your document…")).toBeInTheDocument();

    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <SummaryV2Page
            summary={{ status: "idle", report: null, generate: vi.fn() }}
            workspaceError="Failed"
            onRetryWorkspace={onRetryWorkspace}
            onNavigate={onNavigate}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Reload document" }));
    expect(onRetryWorkspace).toHaveBeenCalled();

    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <SummaryV2Page
            summary={{ status: "idle", report: null, generate: vi.fn() }}
            onNavigate={onNavigate}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText(
        "Select a processed financial document to generate a report.",
      ),
    ).toBeInTheDocument();

    // Embedded preview with report
    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <SummaryV2Page
            embedded
            documentMetadata={{
              status: "parsed",
              document_type: "bank_statement",
              original_filename: "bank.csv",
            }}
            summary={{
              status: "error",
              report,
              error: { message: "Retry me", retryable: true },
              retryAt: Date.UTC(2026, 0, 1, 12, 0),
              generate: vi.fn(),
            }}
            onNavigate={onNavigate}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Retry me");
    expect(screen.getByText(/Retry available after/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open report ↗" }));
    expect(onNavigate).toHaveBeenCalledWith("summary");

    // Busy + embedded empty state
    view.rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <SummaryV2Page
            embedded
            documentMetadata={{
              status: "parsed",
              document_type: "balance_sheet",
            }}
            summary={{
              status: "loading",
              report: null,
              error: null,
              generate: vi.fn(),
            }}
            onNavigate={onNavigate}
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(
      screen.getByText("Preparing your financial report…"),
    ).toBeInTheDocument();
  });

  it("covers SummaryV2Report compact select navigation, Ask Assistant, and demo masthead", async () => {
    const user = userEvent.setup();
    const onAskAssistant = vi.fn();
    const report = decodeSummary(bankRaw);

    renderWithProviders(
      <SummaryV2Report
        report={report}
        isDemoMode
        documentMetadata={{
          period_start: "2026-01-01",
          period_end: "2026-03-31",
        }}
        onAskAssistant={onAskAssistant}
      />,
    );

    expect(screen.getByText("Synthetic sample")).toBeInTheDocument();
    const select = screen.getByRole("combobox", { name: "On this report" });
    await user.selectOptions(select, "spending_analysis");
    expect(select.value).toBe("spending_analysis");

    const askButtons = screen.getAllByRole("button", { name: /Ask Assistant/ });
    await user.click(askButtons[0]);
    expect(onAskAssistant).toHaveBeenCalled();

    // Trigger scroll & resize handlers in useReportIndex
    fireEvent.scroll(window);
    fireEvent.resize(window);
  });
});
