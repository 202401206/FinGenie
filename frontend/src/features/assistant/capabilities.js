// Metadata for the backend's FINANCIAL_TOOLS registry. Availability describes
// the analysis route, never a guarantee that a document contains the inputs.
const bank = "bank_statement";
const balance = "balance_sheet";

export const capabilities = [
  {
    id: "bank_total_credit",
    title: "Total credits",
    document: bank,
    detail: "Add incoming credits over the statement period.",
    prompt: "How much money came in during this statement period?",
    keywords: "income deposits inflow money in",
  },
  {
    id: "bank_total_debit",
    title: "Total debits",
    document: bank,
    detail: "Add outgoing debits over the statement period.",
    prompt: "What were my total debits for this statement?",
    keywords: "spending expenses outflow withdrawals money out",
  },
  {
    id: "bank_net_cash_flow",
    title: "Net cash flow",
    document: bank,
    detail: "Compare incoming credits with outgoing debits.",
    prompt: "What was my net cash flow for the statement period?",
    keywords: "net difference deficit surplus",
  },
  {
    id: "bank_closing_balance",
    title: "Closing balance",
    document: bank,
    detail: "Show the recorded balance at the end of the period.",
    prompt: "What was my closing balance?",
    keywords: "ending left",
  },
  {
    id: "bank_monthly_cash_flow",
    title: "Monthly cash flow",
    document: bank,
    detail: "Break down credit, debit and net flow by month.",
    prompt: "Break down my monthly cash flow.",
    keywords: "trend time series",
  },
  {
    id: "bank_duplicate_transactions",
    title: "Potential duplicates",
    document: bank,
    detail: "Review similar entries that could be duplicate payments.",
    prompt: "Which transactions look like potential duplicates?",
    keywords: "double charge review",
  },
  {
    id: "bank_recurring_transactions",
    title: "Recurring transactions",
    document: bank,
    detail: "Find repeated payments, subscriptions and income patterns.",
    prompt: "What payments recur in this statement?",
    keywords: "subscriptions streaming repeating cadence",
  },
  {
    id: "bank_spending_categories",
    title: "Spending categories",
    document: bank,
    detail: "Group recorded spending and compare category shares.",
    prompt: "Which spending categories account for the most debits?",
    keywords: "breakdown grocery budget",
  },
  {
    id: "bank_unusual_transactions",
    title: "Unusual transactions",
    document: bank,
    detail: "Flag outliers, spending spikes, fees and bursts of activity.",
    prompt: "Flag unusual transactions in this statement.",
    keywords: "anomaly suspicious outlier penalties",
  },
  {
    id: "bank_category_transactions",
    title: "Category transactions",
    document: bank,
    detail: "List the entries behind one spending category.",
    prompt: "Show transactions for Food and Groceries.",
    keywords: "merchant grocery drill down",
    v2Note: "Assistant V2 uses transaction filters for this.",
  },
  {
    id: "bank_projections",
    title: "Balance projections and cash runway",
    document: bank,
    detail: "Model future balances under assumptions about recorded cash flow.",
    prompt: "Show the balance projection and cash runway for this statement.",
    keywords: "outlook forecast future",
    requirement: "Needs sufficient statement history.",
  },
  {
    id: "bank_query_transactions",
    title: "Transaction search",
    document: bank,
    detail:
      "Filter transactions by date, direction, category, description or amount.",
    prompt: "Show debit transactions for Food and Groceries over ₹100.",
    keywords: "ledger filter search purchases",
    demoLimited: true,
  },
  {
    id: "bank_compare_months",
    title: "Compare months",
    document: bank,
    detail: "Compare credit, debit and net flow between two recorded months.",
    prompt: "Compare the first and last months of this statement.",
    keywords: "month over month trend",
    requirement: "Needs at least two recorded months.",
  },
  {
    id: "bank_simulate_scenario",
    title: "Spending scenarios",
    document: bank,
    detail:
      "Estimate how reducing recorded debits or canceling a recurring payment changes cash flow.",
    prompt: "What if I reduce spending by 20%?",
    keywords: "what if slider savings expenses",
    requirement: "Needs a verified debit target.",
  },
  {
    id: "balance_sheet_working_capital",
    title: "Working capital",
    document: balance,
    detail: "Subtract current liabilities from current assets.",
    prompt: "What is the working capital on this balance sheet?",
    keywords: "working liquidity assets obligations",
    requirement: "Needs reliable current assets and liabilities.",
  },
  {
    id: "balance_sheet_current_ratio",
    title: "Current ratio",
    document: balance,
    detail: "Compare current assets with current liabilities.",
    prompt: "What is the current ratio on this balance sheet?",
    keywords: "liquidity solvency",
    requirement:
      "Needs reliable current assets and nonzero current liabilities.",
  },
  {
    id: "balance_sheet_verify_reconciliation",
    title: "Balance sheet reconciliation",
    document: balance,
    detail: "Check whether reported assets equal liabilities plus equity.",
    prompt: "Does this balance sheet reconcile?",
    keywords: "does it balance difference accounting",
  },
  {
    id: "financial_calculator",
    title: "Financial calculator",
    detail: "Apply basic decimal arithmetic to verified inputs.",
    prompt:
      "Using verified inputs from my document, show the calculation for my savings rate.",
    keywords: "math percentages ratio goals",
    legacy: true,
  },
  {
    id: "workspace_full_audit",
    title: "Full workspace audit",
    detail: "Review available indicators and flag issues across the document.",
    prompt:
      "Run a full audit of this workspace and highlight the key findings.",
    keywords: "overview health deep dive report summary",
    legacy: true,
  },
];

export function capabilityHelpQuery(message) {
  const input = message.trim().toLowerCase().replace(/[’']/g, "");
  const command = input.match(/^\/(?:help|tools)(?:\s+(.+))?$/s);
  if (command) return command[1]?.trim() ?? "";
  const question = input
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const help =
    /^(?:help(?: me get started)?|what can you (?:do(?: for me)?|help(?: me)? with|analy[sz]e)|how can you help(?: me)?|what are you able to do|show me what you can do|what (?:financial )?(?:tools|capabilities) (?:do you (?:have|offer)|are available)|(?:show|list)(?: me)? (?:your|the|available|all) (?:financial )?(?:tools|capabilities)|how do i use (?:the )?(?:assistant|fingenie))$/;
  return help.test(question) ? "" : null;
}

export function capabilityAvailability(
  tool,
  { documentType, version, demo, demoSample },
) {
  if (tool.legacy && version === "2.0")
    return {
      label: "V1 only",
      reason: "This tool is available in the legacy Assistant.",
    };
  if (!documentType)
    return {
      label: "Choose a document",
      reason: "Open a processed document to use this example.",
    };
  if (tool.document && tool.document !== documentType) {
    return {
      label:
        tool.document === bank ? "Bank statements only" : "Balance sheets only",
      reason: "This tool does not apply to the selected document type.",
    };
  }
  if (
    demo &&
    (tool.demoLimited ||
      (demoSample === "partial" &&
        ["bank_projections", "bank_compare_months"].includes(tool.id)))
  ) {
    return {
      label: "Unavailable in this demo",
      reason:
        "This example needs data or filters outside the selected synthetic sample.",
    };
  }
  if (
    demoSample === "unreconciled" &&
    ["balance_sheet_current_ratio", "balance_sheet_working_capital"].includes(
      tool.id,
    )
  ) {
    return {
      label: "Unreconciled sample",
      reason: "This sample does not establish reliable liquidity figures.",
    };
  }
  return {
    label: tool.requirement ? "Depends on document data" : "Available",
    available: true,
  };
}
