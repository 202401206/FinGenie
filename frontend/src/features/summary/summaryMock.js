// Synthetic fixtures only. Never use these values for a real workspace.
export const DEMO_SUMMARY = {
  text: 'For this statement period, total deposits were INR 125000 and total withdrawals were INR 28649, resulting in a positive net cash flow of INR 96351. The closing balance is INR 142350.50.',
  calculation_ids: [
    'bank.total_credit.v1',
    'bank.total_debit.v1',
    'bank.net_cash_flow.v1',
    'bank.closing_balance.v1',
  ],
  source_refs: [
    {
      document_id: 'demo-statement',
      sheet_name: null,
      source_rows: [140, 141, 142],
      field_paths: [],
    },
  ],
  disclaimer: 'This is not financial advice.',
};

export const CALCULATION_LABELS = {
  'bank.total_credit.v1': 'Total deposits',
  'bank.total_debit.v1': 'Total withdrawals',
  'bank.net_cash_flow.v1': 'Net cash flow',
  'bank.closing_balance.v1': 'Closing balance',
};
