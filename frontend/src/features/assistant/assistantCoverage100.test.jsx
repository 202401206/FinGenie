import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { stringify } from "lossless-json";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PreferencesContext } from "../../hooks/usePreferences.js";
import { ToastContext } from "../../hooks/useToast.js";
import { ApiError } from "../../services/api.js";
import * as apiService from "../../services/api.js";
import { requestChatV2, requestSummaryV2 } from "../ai-v2/api.js";
import { FinancialChart } from "../ai-v2/components/FinancialChart.jsx";
import { FinancialTable } from "../ai-v2/components/FinancialTable.jsx";
import { ReportEvidence } from "../ai-v2/components/ReportEvidence.jsx";
import { decodeChat, decodeSummary } from "../ai-v2/contracts.js";
import { createAiCooldown } from "../ai-v2/cooldown.js";
import { compareExact, formatExact } from "../ai-v2/decimal.js";
import { invalidChat, mediaType, readChatEvents } from "../ai-v2/eventStream.js";
import { prepareScenario, scenarioModel, scenarioPercent } from "../ai-v2/scenario.js";
import { AssistantExhibits } from "./AssistantExhibits.jsx";
import { AssistantPage } from "./AssistantPage.jsx";
import { AssistantTurn } from "./AssistantTurn.jsx";
import {
  capabilities,
  capabilityAvailability,
  capabilityHelpQuery,
} from "./capabilities.js";
import { CapabilityExplorer } from "./CapabilityExplorer.jsx";
import { CHAT_DISCLAIMER } from "./chatService.js";
import { createConversation } from "./conversation.js";
import { DEMO_DOCUMENTS } from "./demoChat.js";

const WORKSPACE_ID = "20000000-0000-4000-8000-000000000017";
const DOCUMENT_ID = "30000000-0000-4000-8000-000000000001";
const OTHER_DOC_ID = "30000000-0000-4000-8000-000000000002";

const makeRef = (overrides = {}) => ({
  document_id: DOCUMENT_ID,
  sheet_name: null,
  source_rows: [1],
  field_paths: ["rows[0].amount"],
  ...overrides,
});

const makeScenarioBlock = (overrides = {}) => ({
  id: "scen_1",
  type: "scenario",
  title: "Reduce spending",
  description: "Simulate a debit reduction.",
  scenario_id: "total_debits",
  operation: "reduce_debits_percent_v1",
  target_label: "All debits",
  period: { start: "2025-01-01", end: "2025-01-31" },
  assumptions: ["Based on verified debits."],
  verified_inputs: [
    {
      key: "target_spend",
      label: "Target spend",
      value: "1000",
      unit: "INR",
      calculation_id: "bank_total_debit",
      source_refs: [makeRef()],
    },
    {
      key: "current_total_debit",
      label: "Current total debit",
      value: "1000",
      unit: "INR",
      calculation_id: "bank_total_debit",
      source_refs: [makeRef()],
    },
    {
      key: "current_net_cash_flow",
      label: "Current net cash flow",
      value: "500",
      unit: "INR",
      calculation_id: "bank_net_cash_flow",
      source_refs: [makeRef()],
    },
  ],
  parameters: [
    {
      key: "reduce_percent",
      label: "Reduction (%)",
      type: "number",
      unit: "percent",
      min: "0",
      max: "100",
      step: "0.01",
      default: "10",
      current_value: "10",
    },
  ],
  formulas: ["savings = target * pct / 100"],
  results: [
    {
      key: "estimated_savings",
      label: "Estimated savings",
      value: "100",
      unit: "INR",
      calculation_id: "bank_simulate_scenario",
    },
    {
      key: "projected_total_debit",
      label: "Projected total debit",
      value: "900",
      unit: "INR",
      calculation_id: "bank_simulate_scenario",
    },
    {
      key: "projected_net_cash_flow",
      label: "Projected net cash flow",
      value: "600",
      unit: "INR",
      calculation_id: "bank_simulate_scenario",
    },
  ],
  source_refs: [makeRef()],
  ...overrides,
});

const makeValidChatRaw = (overrides = {}) =>
  stringify({
    version: "2.0",
    text: "Summary answer.",
    blocks: [
      { id: "b1", type: "text", markdown: "Summary answer." },
    ],
    suggestions: [
      { label: "Next", prompt: "Show more details", action_type: "query" },
    ],
    limitations: [],
    disclaimer: CHAT_DISCLAIMER,
    calculation_ids: ["bank_total_debit"],
    source_refs: [
      {
        document_id: DOCUMENT_ID,
        sheet_name: null,
        source_rows: [1],
        field_paths: ["amount"],
      },
    ],
    ...overrides,
  });

const makeSection = (extra = {}) => ({
  status: "available",
  reason: null,
  methodology: "Sum of entries",
  limitations: ["Sample limitation"],
  metrics: [],
  charts: [],
  tables: [],
  ...extra,
});

const makeValidSummaryRaw = (docType = "bank_statement", overrides = {}) => {
  const sections =
    docType === "bank_statement"
      ? {
          cash_flow_trends: makeSection(),
          spending_analysis: makeSection(),
          recurring_payments: makeSection(),
          anomalies_and_duplicates: makeSection(),
          projections_and_runway: makeSection({ status: "partial", reason: "Limited history" }),
        }
      : {
          position_and_reconciliation: makeSection({ reconciled: true }),
          asset_liability_composition: makeSection(),
          liquidity_and_leverage: makeSection({ status: "unavailable", reason: "Missing current liabilities" }),
        };

  return stringify({
    version: "2.0",
    workspace_id: WORKSPACE_ID,
    document_id: DOCUMENT_ID,
    document_type: docType,
    generated_at: "2025-02-01T12:00:00Z",
    currency: "INR",
    executive_assessment: {
      headline: "Healthy position",
      narrative: "Cash flow is positive.",
      health_basis: "Net surplus",
      overall_health: "strong",
      calculation_ids: ["bank_net_cash_flow"],
      source_refs: [],
    },
    metrics: [],
    sections,
    findings: [],
    recommendations: [],
    limitations: [],
    disclaimer: CHAT_DISCLAIMER,
    calculation_ids: ["bank_net_cash_flow"],
    source_refs: [],
    ...overrides,
  });
};

