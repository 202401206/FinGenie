export const CALCULATIONS = {
  "bank.net_cash_flow.v1": {
    title: "Net cash flow",
    question: "What was my net cash flow for this statement period?",
    method: "Total credits minus total debits.",
    icon: "flow",
  },
  "bank.total_credit.v1": {
    title: "Total deposits",
    question: "How much did I receive in total deposits this statement period?",
    method: "Sum of credits recorded on the statement.",
    icon: "inflow",
  },
  "bank.total_debit.v1": {
    title: "Total spending",
    question: "What were my total debits for this statement period?",
    method: "Sum of debits recorded on the statement.",
    icon: "outflow",
  },
  "bank.closing_balance.v1": {
    title: "Closing balance",
    question: "What was my closing balance at the end of this statement?",
    method: "Closing balance recorded on the statement.",
    icon: "wallet",
  },
  "balance_sheet.working_capital.v1": {
    title: "Working capital",
    question: "What is the working capital on this balance sheet?",
    method:
      "Current assets minus current liabilities, converted from the sheet’s reporting units to currency units.",
    icon: "wallet",
  },
  "balance_sheet.current_ratio.v1": {
    title: "Current ratio",
    question: "What is the current ratio on this balance sheet?",
    method:
      "Current assets divided by current liabilities, rounded to two decimal places.",
    icon: "flow",
  },
  "balance_sheet.balance_difference.v1": {
    title: "Balance check",
    question: "Does this balance sheet reconcile?",
    method:
      "Total assets minus the sum of total liabilities and equity, converted from the sheet’s reporting units to currency units. A zero difference means the sheet balances.",
    icon: "check",
  },
};

export const DOCUMENT_LABELS = {
  bank_statement: "Bank statement",
  balance_sheet: "Balance sheet",
};

export const SUGGESTIONS = {
  bank_statement: [
    "bank.net_cash_flow.v1",
    "bank.total_credit.v1",
    "bank.total_debit.v1",
    "bank.closing_balance.v1",
  ],
  balance_sheet: [
    "balance_sheet.working_capital.v1",
    "balance_sheet.current_ratio.v1",
    "balance_sheet.balance_difference.v1",
  ],
};

// Prefer related tools after verified calculations, then fill from the active
// document's catalog. Every proposed question is usable on its own.
const RELATED_CALCULATIONS = {
  "bank.net_cash_flow.v1": ["bank.total_credit.v1", "bank.total_debit.v1"],
  "bank.total_credit.v1": ["bank.total_debit.v1", "bank.net_cash_flow.v1"],
  "bank.total_debit.v1": ["bank.total_credit.v1", "bank.net_cash_flow.v1"],
  "bank.closing_balance.v1": ["bank.net_cash_flow.v1"],
  "balance_sheet.working_capital.v1": ["balance_sheet.current_ratio.v1"],
  "balance_sheet.current_ratio.v1": ["balance_sheet.working_capital.v1"],
  "balance_sheet.balance_difference.v1": ["balance_sheet.working_capital.v1"],
};

export function suggestedFollowUps(documentType, turns) {
  if (!Object.hasOwn(SUGGESTIONS, documentType)) return [];
  const latest = turns.at(-1);
  if (latest?.status !== "answered") return [];

  const supported = SUGGESTIONS[documentType];
  const used = new Set(
    turns.flatMap((turn) => turn.response?.calculation_ids ?? []),
  );
  const asked = new Set(turns.map((turn) => turn.message.trim().toLowerCase()));
  const related = latest.response.calculation_ids.flatMap((id) =>
    Object.hasOwn(RELATED_CALCULATIONS, id) ? RELATED_CALCULATIONS[id] : [],
  );

  return [...new Set([...related, ...supported])]
    .filter(
      (id) =>
        supported.includes(id) &&
        !used.has(id) &&
        !asked.has(CALCULATIONS[id].question.toLowerCase()),
    )
    .slice(0, 3)
    .map((id) => CALCULATIONS[id]);
}
