import { ApiError } from "../../services/api.js";
import { CALCULATIONS, SUGGESTIONS } from "./catalog.js";

export const DEMO_DOCUMENTS = {
  bank_statement: {
    id: "sample-bank-statement",
    original_filename: "Sample Bank Statement.csv",
    currency: "INR",
    status: "parsed",
  },
  balance_sheet: {
    id: "sample-balance-sheet",
    original_filename: "Sample Balance Sheet.xlsx",
    currency: "INR",
    status: "parsed",
  },
};

export const DEMO_ERRORS = [
  { code: "provider_unavailable", status: 503, label: "Provider unavailable" },
  {
    code: "ai_validation_failed",
    status: 502,
    label: "Numeric verification failed",
  },
  {
    code: "rate_limit_exceeded",
    status: 429,
    retryAfter: "8",
    label: "Rate limit",
  },
  { code: "document_not_ready", status: 409, label: "Document unavailable" },
  { code: "analysis_not_ready", status: 409, label: "Analysis unavailable" },
];

const TRANSACTIONS = [
  { row: 6, credit: 85000, debit: 0, balance: 125000 },
  { row: 7, credit: 0, debit: 22000, balance: 103000 },
  { row: 8, credit: 0, debit: 6500, balance: 96500 },
  { row: 9, credit: 12500, debit: 0, balance: 109000 },
];

const BALANCE_SHEET = {
  currentAssets: { value: 480000, row: 8 },
  currentLiabilities: { value: 240000, row: 15 },
  totalAssets: { value: 950000, row: 12 },
  totalLiabilities: { value: 530000, row: 19 },
  totalEquity: { value: 420000, row: 24 },
};

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const ratio = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const QUESTION_PATTERNS = {
  "bank.net_cash_flow.v1":
    /\b(net cash flow|cash flow|credits? minus debits?)\b/i,
  "bank.total_credit.v1":
    /\b(credits?|deposits?|inflows?|income|money came in|money in)\b/i,
  "bank.total_debit.v1":
    /\b(debits?|spending|spent|withdrawals?|outflows?|expenses?|money went out|money out)\b/i,
  "bank.closing_balance.v1":
    /\b(closing balance|ending balance|end balance|balance at the end)\b/i,
  "balance_sheet.working_capital.v1": /\bworking capital\b/i,
  "balance_sheet.current_ratio.v1": /\b(current ratio|liquidity)\b/i,
  "balance_sheet.balance_difference.v1":
    /\b(reconcil\w*|balanced|balance check|balance difference|assets equal)\b|\bbalance\??$/i,
};

const UNSUPPORTED =
  /\b(credit (score|card)|crypto\w*|roi|return on investment|debt[ -]to[ -]|inventory turnover|forecast\w*|predict\w*|future|next (week|month|year)|largest|average|categor\w*|opening balance|daily|weekly)\b/i;

function transactionFields(field) {
  return TRANSACTIONS.flatMap((item, index) =>
    item[field] > 0
      ? [
          {
            value: item[field],
            row: item.row,
            path: `transactions[${index}].${field}`,
          },
        ]
      : [],
  );
}

function bankCalculation(id) {
  const credits = transactionFields("credit");
  const debits = transactionFields("debit");
  const sum = (items) => items.reduce((total, item) => total + item.value, 0);
  switch (id) {
    case "bank.total_credit.v1":
      return { value: money.format(sum(credits)), sources: credits };
    case "bank.total_debit.v1":
      return { value: money.format(sum(debits)), sources: debits };
    case "bank.net_cash_flow.v1":
      return {
        value: money.format(sum(credits) - sum(debits)),
        sources: [...credits, ...debits],
      };
    case "bank.closing_balance.v1": {
      const last = TRANSACTIONS.at(-1);
      return {
        value: money.format(last.balance),
        sources: [{ row: last.row, path: "closing_balance" }],
      };
    }
    default:
      throw new Error("Unknown sample bank calculation.");
  }
}

function balanceCalculation(id) {
  const {
    currentAssets,
    currentLiabilities,
    totalAssets,
    totalLiabilities,
    totalEquity,
  } = BALANCE_SHEET;
  const currentSources = [
    { ...currentAssets, path: "assets.current" },
    { ...currentLiabilities, path: "liabilities.current" },
  ];
  switch (id) {
    case "balance_sheet.working_capital.v1":
      return {
        value: money.format(currentAssets.value - currentLiabilities.value),
        sources: currentSources,
      };
    case "balance_sheet.current_ratio.v1":
      return {
        value: `${ratio.format(currentAssets.value / currentLiabilities.value)}×`,
        sources: currentSources,
      };
    case "balance_sheet.balance_difference.v1": {
      const difference =
        totalAssets.value - (totalLiabilities.value + totalEquity.value);
      return {
        value:
          difference === 0
            ? `Reconciled with a difference of ${money.format(difference)}`
            : `Out of balance by ${money.format(difference)}`,
        sources: [
          { ...totalAssets, path: "assets.total" },
          { ...totalLiabilities, path: "liabilities.total" },
          { ...totalEquity, path: "equity.total" },
        ],
      };
    }
    default:
      throw new Error("Unknown sample balance sheet calculation.");
  }
}

export function buildDemoReply(type, message) {
  const ids = SUGGESTIONS[type];
  const exact = ids.find((id) => CALCULATIONS[id].question === message.trim());
  const calculationIds = exact
    ? [exact]
    : ids.filter(
        (id) =>
          !UNSUPPORTED.test(message) && QUESTION_PATTERNS[id].test(message),
      );
  const disclaimer =
    "Sample data for demonstration. This is not financial advice.";

  if (!calculationIds.length) {
    const greeting = /^(hi|hello|hey|help|what can you do)[!.?\s]*$/i.test(
      message.trim(),
    );
    const topics = ids
      .map((id) => CALCULATIONS[id].title.toLowerCase())
      .join(", ");
    return {
      text: `${greeting ? "I can answer questions about the selected sample document." : "I don’t have a tool for that question."} Try asking about ${topics}.`,
      calculation_ids: [],
      source_refs: [],
      disclaimer,
    };
  }

  const calculate =
    type === "bank_statement" ? bankCalculation : balanceCalculation;
  const results = calculationIds.map((id) => ({ id, ...calculate(id) }));
  const sources = results.flatMap((result) => result.sources);
  return {
    text: `Here’s what the sample document shows.\n\n${results
      .map(({ id, value }) => `- **${CALCULATIONS[id].title}** — ${value}`)
      .join("\n")}`,
    calculation_ids: calculationIds,
    source_refs: [
      {
        document_id: DEMO_DOCUMENTS[type].id,
        sheet_name: type === "balance_sheet" ? "Balance Sheet" : null,
        source_rows: [...new Set(sources.map((source) => source.row))].sort(
          (a, b) => a - b,
        ),
        field_paths: [...new Set(sources.map((source) => source.path))],
      },
    ],
    disclaimer,
  };
}

export async function requestDemoReply({ type, message, signal, scenario }) {
  await new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, 650);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });

  const failure = DEMO_ERRORS.find((error) => error.code === scenario);
  if (failure) {
    const error = new ApiError(failure.status, failure.code);
    error.retryAfter = failure.retryAfter;
    throw error;
  }
  return buildDemoReply(type, message);
}