function makeSseStream(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(
          typeof chunk === "string" ? encoder.encode(chunk) : chunk,
        );
      }
      controller.close();
    },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ai-v2/cooldown.js", () => {
  it("tracks deadline, notifies subscribers, extends, and expires", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-01-01T00:00:10Z"));
    const cooldown = createAiCooldown();
    expect(cooldown.getSnapshot()).toBe(0);

    const listener = vi.fn();
    const unsubscribe = cooldown.subscribe(listener);

    cooldown.expire();
    expect(listener).not.toHaveBeenCalled();

    const now = Date.now();
    cooldown.extend(now + 5000);
    expect(cooldown.getSnapshot()).toBe(now + 5000);
    expect(listener).toHaveBeenCalledTimes(1);

    cooldown.extend(now + 3000);
    expect(cooldown.getSnapshot()).toBe(now + 5000);
    expect(listener).toHaveBeenCalledTimes(1);

    cooldown.expire();
    expect(cooldown.getSnapshot()).toBe(now + 5000);

    vi.advanceTimersByTime(5000);
    cooldown.expire();
    expect(cooldown.getSnapshot()).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    cooldown.extend(Date.now() + 1000);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("ai-v2/decimal.js", () => {
  it("compares and formats exact decimals across units and magnitudes", () => {
    expect(compareExact("10.50", "10.5")).toBe(0);
    expect(compareExact("9", "10")).toBe(-1);
    expect(compareExact("11", "10")).toBe(1);

    expect(formatExact(null, "INR")).toBe("—");
    expect(formatExact("0", "INR")).toBe("₹0.00");
    expect(formatExact("-1234567.8", "INR")).toBe("−₹12,34,567.80");
    expect(formatExact("1234567.89", "USD")).toBe("USD 1,234,567.89");
    expect(formatExact("12.5", "percent")).toBe("12.5%");
    expect(formatExact("2.5", "ratio")).toBe("2.5×");
    expect(formatExact("6", "months")).toBe("6 mo");
    expect(formatExact("4", "count")).toBe("4");
    expect(formatExact("1e70", "INR")).toBe("₹1e+70");
    expect(formatExact("-1e-70", "percent")).toBe("−1e-70%");
  });
});

describe("ai-v2/scenario.js", () => {
  it("validates scenarioPercent, scenarioModel, and prepareScenario edge cases", () => {
    expect(scenarioPercent(10)).toBeNull();
    expect(scenarioPercent("101")).toBeNull();
    expect(scenarioPercent("10.123")).toBeNull();
    expect(scenarioPercent(".5")?.toString()).toBe("0.5");
    expect(scenarioPercent("100")?.toString()).toBe("100");

    expect(
      scenarioModel(makeScenarioBlock({ scenario_id: "unknown" })),
    ).toBeNull();
    expect(
      scenarioModel(
        makeScenarioBlock({
          parameters: [
            {
              key: "wrong",
              label: "L",
              type: "number",
              unit: "percent",
              min: "0",
              max: "100",
              step: "0.01",
              default: "10",
              current_value: "10",
            },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      scenarioModel(
        makeScenarioBlock({
          parameters: [
            {
              key: "reduce_percent",
              label: "L",
              type: "number",
              unit: "percent",
              min: "0",
              max: "100",
              step: "0.01",
              default: "10.123",
              current_value: "10",
            },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      scenarioModel(
        makeScenarioBlock({
          scenario_id: "recurring_debits",
          operation: "cancel_recurring_debits_v1",
        }),
      ),
    ).toBeNull();

    const recurringModel = scenarioModel(
      makeScenarioBlock({
        scenario_id: "recurring_debits",
        operation: "cancel_recurring_debits_v1",
        parameters: [],
      }),
    );
    expect(recurringModel.initial).toBeNull();
    expect(recurringModel.calculate(null).estimated_savings).toBe("1000");

    expect(
      scenarioModel(
        makeScenarioBlock({
          verified_inputs: [
            {
              key: "target_spend",
              label: "Target",
              value: "0",
              unit: "INR",
              calculation_id: "c",
              source_refs: [],
            },
            {
              key: "current_total_debit",
              label: "Debit",
              value: "100",
              unit: "INR",
              calculation_id: "c",
              source_refs: [],
            },
            {
              key: "current_net_cash_flow",
              label: "Net",
              value: "0",
              unit: "INR",
              calculation_id: "c",
              source_refs: [],
            },
          ],
        }),
      ),
    ).toBeNull();

    expect(
      scenarioModel(
        makeScenarioBlock({
          verified_inputs: [
            {
              key: "target_spend",
              label: "Target",
              value: "1e5000",
              unit: "INR",
              calculation_id: "c",
              source_refs: [],
            },
            {
              key: "current_total_debit",
              label: "Debit",
              value: "1e5000",
              unit: "INR",
              calculation_id: "c",
              source_refs: [],
            },
            {
              key: "current_net_cash_flow",
              label: "Net",
              value: "0",
              unit: "INR",
              calculation_id: "c",
              source_refs: [],
            },
          ],
        }),
      ),
    ).toBeNull();

    const valid = prepareScenario(makeScenarioBlock());
    expect(valid).not.toBeNull();
    expect(valid.calculate("bad")).toBeNull();
    expect(valid.calculate("100").estimated_savings).toBe("1000");

    expect(
      prepareScenario(
        makeScenarioBlock({
          results: [
            {
              key: "estimated_savings",
              label: "Estimated savings",
              value: "999",
              unit: "INR",
              calculation_id: "c",
            },
            {
              key: "projected_total_debit",
              label: "Projected",
              value: "900",
              unit: "INR",
              calculation_id: "c",
            },
            {
              key: "projected_net_cash_flow",
              label: "Net",
              value: "600",
              unit: "INR",
              calculation_id: "c",
            },
          ],
        }),
      ),
    ).toBeNull();
  });
});

describe("ai-v2/contracts.js", () => {
  it("decodes valid bank_statement and balance_sheet summaries and chat blocks", () => {
    const bankSummary = decodeSummary(makeValidSummaryRaw("bank_statement"), {
      workspaceId: WORKSPACE_ID,
      documentId: DOCUMENT_ID,
      documentType: "bank_statement",
    });
    expect(bankSummary.document_type).toBe("bank_statement");

    const balanceSummary = decodeSummary(
      makeValidSummaryRaw("balance_sheet", {
        findings: [
          {
            id: "f1",
            title: "Finding",
            explanation: "Details",
            importance: "high",
            category: "liquidity",
            supporting_metrics: [{ label: "Ratio", value: 1.5, unit: "ratio" }],
            calculation_ids: ["c1"],
            source_refs: [],
          },
        ],
        recommendations: [
          {
            id: "r1",
            title: "Rec",
            action: "Act",
            reasoning: "Because",
            priority: "medium",
            potential_impact: { value: 500, unit: "INR", basis: "monthly" },
            calculation_ids: ["c1"],
            source_refs: [],
          },
          {
            id: "r2",
            title: "Rec 2",
            action: "Act 2",
            reasoning: "Because 2",
            priority: "low",
            potential_impact: null,
            calculation_ids: [],
            source_refs: [],
          },
        ],
      }),
    );
    expect(balanceSummary.sections.position_and_reconciliation.reconciled).toBe(
      true,
    );

    const chat = decodeChat(
      makeValidChatRaw({
        blocks: [
          { id: "b1", type: "text", markdown: "Hello" },
          {
            id: "b2",
            type: "metrics",
            title: "KPIs",
            items: [
              {
                id: "m1",
                label: "Months",
                description: "Runway",
                unit: "months",
                value: 3,
                status: "available",
                reason: null,
                calculation_id: "c1",
                source_refs: [],
              },
            ],
          },
          {
            id: "b3",
            type: "chart",
            chart: {
              id: "c1",
              title: "Chart",
              chart_type: "pie",
              unit: "INR",
              status: "available",
              reason: null,
              labels: ["A"],
              series: [
                {
                  key: "s1",
                  label: "S1",
                  data: [100],
                  percentages: [100],
                },
              ],
              calculation_id: "c1",
              source_refs: [],
            },
          },
          {
            id: "b4",
            type: "table",
            table: {
              id: "t1",
              title: "Table",
              status: "available",
              reason: null,
              columns: [
                { key: "d", label: "Date", type: "date", unit: null },
                { key: "ok", label: "Ok", type: "boolean", unit: null },
                { key: "amt", label: "Amt", type: "currency", unit: "INR" },
                { key: "pct", label: "Pct", type: "percent", unit: "percent" },
              ],
              rows: [
                {
                  d: "2025-01-15",
                  ok: true,
                  amt: 100,
                  pct: 50,
                  source_refs: [],
                },
              ],
              calculation_id: "c1",
              source_refs: [],
            },
          },
          {
            id: "b5",
            type: "transactions",
            title: "Txns",
            currency: "INR",
            total_count: 1,
            items: [
              {
                date: "2025-01-15",
                description: "Coffee",
                amount: 50,
                direction: "debit",
                category: null,
                flags: [],
                source_ref: null,
              },
            ],
            calculation_id: "c1",
          },
          {
            id: "b6",
            type: "findings",
            items: [],
          },
          {
            id: "b7",
            type: "recommendations",
            items: [],
          },
          {
            id: "b8",
            type: "unavailable",
            topic: "Missing",
            status: "unavailable",
            reason: "No data",
            limitations: [],
          },
        ],
      }),
      { documentId: DOCUMENT_ID },
    );
    expect(chat.blocks).toHaveLength(8);
  });

  it("rejects malformed summary and chat payloads", () => {
    expect(() =>
      decodeSummary(makeValidSummaryRaw("bank_statement"), {
        workspaceId: WORKSPACE_ID,
        documentId: DOCUMENT_ID,
        documentType: "balance_sheet",
      }),
    ).toThrow(TypeError);

    expect(() =>
      decodeChat(
        makeValidChatRaw({
          blocks: [{ id: "b1", type: "unknown_block" }],
        }),
        { documentId: DOCUMENT_ID },
      ),
    ).toThrow(TypeError);

    expect(() =>
      decodeChat(
        makeValidChatRaw({
          blocks: [
            {
              id: "b1",
              type: "table",
              table: {
                id: "t1",
                title: "Bad date",
                status: "available",
                reason: null,
                columns: [{ key: "d", label: "Date", type: "date", unit: null }],
                rows: [{ d: "2025-02-30" }],
                calculation_id: "c1",
                source_refs: [],
              },
            },
          ],
        }),
        { documentId: DOCUMENT_ID },
      ),
    ).toThrow(TypeError);

    expect(() =>
      decodeChat(
        makeValidChatRaw({
          blocks: [
            {
              id: "b1",
              type: "chart",
              chart: {
                id: "c1",
                title: "Bad pie",
                chart_type: "donut",
                unit: "INR",
                status: "available",
                reason: null,
                labels: ["A"],
                series: [{ key: "s1", label: "S1", data: [-5], percentages: null }],
                calculation_id: "c1",
                source_refs: [],
              },
            },
          ],
        }),
        { documentId: DOCUMENT_ID },
      ),
    ).toThrow(TypeError);
  });
});

describe("ai-v2/eventStream.js and ai-v2/api.js", () => {
  it("parses mediaType and handles SSE progress, done, error, and failure modes", async () => {
    const res = new Response("", {
      headers: { "content-type": "Text/Event-Stream; charset=utf-8" },
    });
    expect(mediaType(res)).toBe("text/event-stream");
    expect(invalidChat().code).toBe("invalid_chat_response");

    const onProgress = vi.fn();
    const validChatObj = JSON.parse(makeValidChatRaw());
    const sse = new Response(
      makeSseStream([
        'event: status\ndata: {"stage":"retrieving_data"}\r\n\r',
        '\nevent: tool_start\ndata: {"tool":"bank_total_debit"}\n\n',
        'event: tool_result\ndata: {"tool":"unknown_tool","status":"unavailable"}\n\n',
        'event: tool_result\ndata: {"tool":"bank_total_debit","status":"ok"}\n\n',
        'event: verifying\ndata: {}\n\n',
        'event: ignored_custom\ndata: {}\n\n',
        `event: done\ndata: ${JSON.stringify(validChatObj)}\n\n`,
      ]),
      { headers: { "content-type": "text/event-stream" } },
    );

    const decoded = await readChatEvents(sse, {
      documentId: DOCUMENT_ID,
      onProgress,
    });
    expect(decoded.text).toBe("Summary answer.");
    expect(onProgress).toHaveBeenCalledWith("Workspace document loaded");
    expect(onProgress).toHaveBeenCalledWith("Checking total debits");
    expect(onProgress).toHaveBeenCalledWith("No result for workspace analysis");
    expect(onProgress).toHaveBeenCalledWith("Finished checking total debits");
    expect(onProgress).toHaveBeenCalledWith("Verifying figures and evidence");

    await expect(
      readChatEvents(
        new Response("{}", { headers: { "content-type": "application/json" } }),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ code: "invalid_chat_response" });

    await expect(
      readChatEvents(
        new Response(
          makeSseStream([
            'event: error\ndata: {"code":"rate_limit_exceeded","message":"Slow down"}\n\n',
          ]),
          { headers: { "content-type": "text/event-stream" } },
        ),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ status: 429, code: "rate_limit_exceeded" });

    await expect(
      readChatEvents(
        new Response(
          makeSseStream([
            'event: error\ndata: {"code":"mystery","message":"Oops"}\n\n',
          ]),
          { headers: { "content-type": "text/event-stream" } },
        ),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ status: 502, code: "chat_unavailable" });

    await expect(
      readChatEvents(
        new Response(
          makeSseStream(['event: error\ndata: {"code":123}\n\n']),
          { headers: { "content-type": "text/event-stream" } },
        ),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ code: "invalid_chat_response" });

    await expect(
      readChatEvents(
        new Response(makeSseStream([new Uint8Array([0xff, 0xfe])]), {
          headers: { "content-type": "text/event-stream" },
        }),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ code: "invalid_chat_response" });

    await expect(
      readChatEvents(
        new Response(makeSseStream(['event: status\ndata: {"stage":"x"}\n\n']), {
          headers: { "content-type": "text/event-stream" },
        }),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ code: "interrupted_chat_stream" });

    await expect(
      readChatEvents(
        new Response(
          new ReadableStream({
            pull() {
              return Promise.reject(new Error("network drop"));
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ code: "interrupted_chat_stream" });

    const bigFrame = `event: status\ndata: ${"a".repeat(4 * 1024 * 1024 + 5)}\n\n`;
    await expect(
      readChatEvents(
        new Response(makeSseStream([bigFrame]), {
          headers: { "content-type": "text/event-stream" },
        }),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ code: "invalid_chat_response" });
  });

  it("handles requestSummaryV2 and requestChatV2 validation and transports", async () => {
    const scope = { workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID };
    await expect(requestSummaryV2(scope, undefined, "")).rejects.toMatchObject({
      status: 401,
    });

    const spy = vi.spyOn(apiService, "apiRequestRaw");
    spy.mockResolvedValueOnce(
      new Response("not json", { headers: { "content-type": "text/plain" } }),
    );
    await expect(
      requestSummaryV2(scope, undefined, "tok"),
    ).rejects.toMatchObject({ code: "invalid_summary_response" });

    spy.mockResolvedValueOnce(
      new Response("{bad", { headers: { "content-type": "application/json" } }),
    );
    await expect(
      requestSummaryV2(scope, undefined, "tok"),
    ).rejects.toMatchObject({ code: "invalid_summary_response" });

    spy.mockResolvedValueOnce(
      new Response(makeValidSummaryRaw("bank_statement"), {
        headers: { "content-type": "application/json" },
      }),
    );
    const summary = await requestSummaryV2(scope, undefined, "tok");
    expect(summary.workspace_id).toBe(WORKSPACE_ID);

    await expect(
      requestChatV2({ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      requestChatV2({ token: "tok", workspaceId: "", documentId: DOCUMENT_ID }),
    ).rejects.toMatchObject({ status: 404 });

    spy.mockResolvedValueOnce(
      new Response("bad", { headers: { "content-type": "text/plain" } }),
    );
    await expect(
      requestChatV2({
        workspaceId: WORKSPACE_ID,
        documentId: DOCUMENT_ID,
        token: "tok",
        message: "hi",
        transport: "json",
      }),
    ).rejects.toMatchObject({ code: "invalid_chat_response" });

    spy.mockResolvedValueOnce(
      new Response("{}", { headers: { "content-type": "application/json" } }),
    );
    await expect(
      requestChatV2({
        workspaceId: WORKSPACE_ID,
        documentId: DOCUMENT_ID,
        token: "tok",
        message: "hi",
        transport: "json",
      }),
    ).rejects.toMatchObject({ code: "invalid_chat_response" });

    spy.mockResolvedValueOnce(
      new Response(makeValidChatRaw(), {
        headers: { "content-type": "application/json" },
      }),
    );
    const jsonChat = await requestChatV2({
      workspaceId: WORKSPACE_ID,
      documentId: DOCUMENT_ID,
      token: "tok",
      message: "hi",
      transport: "json",
    });
    expect(jsonChat.text).toBe("Summary answer.");

    spy.mockResolvedValueOnce(
      new Response(
        makeSseStream([`event: done\ndata: ${makeValidChatRaw()}\n\n`]),
        { headers: { "content-type": "text/event-stream" } },
      ),
    );
    const streamChat = await requestChatV2({
      workspaceId: WORKSPACE_ID,
      documentId: DOCUMENT_ID,
      token: "tok",
      message: "hi",
      transport: "stream",
    });
    expect(streamChat.text).toBe("Summary answer.");
  });
});

describe("ai-v2/components (ReportEvidence, FinancialTable, FinancialChart)", () => {
  it("renders ReportEvidence in demo, live, non-bank, and multi-row modes", async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(
      <MemoryRouter>
        <ReportEvidence
          context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
        />
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();

    const onInspectSource = vi.fn();
    const manyRows = Array.from({ length: 18 }, (_, i) => i + 1);
    rerender(
      <MemoryRouter>
        <ReportEvidence
          calculationIds={["calc_a", "calc_a"]}
          sourceRefs={[
            makeRef({ document_id: OTHER_DOC_ID }),
            makeRef({
              sheet_name: "Sheet1",
              source_rows: manyRows,
              field_paths: ["a", "b"],
            }),
          ]}
          context={{
            workspaceId: WORKSPACE_ID,
            documentId: DOCUMENT_ID,
            bank: true,
            demo: true,
            canInspectSource: (r) => r <= 3,
            onInspectSource,
          }}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByText("Sources and calculation"));
    expect(screen.getByText("Sheet Sheet1")).toBeInTheDocument();
    expect(screen.getByText(/· 2 more/)).toBeInTheDocument();
    expect(screen.getByText("Parsed fields (2)")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Inspect source row 1" }),
    );
    expect(onInspectSource).toHaveBeenCalledWith(1);

    await user.click(screen.getByText("More source rows (2)"));
    await user.click(
      screen.getByRole("button", { name: "Inspect source row 2" }),
    );
    expect(onInspectSource).toHaveBeenCalledWith(2);

    rerender(
      <MemoryRouter>
        <ReportEvidence
          sourceRefs={[makeRef()]}
          context={{
            workspaceId: "",
            documentId: DOCUMENT_ID,
            bank: true,
            demo: false,
          }}
        />
      </MemoryRouter>,
    );
    expect(
      screen.queryByRole("link", { name: /Inspect source row/ }),
    ).not.toBeInTheDocument();
  });

  it("renders FinancialTable sorting, nulls, expansion, and empty states", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <FinancialTable
        table={{
          id: "t0",
          title: "Empty Table",
          columns: [{ key: "name", label: "Name", type: "string" }],
          rows: [],
          reason: null,
        }}
      />,
    );
    expect(
      screen.getByText("No matching entries in this report."),
    ).toBeInTheDocument();

    const rows = [
      { name: "Beta", amt: "200", ok: true, d: "2025-01-02", source_refs: [makeRef()] },
      { name: "Alpha", amt: null, ok: false, d: "2025-01-01", source_refs: [] },
      { name: "Gamma", amt: "100", ok: true, d: "2025-01-03", source_refs: [] },
      { name: "Delta", amt: null, ok: false, d: "2025-01-04", source_refs: [] },
      { name: "Epsilon", amt: "50", ok: true, d: "2025-01-05", source_refs: [] },
      { name: "Zeta", amt: "300", ok: false, d: "2025-01-06", source_refs: [] },
      { name: "Eta", amt: "400", ok: true, d: "2025-01-07", source_refs: [] },
    ];
    rerender(
      <MemoryRouter>
        <FinancialTable
          showTitle={false}
          context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID, bank: true }}
          table={{
            id: "t1",
            title: "Transactions",
            calculation_id: "calc_1",
            source_refs: [makeRef()],
            columns: [
              { key: "name", label: "Name", type: "string" },
              { key: "amt", label: "Amount", type: "currency", unit: "INR" },
              { key: "ok", label: "Active", type: "boolean" },
              { key: "d", label: "Date", type: "date" },
            ],
            rows,
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("Yes").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No").length).toBeGreaterThan(0);
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);

    const amtBtn = screen.getByRole("button", { name: /Amount/ });
    await user.click(amtBtn);
    await user.click(amtBtn);
    const nameBtn = screen.getByRole("button", { name: /Name/ });
    await user.click(nameBtn);

    const expandBtn = screen.getByRole("button", { name: "Show all 7 rows" });
    await user.click(expandBtn);
    expect(
      screen.getByRole("button", { name: "Show fewer rows" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show fewer rows" }));
  });

  it("renders FinancialChart for unavailable, bar, area, line, pie, and donut charts", async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(
      <FinancialChart
        chart={{
          id: "c0",
          title: "No Chart",
          status: "unavailable",
          reason: null,
          chart_type: "bar",
          unit: "INR",
          labels: [],
          series: [],
        }}
      />,
    );
    expect(
      screen.getByText("No verified values are available for this chart."),
    ).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <FinancialChart
          context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
          chart={{
            id: "c1",
          title: "Area Trend",
          status: "available",
          chart_type: "area",
          unit: "INR",
          labels: ["Jan", "Feb", "Mar", "Apr"],
          series: [
            { key: "s1", label: "Flow", data: ["100", null, "200", "-50"] },
          ],
          calculation_id: "calc_1",
          source_refs: [],
        }}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector("polygon.fg-v2-area")).not.toBeNull();
    const rects = container.querySelectorAll("rect[fill='transparent']");
    fireEvent.pointerEnter(rects[2]);
    fireEvent.click(rects[3]);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Inspect area trend" }),
      "0",
    );

    rerender(
      <MemoryRouter>
        <FinancialChart
          context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
          chart={{
            id: "c2",
          title: "Single Point",
          status: "available",
          chart_type: "bar",
          unit: "INR",
          labels: ["Only"],
          series: [{ key: "s1", label: "Same", data: ["100"] }],
          calculation_id: "calc_1",
          source_refs: [],
        }}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector("rect")).not.toBeNull();

    rerender(
      <MemoryRouter>
        <FinancialChart
          context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
          chart={{
            id: "c3",
          title: "Composition",
          status: "available",
          chart_type: "pie",
          unit: "INR",
          labels: ["Rent", "Zero", "Food"],
          series: [
            {
              key: "s1",
              label: "Primary",
              data: ["70", "0", "30"],
              percentages: ["70", "0", "30"],
            },
            {
              key: "s2",
              label: "Secondary",
              data: ["50", "0", "50"],
              percentages: null,
            },
          ],
          calculation_id: "calc_1",
          source_refs: [],
        }}
        />
      </MemoryRouter>,
    );

    await user.selectOptions(screen.getByLabelText("Series"), "1");
    const circles = container.querySelectorAll("circle.fg-v2-arc");
    fireEvent.pointerEnter(circles[1]);
    fireEvent.click(circles[0]);
    await user.click(screen.getByRole("button", { name: /Food/ }));
  });
});

describe("assistant/capabilities.js and CapabilityExplorer.jsx", () => {
  it("evaluates capabilityHelpQuery and capabilityAvailability", () => {
    expect(capabilityHelpQuery("/help")).toBe("");
    expect(capabilityHelpQuery("/tools cash flow")).toBe("cash flow");
    expect(capabilityHelpQuery("What can you do?")).toBe("");
    expect(capabilityHelpQuery("What were my total debits?")).toBeNull();

    const calcTool = capabilities.find((t) => t.id === "financial_calculator");
    const debitTool = capabilities.find((t) => t.id === "bank_total_debit");
    const queryTool = capabilities.find((t) => t.id === "bank_query_transactions");
    const projTool = capabilities.find((t) => t.id === "bank_projections");
    const ratioTool = capabilities.find(
      (t) => t.id === "balance_sheet_current_ratio",
    );

    expect(
      capabilityAvailability(calcTool, { version: "2.0" }).label,
    ).toBe("V1 only");
    expect(
      capabilityAvailability(debitTool, { version: "2.0", documentType: "" })
        .label,
    ).toBe("Choose a document");
    expect(
      capabilityAvailability(debitTool, {
        version: "2.0",
        documentType: "balance_sheet",
      }).label,
    ).toBe("Bank statements only");
    expect(
      capabilityAvailability(ratioTool, {
        version: "2.0",
        documentType: "bank_statement",
      }).label,
    ).toBe("Balance sheets only");
    expect(
      capabilityAvailability(queryTool, {
        version: "2.0",
        documentType: "bank_statement",
        demo: true,
      }).label,
    ).toBe("Unavailable in this demo");
    expect(
      capabilityAvailability(projTool, {
        version: "2.0",
        documentType: "bank_statement",
        demo: true,
        demoSample: "partial",
      }).label,
    ).toBe("Unavailable in this demo");
    expect(
      capabilityAvailability(ratioTool, {
        version: "2.0",
        documentType: "balance_sheet",
        demo: true,
        demoSample: "unreconciled",
      }).label,
    ).toBe("Unreconciled sample");
    expect(
      capabilityAvailability(debitTool, {
        version: "2.0",
        documentType: "bank_statement",
      }).available,
    ).toBe(true);
  });

  it("renders CapabilityExplorer search, filter, prefill, and close", async () => {
    const user = userEvent.setup();
    const onPrompt = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <CapabilityExplorer
        query=""
        documentType="bank_statement"
        version="2.0"
        demo={false}
        canPrefill={true}
        onPrompt={onPrompt}
        onClose={onClose}
      />,
    );

    await user.click(screen.getByLabelText("Tools for this document"));
    const search = screen.getByLabelText("Search tools");
    await user.type(search, "debits");
    await user.click(
      screen.getByRole("button", {
        name: "What were my total debits for this statement?",
      }),
    );
    expect(onPrompt).toHaveBeenCalledWith(
      "What were my total debits for this statement?",
    );

    await user.clear(search);
    await user.type(search, "zzzznonexistent");
    expect(
      screen.getByText("Try a different search or show tools for all documents."),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Close Assistant tools" }),
    );
    expect(onClose).toHaveBeenCalled();

    rerender(
      <CapabilityExplorer
        query=""
        documentType=""
        version="1.0"
        demo={false}
        canPrefill={false}
        onPrompt={onPrompt}
        onClose={onClose}
      />,
    );
    expect(
      screen.queryByLabelText("Tools for this document"),
    ).not.toBeInTheDocument();
  });
});

describe("assistant/AssistantExhibits.jsx and AssistantTurn.jsx", () => {
  it("renders all scenario states and unavailable block in AssistantExhibits", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AssistantExhibits
          Text={({ text }) => <p>{text}</p>}
          context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
          blocks={[
            { id: "t1", type: "text", markdown: "Standalone note" },
            {
              ...makeScenarioBlock({ id: "s_valid" }),
            },
            {
              ...makeScenarioBlock({
                id: "s_bad",
                period: null,
                assumptions: [],
                operation: "unknown_op",
              }),
            },
            {
              id: "u1",
              type: "unavailable",
              topic: "Forecast",
              status: "unavailable",
              reason: "Not enough months",
              limitations: ["Need 3 months"],
            },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Standalone note")).toBeInTheDocument();
    expect(screen.getByText(/Reporting period unavailable/)).toBeInTheDocument();
    expect(
      screen.getByText(/This scenario could not be reproduced locally/),
    ).toBeInTheDocument();
    expect(screen.getByText("Need 3 months")).toBeInTheDocument();

    const input = screen.getByLabelText("Reduction (%)");
    fireEvent.change(screen.getByLabelText("Adjust reduction"), {
      target: { value: "25" },
    });
    expect(input).toHaveValue("25");
    await user.clear(input);
    await user.type(input, "bad");
    expect(input).toHaveAttribute("aria-invalid", "true");
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(input).toHaveValue("10");
  });

  it("renders V1 and V2 AssistantTurn states, formatting, copy, retry, and activity", async () => {
    const user = userEvent.setup();
    const notify = vi.fn();
    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const onEdit = vi.fn();
    const onRetry = vi.fn();
    const onRegenerate = vi.fn();

    const { rerender } = render(
      <MemoryRouter>
        <ToastContext.Provider value={notify}>
          <AssistantTurn
            document={{ id: DOCUMENT_ID, original_filename: "stmt.csv" }}
            context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
            onEdit={onEdit}
            onRetry={onRetry}
            onRegenerate={onRegenerate}
            turn={{
              id: "1",
              revision: 1,
              message: "Show totals",
              status: "answered",
              activity: ["Loaded document", "Completed"],
              response: {
                version: "1.0",
                text: "# Heading\n\n- **Bold** item\n- `code` item\n\nLine 1\nLine 2",
                disclaimer: "Custom V1 disclaimer",
                source_refs: [
                  makeRef({
                    sheet_name: "Main",
                    source_rows: [2, 3],
                    field_paths: ["a"],
                  }),
                  makeRef({ document_id: OTHER_DOC_ID, source_rows: [9] }),
                ],
                calculation_ids: ["bank_total_debit", "custom_calc"],
              },
            }}
          />
        </ToastContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Heading" })).toBeInTheDocument();
    expect(screen.getByText("Bold")).toBeInTheDocument();
    expect(screen.getByText("Custom V1 disclaimer")).toBeInTheDocument();
    expect(screen.getByText("Answer evidence")).toBeInTheDocument();
    expect(screen.getByText("Processing activity")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy response" }));
    expect(notify).toHaveBeenCalledWith("Could not copy the response.", "error");

    rerender(
      <MemoryRouter>
        <ToastContext.Provider value={notify}>
          <AssistantTurn
            document={{ id: DOCUMENT_ID, original_filename: "stmt.csv" }}
            context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
            onEdit={onEdit}
            onRetry={onRetry}
            turn={{
              id: "2",
              revision: 2,
              message: "Retry me",
              status: "pending",
              activity: [],
              response: {
                version: "2.0",
                text: "No data",
                blocks: [
                  {
                    id: "u1",
                    type: "unavailable",
                    topic: "Topic",
                    status: "unavailable",
                    reason: "No data",
                    limitations: [],
                  },
                ],
                limitations: ["Extra note"],
                disclaimer: "Custom V2 disclaimer",
                source_refs: [],
                calculation_ids: [],
              },
            }}
          />
        </ToastContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText("Waiting for the revised answer…")).toBeInTheDocument();
    expect(screen.getByText("Extra note")).toBeInTheDocument();
    expect(screen.getByText("Custom V2 disclaimer")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ToastContext.Provider value={notify}>
          <AssistantTurn
            document={{ id: DOCUMENT_ID, original_filename: "stmt.csv" }}
            context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
            onEdit={onEdit}
            onRetry={onRetry}
            turn={{
              id: "2",
              revision: 2,
              message: "Retry me",
              status: "failed",
              activity: [],
              failure: { message: "Timed out", retryable: true },
              response: {
                version: "2.0",
                text: "Old",
                blocks: [],
                limitations: [],
                disclaimer: CHAT_DISCLAIMER,
                source_refs: [],
                calculation_ids: [],
              },
            }}
          />
        </ToastContext.Provider>
      </MemoryRouter>,
    );

    await user.click(
      screen.getByRole("button", { name: "Retry regeneration" }),
    );
    expect(onRetry).toHaveBeenCalled();
  });
});

describe("assistant/AssistantPage.jsx", () => {
  const renderPage = (props = {}) => {
    const chat =
      props.conversation ?? createConversation({ retryAt: 0 }, WORKSPACE_ID, props.version ?? "2.0");
    return render(
      <MemoryRouter>
        <PreferencesContext.Provider
          value={{ interface: { privacy: Boolean(props.privacy) } }}
        >
          <ToastContext.Provider value={vi.fn()}>
            <AssistantPage
              conversation={chat}
              version="2.0"
              workspaceId={WORKSPACE_ID}
              document={{
                ...DEMO_DOCUMENTS.bank_statement,
                id: DOCUMENT_ID,
                status: "parsed",
              }}
              documentType="bank_statement"
              token="tok"
              {...props}
            />
          </ToastContext.Provider>
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
  };

  beforeEach(() => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
  });

  it("renders all documentStatus unavailable states and action callbacks", async () => {
    const user = userEvent.setup();
    const onChooseDocument = vi.fn();
    const onRetryDocument = vi.fn();

    const { rerender } = renderPage({
      workspaceId: "",
      onChooseDocument,
    });
    expect(screen.getByText("Start with a document")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Open Documents/i }));
    expect(onChooseDocument).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AssistantPage
            conversation={createConversation({ retryAt: 0 }, WORKSPACE_ID, "2.0")}
            version="2.0"
            workspaceId={WORKSPACE_ID}
            document={null}
            loading={true}
            documentType="bank_statement"
            token="tok"
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Loading your document")).toBeInTheDocument();

    const cases = [
      {
        props: { documentError: new ApiError(500, "server_error", "Boom"), onRetryDocument },
        title: "Document unavailable",
        action: "Reload document",
        cb: onRetryDocument,
      },
      {
        props: { document: null, loading: false },
        title: "No document in this workspace",
      },
      {
        props: { document: { id: DOCUMENT_ID, status: "failed" } },
        title: "Document processing failed",
      },
      {
        props: { document: { id: DOCUMENT_ID, status: "processing" } },
        title: "Your document is processing",
      },
      {
        props: { document: { id: "", status: "parsed" } },
        title: "Document unavailable",
      },
      {
        props: {
          document: { id: DOCUMENT_ID, status: "parsed" },
          documentType: "unknown_type",
        },
        title: "Choose a supported document",
      },
    ];

    for (const c of cases) {
      rerender(
        <MemoryRouter>
          <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
            <AssistantPage
              conversation={createConversation({ retryAt: 0 }, WORKSPACE_ID, "2.0")}
              version="2.0"
              workspaceId={WORKSPACE_ID}
              document={{ id: DOCUMENT_ID, status: "parsed" }}
              documentType="bank_statement"
              token="tok"
              {...c.props}
            />
          </PreferencesContext.Provider>
        </MemoryRouter>,
      );
      expect(screen.getByText(c.title)).toBeInTheDocument();
      if (c.action) {
        await user.click(screen.getByRole("button", { name: c.action }));
        expect(c.cb).toHaveBeenCalled();
      }
    }
  });

  it("handles blocked auth/workspace states, cooldown timer, summaryQuestion, and /tools explorer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onSummaryQuestionUsed = vi.fn();
    const chat = createConversation(
      { retryAt: Date.now() + 75000 },
      WORKSPACE_ID,
      "2.0",
    );

    const { rerender } = renderPage({
      conversation: chat,
      summaryQuestion: "Summarize my cash flow",
      onSummaryQuestionUsed,
    });

    expect(onSummaryQuestionUsed).toHaveBeenCalled();
    const composer = screen.getByRole("textbox", { name: "Your question" });
    expect(composer).toHaveValue("Summarize my cash flow");
    expect(screen.getByText(/Try again in 2 min/)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(20000);
    });
    expect(screen.getByText(/Try again in 55s/)).toBeInTheDocument();

    await user.clear(composer);
    await user.type(composer, "/tools debits{Enter}");
    expect(
      screen.getByRole("heading", { name: "Assistant tools" }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Close Assistant tools" }),
    );
    expect(composer).toHaveFocus();

    await user.click(screen.getByRole("button", { name: /Tools/i }));
    await user.click(
      screen.getByRole("button", {
        name: "What were my total debits for this statement?",
      }),
    );
    expect(composer).toHaveValue(
      "What were my total debits for this statement?",
    );

    const blockedSnapshot = {
      ...chat.getSnapshot(),
      blocked: { block: "auth", message: "Session expired" },
    };
    rerender(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <AssistantPage
            conversation={{
              ...chat,
              getSnapshot: () => blockedSnapshot,
            }}
            version="2.0"
            workspaceId={WORKSPACE_ID}
            document={{ id: DOCUMENT_ID, status: "parsed" }}
            documentType="bank_statement"
            token="tok"
          />
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Sign in again to continue")).toBeInTheDocument();
  });

  it("handles history drawer, scroll jump, composer keys, demo controls, and V1/V2 asks", async () => {
    const user = userEvent.setup();
    const chat = createConversation({ retryAt: 0 }, WORKSPACE_ID, "2.0");
    chat.send("First question", async () => decodeChat(makeValidChatRaw(), { documentId: DOCUMENT_ID }));
    await Promise.resolve();

    renderPage({
      conversation: chat,
      demo: true,
      demoSample: "normal",
    });

    await user.click(screen.getByRole("button", { name: "Open chat history" }));
    const collapseButtons = screen.getAllByRole("button", {
      name: "Collapse chat history",
    });
    expect(collapseButtons.length).toBeGreaterThan(0);
    await user.click(collapseButtons[0]);

    await user.click(screen.getByRole("button", { name: "New chat" }));
    expect(screen.getByText("Explore your statement")).toBeInTheDocument();

    await user.click(screen.getByText("Demo developer controls"));
    await user.selectOptions(
      screen.getByLabelText("Next demo response"),
      "replay",
    );
    await user.selectOptions(
      screen.getByLabelText("Sample question"),
      screen.getAllByRole("option")[2].value,
    );

    const composer = screen.getByRole("textbox", { name: "Your question" });
    await user.type(composer, "Line1{Shift>}{Enter}{/Shift}Line2");
    expect(composer.value).toContain("\n");

    const viewport = screen.getByLabelText("Conversation");
    Object.defineProperty(viewport, "scrollHeight", { value: 500, configurable: true });
    Object.defineProperty(viewport, "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(viewport, "scrollTop", { value: 0, writable: true, configurable: true });
    await act(async () => {
      chat.send("Second", async () => decodeChat(makeValidChatRaw(), { documentId: DOCUMENT_ID }));
      await Promise.resolve();
    });
    viewport.scrollTop = 0;
    fireEvent.scroll(viewport);
    const jump = screen.getByRole("button", { name: /Jump to latest/i });
    await user.click(jump);
    expect(viewport.scrollTop).toBe(500);

    await user.click(screen.getByRole("button", { name: "Edit question" }));
    expect(screen.getByText("Editing a question")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByText("Editing a question")).not.toBeInTheDocument();
  });

  it("covers remaining branches in eventStream, contracts, ReportEvidence, FinancialChart, AssistantExhibits, AssistantTurn, and AssistantPage", async () => {
    const user = userEvent.setup();

    // 1. eventStream: array data & buffer > maxFrame without boundary
    await expect(
      readChatEvents(
        new Response(makeSseStream(["event: status\ndata: []\n\n"]), {
          headers: { "content-type": "text/event-stream" },
        }),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ code: "invalid_chat_response" });

    await expect(
      readChatEvents(
        new Response(
          makeSseStream(["event: status\ndata: " + "x".repeat(4 * 1024 * 1024 + 5)]),
          { headers: { "content-type": "text/event-stream" } },
        ),
        { documentId: DOCUMENT_ID },
      ),
    ).rejects.toMatchObject({ code: "invalid_chat_response" });

    // 2. contracts: scenario block & transaction source_ref in decodeChat
    const scenChat = decodeChat(
      makeValidChatRaw({
        blocks: [
          {
            ...makeScenarioBlock({ id: "sc_1" }),
            verified_inputs: makeScenarioBlock().verified_inputs.map((v) => ({
              ...v,
              value: 1000,
            })),
            parameters: [
              {
                key: "reduce_percent",
                label: "Reduction (%)",
                type: "number",
                unit: "percent",
                min: 0,
                max: 100,
                step: 0.01,
                default: 10,
                current_value: 10,
              },
            ],
            results: [
              {
                key: "estimated_savings",
                label: "Estimated savings",
                value: 100,
                unit: "INR",
                calculation_id: "c1",
              },
              {
                key: "projected_total_debit",
                label: "Projected total debit",
                value: 900,
                unit: "INR",
                calculation_id: "c1",
              },
              {
                key: "projected_net_cash_flow",
                label: "Projected net cash flow",
                value: 600,
                unit: "INR",
                calculation_id: "c1",
              },
            ],
          },
          {
            id: "tx_1",
            type: "transactions",
            title: "Txns",
            currency: "INR",
            total_count: 1,
            items: [
              {
                date: "2025-01-15",
                description: "Rent",
                amount: 500,
                direction: "debit",
                category: "Housing",
                flags: ["large"],
                source_ref: makeRef({ sheet_name: "Main", source_rows: [4] }),
              },
            ],
            calculation_id: "c1",
          },
        ],
      }),
      { documentId: DOCUMENT_ID },
    );
    expect(scenChat.blocks).toHaveLength(2);

    // 3. ReportEvidence live link
    const { unmount: unmountEv } = render(
      <MemoryRouter>
        <ReportEvidence
          sourceRefs={[makeRef()]}
          context={{
            workspaceId: WORKSPACE_ID,
            documentId: DOCUMENT_ID,
            bank: true,
            demo: false,
          }}
        />
      </MemoryRouter>,
    );
    await user.click(screen.getByText("Sources and calculation"));
    expect(
      screen.getByRole("link", { name: "Inspect source row 1" }),
    ).toHaveAttribute(
      "href",
      expect.stringContaining(`/workspaces/${WORKSPACE_ID}/dashboard?`),
    );
    unmountEv();

    // 4. FinancialChart donut with null value and showTitle={false}
    const { container: chartContainer, unmount: unmountChart } = render(
      <MemoryRouter>
        <FinancialChart
          showTitle={false}
          context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
          chart={{
            id: "c_donut",
            title: "Donut",
            status: "available",
            chart_type: "donut",
            unit: "INR",
            labels: ["A", "B"],
            series: [
              { key: "s1", label: "S1", data: [null, "100"], percentages: null },
            ],
            calculation_id: "c1",
            source_refs: [],
          }}
        />
      </MemoryRouter>,
    );
    expect(chartContainer.querySelector("circle.fg-v2-arc")).not.toBeNull();
    unmountChart();

    // 5. AssistantExhibits remaining block types (metrics, chart, table, transactions, findings, recommendations)
    const { unmount: unmountEx } = render(
      <MemoryRouter>
        <AssistantExhibits
          Text={({ text }) => <p>{text}</p>}
          context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID, bank: true }}
          blocks={[
            {
              id: "m1",
              type: "metrics",
              title: "Key Metrics",
              items: [
                {
                  id: "met1",
                  label: "Total",
                  description: "Total amount",
                  unit: "INR",
                  value: "1000",
                  status: "available",
                  reason: null,
                  calculation_id: "c1",
                  source_refs: [],
                },
              ],
            },
            {
              id: "ch1",
              type: "chart",
              chart: {
                id: "c_bar",
                title: "Bar Chart",
                status: "available",
                chart_type: "bar",
                unit: "INR",
                labels: ["Jan"],
                series: [{ key: "s1", label: "S1", data: ["10"] }],
                calculation_id: "c1",
                source_refs: [],
              },
            },
            {
              id: "tb1",
              type: "table",
              table: {
                id: "t_1",
                title: "Simple Table",
                status: "available",
                reason: null,
                columns: [{ key: "k", label: "K", type: "string", unit: null }],
                rows: [{ k: "val" }],
                calculation_id: "c1",
                source_refs: [],
              },
            },
            {
              id: "tx_blk",
              type: "transactions",
              title: "Recent Txns",
              currency: "INR",
              total_count: 1,
              items: [
                {
                  date: "2025-01-01",
                  description: "Cafe",
                  amount: "25",
                  direction: "debit",
                  category: "Food",
                  flags: ["flag1"],
                  source_ref: makeRef(),
                },
              ],
              calculation_id: "c1",
            },
            {
              id: "f_blk",
              type: "findings",
              items: [
                {
                  id: "f1",
                  title: "Finding 1",
                  explanation: "Expl",
                  importance: "medium",
                  category: null,
                  supporting_metrics: [],
                  calculation_ids: [],
                  source_refs: [],
                },
              ],
            },
            {
              id: "r_blk",
              type: "recommendations",
              items: [
                {
                  id: "r1",
                  title: "Rec 1",
                  action: "Do it",
                  reasoning: "Why",
                  priority: "high",
                  potential_impact: null,
                  calculation_ids: [],
                  source_refs: [],
                },
              ],
            },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Key Metrics")).toBeInTheDocument();
    expect(screen.getByText("Findings")).toBeInTheDocument();
    expect(screen.getByText("Recommendations")).toBeInTheDocument();
    unmountEx();

    // 6. AssistantTurn successful copy & unavailable limitations deduplication
    const notify = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValueOnce(undefined) },
      configurable: true,
    });
    const { unmount: unmountTurn } = render(
      <MemoryRouter>
        <ToastContext.Provider value={notify}>
          <AssistantTurn
            document={{ id: DOCUMENT_ID, original_filename: "stmt.csv" }}
            context={{ workspaceId: WORKSPACE_ID, documentId: DOCUMENT_ID }}
            onEdit={vi.fn()}
            turn={{
              id: "t_copy",
              revision: 1,
              message: "Q",
              status: "answered",
              activity: [],
              response: {
                version: "2.0",
                text: "Answer",
                blocks: [
                  {
                    id: "u1",
                    type: "unavailable",
                    topic: "T",
                    status: "unavailable",
                    reason: "Missing",
                    limitations: ["Dup note"],
                  },
                ],
                limitations: ["Dup note"],
                disclaimer: CHAT_DISCLAIMER,
                source_refs: [],
                calculation_ids: [],
              },
            }}
          />
        </ToastContext.Provider>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Copy response" }));
    expect(notify).toHaveBeenCalledWith("Response copied.");
    unmountTurn();

    // 7. AssistantPage V1 mode, stop generation, editing non-last turn, pending in other chat, balance_sheet demo unreconciled
    const v1Chat = createConversation({ retryAt: 0 }, WORKSPACE_ID, "1.0");
    const onChooseDocument = vi.fn();
    const { rerender: rerenderV1 } = renderPage({
      conversation: v1Chat,
      version: "1.0",
      demo: true,
      demoSample: "unreconciled",
      document: { ...DEMO_DOCUMENTS.balance_sheet, id: DOCUMENT_ID, status: "parsed" },
      documentType: "balance_sheet",
      onChooseDocument,
    });
    expect(screen.getByText("Explore the balance sheet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Change/i }));
    expect(onChooseDocument).toHaveBeenCalled();

    // Click a V1 suggestion to send immediately
    await user.click(
      screen.getByRole("button", { name: /Does this balance sheet reconcile/i }),
    );

    // V2 pending stop generation & editing non-last turn
    const v2Chat = createConversation({ retryAt: 0 }, WORKSPACE_ID, "2.0");
    let resolvePending;
    await act(async () => {
      v2Chat.send("Turn 1", async () => decodeChat(makeValidChatRaw(), { documentId: DOCUMENT_ID }));
      await Promise.resolve();
    });
    v2Chat.send(
      "Turn 2",
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        }),
    );

    rerenderV1(
      <MemoryRouter>
        <PreferencesContext.Provider value={{ interface: { privacy: false } }}>
          <ToastContext.Provider value={vi.fn()}>
            <AssistantPage
              conversation={v2Chat}
              version="2.0"
              workspaceId={WORKSPACE_ID}
              document={{ ...DEMO_DOCUMENTS.bank_statement, id: DOCUMENT_ID, status: "parsed" }}
              documentType="bank_statement"
              token="tok"
            />
          </ToastContext.Provider>
        </PreferencesContext.Provider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Stop generation" }));
    expect(v2Chat.getSnapshot().pendingChatId).toBeNull();
    resolvePending?.(decodeChat(makeValidChatRaw(), { documentId: DOCUMENT_ID }));

    // Edit first turn (non-last) in V2
    const editButtons = screen.getAllByRole("button", { name: "Edit question" });
    await user.click(editButtons[0]);
    expect(
      screen.getByText("Editing starts a revised chat"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel edit" }));
    expect(
      screen.queryByText("Editing starts a revised chat"),
    ).not.toBeInTheDocument();

    // Regenerate Turn 1 and retry regeneration
    await user.click(
      screen.getByRole("button", { name: "Regenerate answer" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Retry regeneration" }),
    );
  });
});
