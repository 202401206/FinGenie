import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { requestSummaryV2 } from "../src/features/ai-v2/api.js";
import { decodeSummary } from "../src/features/ai-v2/contracts.js";
import { compareExact, formatExact } from "../src/features/ai-v2/decimal.js";

const fixture = (name) =>
  readFileSync(
    new URL(
      `../../contracts/examples/ai-v2/summary-${name}.json`,
      import.meta.url,
    ),
    "utf8",
  );
const raw = fixture("bank");
const report = decodeSummary(raw);
const scope = {
  workspaceId: report.workspace_id,
  documentId: report.document_id,
  documentType: report.document_type,
};

test("decodes every generated report fixture and keeps availability and units", () => {
  assert.equal(
    report.metrics.find((metric) => metric.id === "savings_rate").value,
    null,
  );
  assert.equal(
    decodeSummary(fixture("partial")).sections.projections_and_runway.status,
    "unavailable",
  );
  assert.equal(
    decodeSummary(fixture("balance")).sections.position_and_reconciliation
      .reconciled,
    true,
  );
  const diagnostic = decodeSummary(fixture("unreconciled"));
  assert.equal(
    diagnostic.sections.position_and_reconciliation.reconciled,
    false,
  );
  assert.ok(
    diagnostic.sections.liquidity_and_leverage.metrics.every(
      (metric) => metric.value === null,
    ),
  );
});

test("rejects foreign identity, citation rows, unaligned chart data, and fake missing amounts", () => {
  assert.throws(() =>
    decodeSummary(raw, { ...scope, documentId: "elsewhere" }),
  );
  assert.throws(() =>
    decodeSummary(raw.replace(report.document_id, report.workspace_id), scope),
  );
  for (const mutate of [
    (value) => {
      value.sections.cash_flow_trends.charts[0].series[0].data.pop();
    },
    (value) => {
      value.metrics[0].source_refs[0].document_id = report.workspace_id;
    },
    (value) => {
      value.metrics[0].source_refs[0].source_rows = [0];
    },
    (value) => {
      value.metrics[0].value = "10";
    },
    (value) => {
      value.metrics[0].value = null;
    },
    (value) => {
      value.sections.cash_flow_trends.tables[0].rows[0].current = false;
    },
    (value) => {
      value.sections.spending_analysis.charts[0].series[0].percentages[0] = 120;
    },
  ]) {
    const value = JSON.parse(raw);
    mutate(value);
    assert.throws(() => decodeSummary(JSON.stringify(value), scope));
  }
});

test("retains exact decimals, including digits beyond a JS number and signed sub-cent values", () => {
  const exactRaw = raw.replace(
    /"value":\s*-?\d+(?:\.\d+)?/,
    '"value": 9007199254740993.1234',
  );
  const decoded = decodeSummary(exactRaw);
  assert.equal(decoded.metrics[0].value, "9007199254740993.1234");
  assert.equal(
    compareExact("9007199254740993.1234", "9007199254740993.1233"),
    1,
  );
  assert.equal(
    formatExact("9007199254740993.1234", "USD"),
    "USD 9,007,199,254,740,993.1234",
  );
  assert.equal(formatExact("-1.2e-5", "INR"), "−₹0.000012");
  assert.equal(formatExact("123456.00", "INR"), "₹1,23,456.00");
  assert.equal(formatExact("0", "INR"), "₹0.00");
  assert.equal(formatExact(null, "INR"), "—");
});

test("posts once with the captured token, normalizes HTTP errors, and rejects stale responses", async (t) => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.ok(url.endsWith(`/workspaces/${scope.workspaceId}/summary/v2`));
    assert.equal(options.headers.Authorization, "Bearer owner-token");
    assert.equal(options.method, "POST");
    assert.equal(options.body, "{}");
    assert.equal(options.signal, controller.signal);
    return new Response(raw, {
      headers: { "Content-Type": "application/json" },
    });
  });
  assert.deepEqual(
    await requestSummaryV2(scope, controller.signal, "owner-token"),
    report,
  );
  assert.equal(fetch.mock.callCount(), 1);
  await assert.rejects(requestSummaryV2(scope, controller.signal, ""), {
    code: "unauthorized",
  });
  fetch.mock.mockImplementation(async () =>
    Response.json(
      { detail: { code: "rate_limit_exceeded" } },
      {
        status: 429,
        headers: { "Retry-After": "5" },
      },
    ),
  );
  await assert.rejects(
    requestSummaryV2(scope, controller.signal, "owner-token"),
    { retryAfter: "5" },
  );
  fetch.mock.mockImplementation(async () => {
    controller.abort();
    return new Response(raw, {
      headers: { "Content-Type": "application/json" },
    });
  });
  await assert.rejects(
    requestSummaryV2(scope, controller.signal, "owner-token"),
    { name: "AbortError" },
  );
  assert.equal(fetch.mock.callCount(), 3);
});

test("a denied regeneration clears the previously verified report", async () => {
  const { createSummarySession } =
    await import("../src/features/summary/summaryService.js");
  let denied = false;
  const session = createSummarySession({
    request: async () => {
      if (denied) throw Object.assign(new Error("Denied"), { status: 403 });
      return report;
    },
  });
  session.setContext("owned", "account");
  await session.generate("owned", scope.workspaceId, scope.documentId, {
    retainReport: true,
  });
  assert.equal(session.getSnapshot().report, report);
  denied = true;
  await session.generate("owned", scope.workspaceId, scope.documentId, {
    retainReport: true,
  });
  assert.equal(session.getSnapshot().report, null);
  assert.equal(session.getSnapshot().error.retryable, false);
});
