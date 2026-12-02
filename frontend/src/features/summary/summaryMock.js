// Synthetic fixtures only. Never use these values for a real workspace.
export const DEMO_TRANSACTIONS = [
  {
    id: "demo-1",
    date: "2026-10-24",
    description: "UPI/Zomato Media Ltd/Order-94821",
    demoCategory: "food",
    debit: 649.0,
    credit: null,
    balance: 142350.5,
    source_row: 142,
  },
  {
    id: "demo-2",
    date: "2026-10-22",
    description: "TCS LTD / OCT SALARY / CMS NEFT",
    debit: null,
    credit: 125000.0,
    balance: 142999.5,
    source_row: 141,
  },
  {
    id: "demo-3",
    date: "2026-10-15",
    description: "RENT PAYMENT TO LANDLORD S BALAJI",
    demoCategory: "housing",
    debit: 28000.0,
    credit: null,
    balance: 45419.5,
    source_row: 140,
  },
];

export const DEMO_SUMMARY = {
  text: "For this statement period, total deposits were INR 125000 and total withdrawals were INR 28649, resulting in a positive net cash flow of INR 96351. The closing balance is INR 142350.50.",
  calculation_ids: [
    "bank.total_credit.v1",
    "bank.total_debit.v1",
    "bank.net_cash_flow.v1",
    "bank.closing_balance.v1",
  ],
  source_refs: [
    {
      document_id: "demo-statement",
      sheet_name: null,
      source_rows: [140, 141, 142],
      field_paths: [],
    },
  ],
  disclaimer: "This is not financial advice.",
};

function demoSource(row) {
  return [{ ...DEMO_SUMMARY.source_refs[0], source_rows: [row.source_row] }];
}

function demoRanking(field) {
  return DEMO_TRANSACTIONS.filter((row) => row[field] > 0)
    .sort((a, b) => b[field] - a[field])
    .map((row) => ({
      amount: row[field],
      unit: "INR",
      date: row.date,
      description: row.description,
      source_refs: demoSource(row),
    }));
}

export const DEMO_ANALYSIS = {
  document_type: "bank_statement",
  charts: [
    {
      key: "debit_categories",
      unit: "INR",
      status: "available",
      series: [
        {
          key: "debit",
          points: DEMO_TRANSACTIONS.filter((row) => row.demoCategory).map(
            (row) => ({
              label: row.demoCategory,
              value: row.debit,
              source_refs: demoSource(row),
            }),
          ),
        },
      ],
    },
  ],
  largest_inflows: demoRanking("credit"),
  largest_outflows: demoRanking("debit"),
  analysis: {
    currency: "INR",
    reliability: "valid",
    metrics: [
      ["net_cash_flow", 96351, DEMO_SUMMARY.calculation_ids[2]],
      ["total_credit", 125000, DEMO_SUMMARY.calculation_ids[0]],
      ["total_debit", 28649, DEMO_SUMMARY.calculation_ids[1]],
      ["closing_balance", 142350.5, DEMO_SUMMARY.calculation_ids[3]],
    ].map(([key, value, calculation_id]) => ({
      key,
      value,
      calculation_id,
      unit: "INR",
      status: "available",
      source_refs: DEMO_SUMMARY.source_refs,
    })),
  },
};
