# Shared contracts

These documents describe the implemented backend boundaries through Sprint 3.
The mounted API's `/openapi.json` and Pydantic models are the source of request
and response shapes. Examples contain synthetic financial data only.
Affected-team review remains required when changing a shared contract.

## Endpoint and frontend guides

- [Implemented API routes and payloads](api/README.md)
- [Final backend/frontend handoff and release checklist](../docs/sprint-3-release-handoff.md)
- [Dashboard metrics, charts, units and availability](../docs/sprint-2-dashboard-api-handoff.md)
- [Chat and projections](../docs/sprint-3-api-handoff.md)
- [Settings and deletion](../docs/settings-api-handoff.md)
- [Business balance layouts](balance-sheet-layouts.md)
- [Projection calculator contract](bank-projections.md)

## Complete synthetic JSON examples

| Example | Purpose |
| --- | --- |
| [Bank statement](examples/bank-statement.json) | Standardized parsed document |
| [Balance sheet](examples/balance-sheet.json) | Standardized parsed snapshot, reported units |
| [Bank analysis](examples/financial-analysis.json) | Metrics and traceability |
| [Balance analysis](examples/balance-sheet-analysis.json) | Scaled money, ratios and reliability |
| [Bank dashboard](examples/bank-dashboard.json) | Metrics, charts and rankings |
| [Balance dashboard](examples/balance-sheet-dashboard.json) | Snapshot metrics and breakdowns |
| [Bank projections](examples/bank-projections.json) | Forecast points, runway and assumptions |

The dashboard and projection integration tests compare real parser/upload/read
results with the corresponding examples after normalizing generated IDs.
These public files contain no real customer data and are not live workspace IDs.

## Common data conventions

The original brainstorming document requires bank/account/period metadata,
opening/closing balances and transactions; business snapshots require company,
reporting date, currency, unit scale, assets/liabilities/equity and unknown data.
The implemented Pydantic schemas preserve those fields; optional metadata can
be missing rather than invented.

- User types are `personal` and `business`; document types are `bank_statement`
  and `balance_sheet`. Balance upload requires business.
- Dates are ISO YYYY-MM-DD. Missing values use null; zero and negative balances
  remain values. Amounts are JSON numbers with backend Decimal handling.
- Stored balance values stay in reported units. Analysis/dashboard money is
  already in base source currency after scaling once. Ratios are unscaled;
  preferences do not convert currencies.
- A source row is a one-based original CSV logical record or XLSX worksheet row,
  including preamble/header. A multiline quoted CSV record counts once.
  Original indices and worksheet names remain unchanged.
- `source_metadata` identifies document/sheet; `source_locations` adds scalar
  field row evidence. `unmapped` preserves unknown source content and location.
  Unknown financial rows may withhold a derived metric/forecast without making
  up activity or deleting the source.
- Analysis exposes reliability, metrics and warnings. Each metric contains
  key/value/unit/status/reason/calculation_id/source_refs. Missing inputs or zero
  denominators yield unavailable values with reasons. A 200 response can still
  contain unreliable or unavailable sections.
- AI text includes evidence and the financial-advice disclaimer. Numeric claims
  must pass calculation/number-guard checks. Summary/chat have an offline mode;
  passing offline tests is separate from live-provider acceptance.

See [verification](../docs/sprint-3-verification.md) for tested scope and remaining
release checks. Endpoint changes need Backend/Frontend review; document and
calculation changes also need AI + Analysis review. Update schemas, examples,
affected consumers and tests together; do not silently rename shared fields.
