import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DashboardPage } from "../src/features/dashboard/DashboardPage.jsx";
import AISummaryPage, {
  FinancialSummary,
} from "../src/features/summary/AISummaryPage.jsx";
import {
  DEMO_ANALYSIS,
  DEMO_SUMMARY,
} from "../src/features/summary/summaryMock.js";
import demoDashboardAnalysis from "../src/mocks/dashboard/bankAnalysisValid.json" with { type: "json" };
import {
  buildReportInsights,
  formatReportMoney,
} from "../src/features/summary/reportInsights.js";
import {
  createSummarySession,
  getReportAnalysis,
  getSummaryBlockedReason,
  requestSummary,
} from "../src/features/summary/summaryService.js";
import { setSupabaseClientForTesting } from "../src/services/supabase.js";

const fixture = (file) =>
  JSON.parse(
    readFileSync(
      new URL(`../../contracts/examples/${file}.json`, import.meta.url),
    ),
  );
const bank = fixture("bank-dashboard");
const balance = fixture("balance-sheet-dashboard");
const report = {
  text: "Summary text comes from the summary endpoint.",
  calculation_ids: ["bank.net_cash_flow.v1"],
  source_refs: [
    {
      document_id: bank.document_id,
      sheet_name: null,
      source_rows: [6],
      field_paths: ["transactions[0].credit"],
    },
  ],
  disclaimer: "This is not financial advice.",
};

test("bank insights use the dashboard categories, ranked entries and verified balance metrics", () => {
  const { items, note } = buildReportInsights(bank);
  assert.equal(items.length, 4);
  const insights = new Map(items.map((item) => [item.key, item]));
  assert.match(insights.get("movement").text, /Deposits were 2× withdrawals/);
  assert.match(
    insights.get("balances").text,
    /daily average was above the closing balance/i,
  );
  assert.deepEqual(
    insights.get("balances").groups[0].rows.map((row) => row.value),
    ["₹10,000", "₹12,500", "₹12,661.29"],
  );
  assert.match(insights.get("categories").note, /Approximate categories/);
  assert.equal(insights.get("categories").groups[0].rows[0].share, 0.8);
  assert.match(
    insights.get("transactions").text,
    /largest outflow accounted for 80%/,
  );
  assert.match(note, /three consecutive, fully covered months/);
  const html = renderToStaticMarkup(
    React.createElement(FinancialSummary, reportProps(bank)),
  );
  assert.match(html, /Financial insights|Sources and methodology/);
  const compact = renderToStaticMarkup(
    React.createElement(FinancialSummary, {
      ...reportProps(bank),
      embedded: true,
    }),
  );
  assert.doesNotMatch(compact, /Financial insights|Spending concentration/);
});

test("a trend requires consecutive observed full months and preserves a zero-flow month", () => {
  const data = structuredClone(bank);
  data.metadata.period_end = "2026-03-31";
  const series = data.charts
    .find(({ key }) => key === "monthly_flows")
    .series.find(({ key }) => key === "net_flow");
  const january = series.points[0];
  series.points.push(
    { ...january, label: "2026-02", value: 0 },
    { ...january, label: "2026-03", value: -2000 },
  );
  const trend = () =>
    buildReportInsights(data).items.find(({ key }) => key === "trend");
  assert.match(trend().text, /fell in each month/);
  assert.equal(trend().groups[0].rows[1].value, "₹0");
  data.metadata.period_end = "2026-03-30";
  assert.equal(trend(), undefined);
  data.metadata.period_end = "2026-03-31";
  series.points[1].value = null;
  assert.equal(trend(), undefined);
});

test("balance insights preserve base-currency values and withhold unsupported comparisons", () => {
  const data = structuredClone(balance);
  const get = (key) =>
    buildReportInsights(data).items.find((item) => item.key === key);
  assert.match(get("liquidity").text, /1\.875×.*₹70,00,000/);
  assert.match(get("leverage").text, /22\.2% of reported equity/);
  assert.match(get("composition").text, /50% of ₹3,00,00,000/);
  data.charts.find(
    ({ key }) => key === "balance_components",
  ).series[0].points[0].value = null;
  assert.equal(get("composition"), undefined);
  data.analysis.reliability = "unreliable";
  assert.deepEqual(buildReportInsights(data).items, []);
});

test("report currency formatting preserves significant minor units and provides compact long amounts", () => {
  assert.equal(formatReportMoney(12500, "INR"), "₹12,500");
  assert.equal(formatReportMoney(-12500.42, "USD"), "-USD\u00a012,500.42");
  assert.equal(formatReportMoney(125000000, "INR", true), "₹12.5Cr");
});

