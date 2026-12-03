import { formatDate } from "../../utils/formatters.js";
import partialBank from "../../../../contracts/examples/bank-statement.json" with { type: "json" };

const documentId = "30000000-0000-4000-8000-000000000001";

function sample(number, name, filename, documentType, dates, load) {
  return {
    workspaceId: `20000000-0000-4000-8000-0000000000${number}`,
    name,
    load,
    document: {
      id: documentId,
      document_type: documentType,
      original_filename: filename,
      status: "parsed",
      currency: "INR",
      ...dates,
    },
  };
}

export const demoDocuments = {
  bank: sample(
    17,
    "Bank statement",
    "Sample Bank Statement.csv",
    "bank_statement",
    { period_start: "2026-01-01", period_end: "2026-03-31" },
    () => import("../../../../contracts/examples/ai-v2/summary-bank.json?raw"),
  ),
  balance: sample(
    18,
    "Balance sheet",
    "Sample Balance Sheet.xlsx",
    "balance_sheet",
    { reporting_date: "2026-01-31" },
    () =>
      import("../../../../contracts/examples/ai-v2/summary-balance.json?raw"),
  ),
  partial: sample(
    19,
    "Partial bank statement",
    "Sample Partial Statement.csv",
    "bank_statement",
    {
      period_start: partialBank.period_start,
      period_end: partialBank.period_end,
    },
    () =>
      import("../../../../contracts/examples/ai-v2/summary-partial.json?raw"),
  ),
  unreconciled: sample(
    20,
    "Unreconciled balance sheet",
    "Sample Unreconciled Balance Sheet.xlsx",
    "balance_sheet",
    { reporting_date: "2026-01-31" },
    () =>
      import("../../../../contracts/examples/ai-v2/summary-unreconciled.json?raw"),
  ),
};

export async function loadDemoReport(key) {
  const sample = demoDocuments[key];
  const [{ decodeSummary }, { default: raw }] = await Promise.all([
    import("../ai-v2/contracts.js"),
    sample.load(),
  ]);
  return decodeSummary(raw, {
    workspaceId: sample.workspaceId,
    documentId,
    documentType: sample.document.document_type,
  });
}

// Match generate_ai_v2_fixtures.full_statement and its original partial fixture.
function completeLedger() {
  let balance = partialBank.opening_balance;
  const rows = [
    ["05", "Synthetic deposit", 0, 500],
    ["10", "Synthetic streaming subscription", 600, 0],
    ["15", "Synthetic groceries", 50, 0],
    ["15", "Synthetic groceries", 50, 0],
    ["20", "Synthetic supermarket", 100, 0],
  ];
  return ["01", "02", "03"].flatMap((month, index) =>
    rows.map(([day, description, debit, credit], row) => {
      balance += credit - debit;
      return {
        date: `2026-${month}-${day}`,
        description,
        debit,
        credit,
        balance,
        source_row: 6 + index * rows.length + row,
      };
    }),
  );
}

const ledgers = { bank: completeLedger(), partial: partialBank.transactions };
export function demoLedger(key) {
  return (
    ledgers[key]?.map((row) => ({
      ...row,
      id: `${key}-${row.source_row}`,
      document_id: documentId,
    })) ?? null
  );
}

export function demoReportingPeriod(document) {
  return document.reporting_date
    ? formatDate(document.reporting_date)
    : `${formatDate(document.period_start)} – ${formatDate(document.period_end)}`;
}
