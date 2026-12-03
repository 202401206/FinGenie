import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { decodeSummary } from "../ai-v2/contracts.js";
import { createSummarySession } from "../summary/summaryService.js";

export const summarySamples = {
  bank: {
    label: "Bank statement",
    load: () =>
      import("../../../../contracts/examples/ai-v2/summary-bank.json?raw"),
    document: {
      document_type: "bank_statement",
      original_filename: "Sample Bank Statement.csv",
      period_start: "2026-01-01",
      period_end: "2026-03-31",
      status: "parsed",
    },
  },
  balance: {
    label: "Balance sheet",
    load: () =>
      import("../../../../contracts/examples/ai-v2/summary-balance.json?raw"),
    document: {
      document_type: "balance_sheet",
      original_filename: "Sample Balance Sheet.xlsx",
      reporting_date: "2026-01-31",
      status: "parsed",
    },
  },
  partial: {
    label: "Bank statement · Partial",
    load: () =>
      import("../../../../contracts/examples/ai-v2/summary-partial.json?raw"),
    document: {
      document_type: "bank_statement",
      original_filename: "Sample Bank Statement.csv",
      period_start: "2026-01-01",
      period_end: "2026-01-31",
      status: "parsed",
    },
  },
  unreconciled: {
    label: "Balance sheet · Unreconciled",
    load: () =>
      import("../../../../contracts/examples/ai-v2/summary-unreconciled.json?raw"),
    document: {
      document_type: "balance_sheet",
      original_filename: "Sample Balance Sheet.xlsx",
      reporting_date: "2026-01-31",
      status: "parsed",
    },
  },
};

export function useDemoSummaryV2(sample) {
  const [session] = useState(() =>
    createSummarySession({
      async request(name, _, signal) {
        const { default: raw } = await summarySamples[name].load();
        signal.throwIfAborted();
        return decodeSummary(raw);
      },
    }),
  );
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  useLayoutEffect(() => {
    session.setContext(sample, "demo");
    return () => session.setContext(null, "demo");
  }, [sample, session]);
  const current =
    snapshot.key === sample
      ? snapshot
      : { status: "idle", report: null, retryAt: 0 };
  return {
    ...current,
    version: "2.0",
    generate: () => session.generate(sample, sample, null),
  };
}
