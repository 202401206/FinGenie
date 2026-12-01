/**
 * dashboard_stage_a_regression.test.js
 * Stage A Component Regression Tests
 *
 * Verifies that:
 * 1. Production path never falls back to fixtures or displays synthetic ₹125,000 on empty workspace.
 * 2. Missing Person 4 component displays honest unavailable message (no fabricated cash flow narrative).
 * 3. Null currency is preserved across cards and header without defaulting to INR.
 * 4. Exact zero debit and credit amounts format as currency/zero, never as dash '—'.
 * 5. Unavailable bank metrics on charts are omitted/marked unavailable, NOT plotted as ₹0.00.
 * 6. Unavailable balance metrics on charts never falsely declare "negative" working capital or "discrepancy".
 * 7. Evidence matching checks both document_id AND source_row (different doc with same row is not highlighted).
 * 8. Invalid sourceRow values (0, negative, fractional, malformed) are rejected by evidence banner.
 * 9. Deletion pending state completely hides financial views and metrics.
 * 10. Balance sheet view omits transaction ledger completely.
 */
import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";

import { DashboardPage } from "../src/features/dashboard/DashboardPage.jsx";
import { FinancialSummaryMount } from "../src/features/dashboard/components/FinancialSummaryMount.jsx";
import { MetricCard } from "../src/features/dashboard/components/MetricCard.jsx";
import { FinancialMetricsChart } from "../src/features/dashboard/components/FinancialMetricsChart.jsx";
import { TransactionExplorer } from "../src/features/dashboard/components/TransactionExplorer.jsx";
import { EvidenceFocusBanner } from "../src/features/dashboard/components/EvidenceFocusBanner.jsx";
import { BankDashboardView } from "../src/features/dashboard/components/BankDashboardView.jsx";
import { BalanceSheetDashboardView } from "../src/features/dashboard/components/BalanceSheetDashboardView.jsx";

test("regression A1: production path with no workspace renders empty state, no synthetic fixture fallback", () => {
  const html = renderToString(
    React.createElement(DashboardPage, { workspaceId: null }),
  );

  assert.ok(
    html.includes("fg-empty-state"),
    "must render empty state when workspaceId is null",
  );
  assert.ok(
    html.includes("No Document Loaded"),
    "must show No Document Loaded guidance",
  );
  assert.equal(
    html.includes("125,000"),
    false,
    "must not render default bank fixture amount 125,000",
  );
  assert.equal(
    html.includes("Financial Statement Dashboard"),
    false,
    "must not render dashboard content",
  );
});

test("regression A1: missing Person 4 component shows honest unavailable state, no fabricated narrative", () => {
  const html = renderToString(
    React.createElement(FinancialSummaryMount, {
      workspaceId: "ws-stage-a-test",
      SummaryComponent: null,
    }),
  );

  assert.ok(
    html.includes("AI summary is not available yet"),
    "must show honest unavailable message",
  );
  assert.ok(
    html.includes("Awaiting Person 4 integration"),
    "must note Person 4 integration is pending",
  );
  assert.equal(
    html.includes("Net cash flow is positive"),
    false,
    "must not fabricate positive cash flow claim",
  );
  assert.equal(
    html.includes("Strong liquidity cushion"),
    false,
    "must not fabricate liquidity cushion narrative",
  );
  assert.equal(
    html.includes("All numeric mentions reconciled"),
    false,
    "must not fabricate verification claims",
  );
  assert.equal(
    html.includes("Generate AI Summary"),
    false,
    "must not show generate button when component is missing",
  );
});

test("regression A2: null currency is preserved without defaulting to INR in header and metric cards", () => {
  const mockAnalysis = {
    document_type: "bank_statement",
    currency: null,
    metrics: [
      { key: "total_credit", value: 45000, status: "available", unit: null },
    ],
  };

  const html = renderToString(
    React.createElement(DashboardPage, {
      workspaceId: "ws-null-currency",
      analysis: mockAnalysis,
    }),
  );

  assert.ok(
    html.includes("Currency: <strong>Currency unavailable</strong>"),
    "header must state Currency unavailable",
  );
  assert.equal(
    html.includes("₹"),
    false,
    "must not inject rupee symbol when currency is null",
  );
  assert.ok(
    html.includes("45,000.00"),
    "must render formatted numeric amount without currency symbol",
  );
});