test("the demo dashboard renders fixture KPIs and the shared sample report without a workspace ID", () => {
  const summaryProps = {
    isDemoMode: true,
    summary: {
      status: "success",
      report: DEMO_SUMMARY,
      analysis: { data: DEMO_ANALYSIS },
    },
  };
  const dashboard = renderToStaticMarkup(
    React.createElement(DashboardPage, {
      isDemoMode: true,
      analysis: demoDashboardAnalysis,
      SummaryComponent: FinancialSummary,
      summaryProps,
    }),
  );
  const summary = renderToStaticMarkup(
    React.createElement(AISummaryPage, summaryProps),
  );
  assert.match(dashboard, /Bank Statement Financial Metrics/);
  assert.doesNotMatch(dashboard, /Verified Analysis|No Document Loaded/);
  for (const surface of [dashboard, summary]) {
    assert.match(surface, /Demo · Sample data/);
    assert.ok(surface.includes(DEMO_SUMMARY.text));
  }
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("generation is explicit and single-flight, with observable loading and success", async () => {
  const response = deferred();
  const requests = [];
  const session = createSummarySession({
    request: (...args) => {
      requests.push(args);
      return response.promise;
    },
    now: () => 1_000,
  });
  const states = [];
  const unsubscribe = session.subscribe(() =>
    states.push(session.getSnapshot().status),
  );

  session.setContext("account:bank", "account");
  assert.equal(requests.length, 0);
  const completion = session.generate(
    "account:bank",
    bank.workspace_id,
    bank.document_id,
  );
  await session.generate("account:bank", bank.workspace_id, bank.document_id);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].slice(0, 2), [
    bank.workspace_id,
    bank.document_id,
  ]);
  assert.equal(session.getSnapshot().status, "loading");

  response.resolve(report);
  await completion;
  unsubscribe();
  assert.deepEqual(states, ["idle", "loading", "success"]);
  assert.equal(session.getSnapshot().report, report);
  assert.equal(session.getSnapshot().generatedAt, 1_000);
});

test("changing workspace, pending deletion, or signing out invalidates a late response", async () => {
  for (const [nextKey, nextUser] of [
    ["account:balance", "account"],
    [null, "account"],
    [null, null],
  ]) {
    const response = deferred();
    let signal;
    const session = createSummarySession({
      request: (_workspace, _document, requestSignal) => {
        signal = requestSignal;
        return response.promise;
      },
    });
    session.setContext("account:bank", "account");
    const completion = session.generate(
      "account:bank",
      bank.workspace_id,
      bank.document_id,
    );
    session.setContext(nextKey, nextUser);
    assert.equal(signal.aborted, true);
    response.resolve(report);
    await completion;
    assert.equal(session.getSnapshot().report, null);
    assert.equal(session.getSnapshot().status, "idle");
  }
});

test("cooldown survives a workspace switch, expires without replay, and honors missing Retry-After", async () => {
  let now = 1_000;
  let calls = 0;
  const session = createSummarySession({
    now: () => now,
    request: async () => {
      calls += 1;
      throw {
        status: 429,
        code: "rate_limit_exceeded",
        retryAfter: calls === 1 ? "3" : null,
      };
    },
  });
  session.setContext("account:bank", "account");
  await session.generate("account:bank");
  assert.equal(session.getSnapshot().retryAt, 4_000);

  session.setContext("account:balance", "account");
  await session.generate("account:balance");
  assert.equal(calls, 1);
  now = 4_000;
  session.expireCooldown();
  assert.equal(session.getSnapshot().retryAt, 0);
  assert.equal(calls, 1);
  await session.generate("account:balance");
  assert.equal(calls, 2);
  assert.equal(session.getSnapshot().retryAt, 0);
  assert.equal(session.getSnapshot().error.retryable, true);
});

test("readiness errors require a context change before another attempt", async () => {
  let called = 0;
  const session = createSummarySession({
    request: async () => {
      called += 1;
      throw { status: 409, code: "analysis_not_ready" };
    },
  });
  session.setContext("account:bank", "account");
  await session.generate("account:bank");
  assert.match(
    session.getSnapshot().error.message,
    /complete, reliable analysis/,
  );
  await session.generate("account:bank");
  assert.equal(called, 1);
  assert.equal(session.getSnapshot().report, null);
});