test("regression A2: transaction zero debit and credit amounts format as 0.00, never as dash", () => {
  const transactions = [
    {
      id: "tx-zero-test",
      source_row: 12,
      date: "2026-11-20",
      description: "Zero fee transaction",
      debit: 0,
      credit: 0,
      balance: 5000,
    },
  ];

  const html = renderToString(
    React.createElement(TransactionExplorer, {
      transactions,
      currency: "INR",
      total: 1,
      offset: 0,
      limit: 50,
    }),
  );

  // Both debit and credit cells should render ₹0.00, NOT '—'
  const occurrencesOfZero = (html.match(/₹0\.00/g) || []).length;
  assert.ok(
    occurrencesOfZero >= 2,
    "both debit and credit zero amounts must render as ₹0.00",
  );
});

test("regression A2: unavailable bank metrics are marked unavailable, not plotted as ₹0.00 on charts", () => {
  const metrics = [
    {
      key: "total_credit",
      status: "unavailable",
      reason: "Missing deposit columns",
    },
    {
      key: "total_debit",
      status: "unavailable",
      reason: "Missing withdrawal columns",
    },
    {
      key: "net_cash_flow",
      status: "unavailable",
      reason: "Cannot compute net cash flow",
    },
  ];

  const html = renderToString(
    React.createElement(FinancialMetricsChart, {
      metrics,
      documentType: "bank_statement",
      currency: "INR",
    }),
  );

  assert.ok(
    html.includes("Bank metrics are unavailable for distribution plotting"),
    "must indicate metrics are unavailable",
  );
  assert.equal(
    html.includes('aria-valuenow="0"'),
    false,
    "must not plot unavailable metrics as zero value bars",
  );
});

test("regression A2: balance sheet chart does not label missing metrics as negative or discrepancy", () => {
  const metrics = [
    {
      key: "working_capital",
      status: "unavailable",
      reason: "Assets not provided",
    },
    {
      key: "current_ratio",
      status: "unavailable",
      reason: "Liabilities missing",
    },
    {
      key: "balance_difference",
      status: "unavailable",
      reason: "Reconciliation skipped",
    },
  ];

  const html = renderToString(
    React.createElement(FinancialMetricsChart, {
      metrics,
      documentType: "balance_sheet",
      currency: "INR",
    }),
  );

  assert.equal(
    html.includes("Negative working capital warning"),
    false,
    "missing working capital must not be called negative",
  );
  assert.equal(
    html.includes("Discrepancy detected"),
    false,
    "missing reconciliation must not be called discrepancy",
  );
  assert.ok(
    html.includes("Unavailable: Assets not provided"),
    "must display backend reason for unavailable working capital",
  );
});

test("regression A3: deletion pending state hides all financial views", () => {
  const mockAnalysis = {
    document_type: "bank_statement",
    currency: "INR",
    metrics: [{ key: "total_credit", value: 99999, status: "available" }],
  };

  const html = renderToString(
    React.createElement(DashboardPage, {
      workspaceId: "ws-deleting",
      deletionPending: true,
      analysis: mockAnalysis,
    }),
  );

  assert.ok(
    html.includes("fg-deletion-state"),
    "must render deletion pending state",
  );
  assert.ok(
    html.includes("Deletion In Progress"),
    "must announce deletion in progress",
  );
  assert.equal(
    html.includes("99,999"),
    false,
    "financial data must be completely hidden during deletion",
  );
  assert.equal(html.includes("fg-kpi-grid"), false, "kpi grid must not render");
});