test("production API functions consume the verified dashboard envelope and post an empty summary request", async (t) => {
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "synthetic-summary-token" } },
        error: null,
      }),
    },
  });
  t.after(() => setSupabaseClientForTesting(null));
  const requests = [];
  let badDocument = false;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ path: new URL(url).pathname, options });
    const data =
      options.method === "POST"
        ? {
            ...report,
            source_refs: badDocument
              ? [{ ...report.source_refs[0], document_id: balance.document_id }]
              : report.source_refs,
          }
        : bank;
    return Response.json(data);
  });

  const signal = new AbortController().signal;
  assert.deepEqual(
    await getReportAnalysis(bank.workspace_id, bank.document_id, signal),
    bank,
  );
  assert.deepEqual(
    await requestSummary(bank.workspace_id, bank.document_id, signal),
    report,
  );
  assert.equal(
    requests[0].path,
    `/api/workspaces/${bank.workspace_id}/dashboard`,
  );
  assert.equal(
    requests[1].path,
    `/api/workspaces/${bank.workspace_id}/summary`,
  );
  assert.equal(requests[1].options.method, "POST");
  assert.equal(requests[1].options.body, "{}");
  assert.equal(requests[1].options.headers["Content-Type"], "application/json");
  assert.equal(requests[1].options.signal, signal);

  badDocument = true;
  await assert.rejects(
    requestSummary(bank.workspace_id, bank.document_id),
    /unexpected summary/,
  );
  await assert.rejects(
    getReportAnalysis(bank.workspace_id, balance.document_id),
    /unexpected report analysis/,
  );
});

function reportProps(data, extra = {}) {
  return {
    workspaceId: data.workspace_id,
    documentMetadata: {
      status: "parsed",
      document_type: data.document_type,
      original_filename: "Saved.xlsx",
    },
    onNavigate() {},
    summary: { analysis: { data }, generate() {}, ...extra },
  };
}

test("reports use backend metrics for bank and balance views and show the API disclaimer last", () => {
  const bankHtml = renderToStaticMarkup(
    React.createElement(
      FinancialSummary,
      reportProps(bank, {
        report,
        generatedAt: Date.now(),
      }),
    ),
  );
  assert.match(bankHtml, /Cash flow at a glance/);
  assert.match(bankHtml, /Closing balance/);
  assert.match(
    bankHtml,
    /Deposits exceeded withdrawals over the statement period/,
  );
  assert.match(bankHtml, /Open transaction ledger/);
  assert.match(
    bankHtml,
    /<footer[^>]*>This is not financial advice\.<\/footer>/,
  );
  assert.ok(
    bankHtml.indexOf(report.disclaimer) >
      bankHtml.indexOf("Calculation methods"),
  );

  const balanceHtml = renderToStaticMarkup(
    React.createElement(FinancialSummary, reportProps(balance)),
  );
  assert.match(balanceHtml, /Balance sheet at a glance/);
  assert.match(balanceHtml, /Working capital/);
  assert.match(balanceHtml, /Current ratio/);
  assert.doesNotMatch(balanceHtml, /Open transaction ledger|Total deposits/);
  assert.equal(getSummaryBlockedReason(bank.analysis), null);
  assert.equal(getSummaryBlockedReason(balance.analysis), null);
  assert.match(
    getSummaryBlockedReason({ ...bank.analysis, metrics: [] }),
    /calculations are unavailable/,
  );
});

test("the actual dashboard keeps KPIs and ledger visible on summary errors and suspends reports during deletion", () => {
  const props = reportProps(bank, {
    status: "error",
    error: {
      message: "The summary service is temporarily unavailable.",
      retryable: true,
    },
  });
  const dashboardProps = {
    workspaceId: props.workspaceId,
    documentMetadata: props.documentMetadata,
    analysis: bank.analysis,
    SummaryComponent: FinancialSummary,
    summaryProps: props,
  };
  const render = (options) =>
    renderToStaticMarkup(
      React.createElement(DashboardPage, { ...dashboardProps, ...options }),
    );
  const html = render();
  assert.match(html, /Bank Statement Financial Metrics/);
  assert.match(html, /Statement Transactions Ledger/);
  assert.match(html, /The summary service is temporarily unavailable/);
  assert.doesNotMatch(html, /Open Chat Assistant/);

  const pending = render({ deletionPending: true, loading: true });
  assert.match(pending, /Deletion In Progress/);
  assert.doesNotMatch(
    pending,
    /Executive summary|Bank Statement Financial Metrics/,
  );
});