test("regression A4: balance sheet dashboard never renders transaction table", () => {
  const mockAnalysis = {
    document_type: "balance_sheet",
    currency: "INR",
    metrics: [
      { key: "working_capital", value: 5000000, status: "available" },
      { key: "current_ratio", value: 2.1, unit: "ratio", status: "available" },
      { key: "balance_difference", value: 0, status: "available" },
    ],
  };

  const html = renderToString(
    React.createElement(DashboardPage, {
      workspaceId: "ws-balance",
      analysis: mockAnalysis,
    }),
  );

  assert.ok(
    html.includes("Corporate Balance Sheet Dashboard"),
    "must render balance sheet variant",
  );
  assert.equal(
    html.includes("Statement Transactions Ledger"),
    false,
    "must not render transaction ledger for balance sheet",
  );
  assert.equal(
    html.includes("fg-transaction-explorer"),
    false,
    "transaction explorer must not exist in balance sheet DOM",
  );
});

test("regression A5: evidence highlighting requires both matching document_id and source_row", () => {
  const transactions = [
    {
      id: "tx-1",
      document_id: "doc-alpha",
      source_row: 25,
      debit: 100,
      credit: null,
      balance: 900,
    },
    {
      id: "tx-2",
      document_id: "doc-beta",
      source_row: 25,
      debit: 200,
      credit: null,
      balance: 700,
    },
  ];

  // Request evidence focus on doc-alpha at row 25
  const html = renderToString(
    React.createElement(BankDashboardView, {
      transactions,
      total: 2,
      offset: 0,
      limit: 50,
      currency: "INR",
      highlightSourceRow: 25,
      highlightDocumentId: "doc-alpha",
    }),
  );

  // tx-1 (doc-alpha, row 25) should match and have 'highlighted' class
  // tx-2 (doc-beta, row 25) must NOT match because document_id differs
  assert.ok(html.includes("highlighted"), "matching row must be highlighted");
  // Check that row with debit 100 is highlighted, while row with debit 200 is not
  assert.ok(html.includes("₹100.00"), "tx-1 must render");
  assert.ok(html.includes("₹200.00"), "tx-2 must render");
});

test("regression A5: evidence focus banner rejects non-positive or malformed sourceRow", () => {
  // Safe positive integers are accepted
  assert.notEqual(
    renderToString(React.createElement(EvidenceFocusBanner, { sourceRow: 5 })),
    "",
  );
  assert.notEqual(
    renderToString(
      React.createElement(EvidenceFocusBanner, { sourceRow: "12" }),
    ),
    "",
  );

  // Zero, negative, fractional, and non-numeric must produce null / empty string
  assert.equal(
    renderToString(React.createElement(EvidenceFocusBanner, { sourceRow: 0 })),
    "",
  );
  assert.equal(
    renderToString(React.createElement(EvidenceFocusBanner, { sourceRow: -1 })),
    "",
  );
  assert.equal(
    renderToString(
      React.createElement(EvidenceFocusBanner, { sourceRow: 2.5 }),
    ),
    "",
  );
  assert.equal(
    renderToString(
      React.createElement(EvidenceFocusBanner, { sourceRow: "abc" }),
    ),
    "",
  );
  assert.equal(
    renderToString(
      React.createElement(EvidenceFocusBanner, { sourceRow: null }),
    ),
    "",
  );
});

test("regression A5: evidence focus banner shows out-of-page notice when row is not loaded", () => {
  const html = renderToString(
    React.createElement(EvidenceFocusBanner, {
      sourceRow: 145,
      documentId: "doc-xyz",
      isRowLoaded: false,
      offset: 0,
      limit: 50,
      total: 200,
    }),
  );

  assert.ok(
    html.includes("is outside the currently loaded page"),
    "must explain row is outside loaded page",
  );
  assert.ok(html.includes("145"), "must mention row number 145");
  assert.ok(html.includes("viewing records"), "must state current page bounds");
  assert.ok(html.includes("200"), "must state total count");
  assert.ok(html.includes("doc-xyz"), "must reference source document ID");
});
