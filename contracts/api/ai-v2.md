# FinGenie AI Summary & Assistant V2 — Proposed API Contract

> **Status:** Proposed for Frontend/Backend parallel development (Branch: `feat/ai-summary-assistant-v2`).
> **Backward Compatibility:** All V1 endpoints (`POST /api/workspaces/{id}/summary`, `POST /api/workspaces/{id}/chat`) remain unchanged.

---

## 1. Design Principles & Separation of Responsibilities

1. **AI decides relevance & presentation:** The LLM selects which deterministic tools to invoke, interprets the results, writes concise narrative explanations, and chooses which response blocks (`text`, `metrics`, `chart`, `table`, `transactions`, `scenario`, `findings`, `recommendations`, `unavailable`) best answer the user's question.
2. **Deterministic engine calculates all numbers:** Every monetary amount, percentage, ratio, projection, and scenario result comes from `app/analysis/*` and `app/ai/tools.py` using `Decimal` arithmetic. All responses pass through Number Guard (`verify_tool_results_text` / `claim_guard`).
3. **Frontend decides rendering:** The API returns typed, self-describing JSON blocks with numerical data points, units, calculation IDs, and 1-based source references. The frontend renders charts, metric cards, tables, and interactive scenario sliders directly from structured fields without parsing numbers out of Markdown.
4. **Security & Isolation:** Same auth (`Authorization: Bearer <Supabase access token>`), workspace ownership (`404` for missing/foreign), readiness gating (`409 analysis_not_ready`), and shared AI rate limits (`429` with `Retry-After`).

---

## 2. Endpoints Overview

| Method | Path | Purpose | Response Type |
| --- | --- | --- | --- |
| `POST` | `/api/workspaces/{workspace_id}/summary/v2` | Comprehensive structured financial assessment (bank statement or balance sheet) | `application/json` (`SummaryV2Response`) |
| `POST` | `/api/workspaces/{workspace_id}/chat/v2` | Context-aware conversational assistant with structured blocks & scenarios | `application/json` (`ChatV2Response`) |
| `POST` | `/api/workspaces/{workspace_id}/chat/v2/stream` | Streaming Chat V2 with real processing events & cancellation support | `text/event-stream` (SSE) |

---

## 3. Shared Primitives

### `SourceRef`
```json
{
  "document_id": "10000000-0000-4000-8000-000000000001",
  "sheet_name": "Statement",
  "source_rows": [4, 12, 19],
  "field_paths": ["transactions[2].debit", "transactions[10].debit"]
}
```

### `MetricCard`
```json
{
  "id": "net_cash_flow",
  "label": "Net Cash Flow",
  "value": 34500.00,
  "unit": "INR",
  "description": "Total credits minus total debits across the statement period.",
  "status": "available",
  "reason": null,
  "calculation_id": "bank.net_cash_flow.v1",
  "source_refs": []
}
```
- `status`: `"available" | "unavailable"`
- `value`: `number | null` (JSON number, never `NaN`/`Inf`; `null` when `status == "unavailable"`)
- `reason`: `string | null` (required when `status == "unavailable"`)

### `ChartData`
```json
{
  "id": "spending_by_category",
  "title": "Spending by Category",
  "chart_type": "donut",
  "unit": "INR",
  "status": "available",
  "reason": null,
  "labels": ["Food and Groceries", "Bills", "Shopping"],
  "series": [
    {
      "key": "amount",
      "label": "Amount Spent",
      "data": [18500.00, 12000.00, 9500.00],
      "percentages": [46.25, 30.00, 23.75]
    }
  ],
  "calculation_id": "bank.spending_categories.v1",
  "source_refs": []
}
```
- `chart_type`: `"bar" | "line" | "pie" | "donut" | "area"`
- `labels`: `string[]` (aligned by index with `series[i].data`)
- `series`: `ChartSeries[]` where `data` is `(number | null)[]` and optional `percentages` is `(number | null)[]`.

### `TableData`
```json
{
  "id": "recurring_payments",
  "title": "Recurring Payments & Subscriptions",
  "columns": [
    { "key": "description", "label": "Merchant", "type": "string" },
    { "key": "cadence", "label": "Cadence", "type": "string" },
    { "key": "average_amount", "label": "Avg Amount", "type": "currency", "unit": "INR" },
    { "key": "occurrence_count", "label": "Occurrences", "type": "number" }
  ],
  "rows": [
    {
      "description": "NETFLIX",
      "cadence": "monthly",
      "average_amount": 649.00,
      "occurrence_count": 3,
      "source_refs": []
    }
  ],
  "status": "available",
  "reason": null,
  "calculation_id": "bank.recurring_transactions.v1",
  "source_refs": []
}
```
- `columns[].type`: `"string" | "number" | "currency" | "percent" | "date" | "boolean"`

### `FindingItem`
```json
{
  "id": "finding_high_food_spend",
  "title": "High Concentration in Food and Groceries",
  "explanation": "Food and Groceries accounts for 46.25% of total debit spending.",
  "importance": "high",
  "category": "spending_patterns",
  "supporting_metrics": [
    { "label": "Category Spend", "value": 18500.00, "unit": "INR" },
    { "label": "Share of Debits", "value": 46.25, "unit": "percent" }
  ],
  "calculation_ids": ["bank.spending_categories.v1"],
  "source_refs": []
}
```
- `importance`: `"critical" | "high" | "medium" | "low" | "info"`

### `RecommendationItem`
```json
{
  "id": "rec_duplicate_review",
  "title": "Review Potential Duplicate Charge",
  "action": "Verify whether the repeated charge of INR 1,499.00 at ACME STORE was billed twice.",
  "reasoning": "Two identical debits occurred on the same date with matching merchant descriptions.",
  "priority": "high",
  "potential_impact": {
    "value": 1499.00,
    "unit": "INR",
    "basis": "Refund of single duplicate debit"
  },
  "calculation_ids": ["bank.duplicate_transactions.v1"],
  "source_refs": []
}
```
- `priority`: `"high" | "medium" | "low"`
- `potential_impact`: optional `{ "value": number, "unit": string, "basis": string } | null`

### `SectionAvailability`
Every major section in Summary V2 (and unavailable blocks in Chat V2) includes:
- `status`: `"available" | "partial" | "unavailable"`
- `reason`: `string | null` (present when `partial` or `unavailable`)
- `limitations`: `string[]` (methodology caveats, sample size notes, or missing optional fields)
- `methodology`: `string | null` (e.g., `"IQR 1.5x fence + 30% month-over-month spike detection"`)

---

## 4. Summary V2 Contract

### Request
`POST /api/workspaces/{workspace_id}/summary/v2`
- Body: Optional `{}` (no required fields; reserves room for future options with `extra="forbid"`).

### Response: `SummaryV2Response`
```json
{
  "version": "2.0",
  "workspace_id": "UUID",
  "document_id": "UUID",
  "document_type": "bank_statement | balance_sheet",
  "currency": "INR",
  "generated_at": "2026-12-03T08:15:00Z",
  "executive_assessment": {
    "headline": "string",
    "narrative": "string (Number Guard verified)",
    "overall_health": "strong | stable | caution | critical | unreliable",
    "calculation_ids": ["string"],
    "source_refs": []
  },
  "metrics": [MetricCard],
  "sections": {
    // Bank statement sections OR Balance sheet sections (see below)
  },
  "findings": [FindingItem],
  "recommendations": [RecommendationItem],
  "limitations": ["string"],
  "calculation_ids": ["string"],
  "source_refs": [SourceRef],
  "disclaimer": "This is not financial advice."
}
```

#### Bank Statement `sections` keys:
1. `cash_flow_trends`: `status`, `methodology`, `limitations`, `charts` (monthly inflow/outflow/net bar/line chart), `month_over_month` (table/comparison deltas), `metrics` (highest income month, highest expense month, average monthly expenses, savings rate).
2. `spending_analysis`: `status`, `methodology`, `limitations`, `charts` (category breakdown donut/bar), `tables` (category summary, top merchant concentration), `metrics`.
3. `recurring_payments`: `status`, `methodology`, `limitations`, `tables` (detected streams with cadence, avg amount, total amount, occurrence count), `metrics` (total recurring spend, stream count).
4. `anomalies_and_duplicates`: `status`, `methodology`, `limitations`, `unusual_transactions` (table with amount, date, description, `reasons[]`, `source_refs`), `duplicate_groups` (table with group_id, date, amount, direction, occurrences, `source_refs`).
5. `projections_and_runway`: `status`, `reason`, `methodology`, `limitations`, `charts` (projected balance line chart), `metrics` (projected closing balance, cash runway months).

#### Balance Sheet `sections` keys:
1. `position_and_reconciliation`: `status`, `methodology`, `limitations`, `reconciled` (`bool`), `balance_difference` (`MetricCard`), `summary_table` (Assets vs. Liabilities + Equity).
2. `asset_liability_composition`: `status`, `methodology`, `limitations`, `charts` (reported totals bar, current vs non-current composition), `tables` (line-item breakdown).
3. `liquidity_and_leverage`: `status`, `methodology`, `limitations`, `metrics` (working capital, current ratio, debt-to-equity).

---

## 5. Chat V2 Contract

### Request: `ChatV2Request`
`POST /api/workspaces/{workspace_id}/chat/v2` (and `/chat/v2/stream`)

```json
{
  "message": "Why is that so high?",
  "history": [
    {
      "role": "user",
      "content": "Show my spending categories"
    },
    {
      "role": "assistant",
      "content": "Food and Groceries was your largest category at INR 18,500.00 (46.25%)."
    }
  ],
  "client_request_id": "optional-uuid-or-string"
}
```
- `message`: `string` (1..2000 non-whitespace chars).
- `history`: `ChatTurn[]` (optional, default `[]`, max 20 recent turns; each turn has `role: "user" | "assistant"` and `content: string` up to 4000 chars).
- `client_request_id`: optional string for tracing/cancellation.

### Supported Response Block Types (`blocks[]`)

Every block is a discriminated union on `"type"`:

1. **`text`**:
   - `{ "type": "text", "id": "blk_1", "markdown": "..." }`
2. **`metrics`**:
   - `{ "type": "metrics", "id": "blk_2", "title": "Key Metrics", "items": [MetricCard] }`
3. **`chart`**:
   - `{ "type": "chart", "id": "blk_3", "chart": ChartData }`
4. **`table`**:
   - `{ "type": "table", "id": "blk_4", "table": TableData }`
5. **`transactions`**:
   - `{ "type": "transactions", "id": "blk_5", "title": "Matching Transactions", "currency": "INR", "total_count": 12, "items": [{ "date": "2026-01-15", "description": "SWIGGY", "amount": 540.00, "direction": "debit", "category": "Food and Groceries", "flags": ["recurring"], "source_ref": SourceRef }], "calculation_id": "bank.query_transactions.v1" }`
6. **`scenario`**:
   - Interactive what-if scenario block with verified baseline, adjustable parameters, formula, and computed outcome:
   ```json
   {
     "type": "scenario",
     "id": "blk_6",
     "title": "Reduce Food & Groceries Spending",
     "description": "Models cutting Food and Groceries debits by a target percentage.",
     "verified_inputs": [
       { "key": "current_category_spend", "label": "Current Food & Groceries Spend", "value": 18500.00, "unit": "INR", "calculation_id": "bank.spending_categories.v1", "source_refs": [] },
       { "key": "current_net_cash_flow", "label": "Current Net Cash Flow", "value": 34500.00, "unit": "INR", "calculation_id": "bank.net_cash_flow.v1", "source_refs": [] }
     ],
     "parameters": [
       { "key": "reduce_percent", "label": "Reduction Percentage", "type": "number", "unit": "percent", "min": 0, "max": 100, "step": 5, "default": 20, "current_value": 20 }
     ],
     "formulas": [
       "estimated_savings = current_category_spend * (reduce_percent / 100)",
       "projected_net_cash_flow = current_net_cash_flow + estimated_savings"
     ],
     "results": [
       { "key": "estimated_savings", "label": "Estimated Savings", "value": 3700.00, "unit": "INR", "calculation_id": "bank.simulate_scenario.v1" },
       { "key": "projected_net_cash_flow", "label": "Projected Net Cash Flow", "value": 38200.00, "unit": "INR", "calculation_id": "bank.simulate_scenario.v1" }
     ],
     "source_refs": []
   }
   ```
7. **`findings`**:
   - `{ "type": "findings", "id": "blk_7", "items": [FindingItem] }`
8. **`recommendations`**:
   - `{ "type": "recommendations", "id": "blk_8", "items": [RecommendationItem] }`
9. **`unavailable`**:
   - `{ "type": "unavailable", "id": "blk_9", "topic": "cash_runway", "status": "unavailable", "reason": "Cash runway requires negative average monthly net cash flow or complete balance history.", "limitations": ["Net cash flow is positive across the statement period."] }`

### Response: `ChatV2Response`
```json
{
  "version": "2.0",
  "text": "Fallback/combined markdown summary for accessibility & Number Guard.",
  "blocks": [
    { "type": "text", "id": "blk_1", "markdown": "..." },
    { "type": "chart", "id": "blk_2", "chart": { } }
  ],
  "suggestions": [
    {
      "label": "Compare with previous month",
      "prompt": "Compare this month's spending with the previous month",
      "action_type": "query"
    },
    {
      "label": "Simulate 20% reduction",
      "prompt": "What if I reduce Food and Groceries by 20%?",
      "action_type": "scenario"
    }
  ],
  "limitations": [],
  "calculation_ids": ["bank.spending_categories.v1"],
  "source_refs": [],
  "disclaimer": "This is not financial advice."
}
```

### Streaming Events (`POST /api/workspaces/{workspace_id}/chat/v2/stream`)
Returns `Content-Type: text/event-stream`. Each SSE frame uses `event: <name>` and `data: <json>`:
- `event: status` — `{"stage": "retrieving_data", "message": "Loading verified workspace document..."}`
- `event: tool_start` — `{"tool": "bank_spending_categories", "message": "Analyzing spending categories..."}`
- `event: tool_result` — `{"tool": "bank_spending_categories", "status": "available", "calculation_id": "bank.spending_categories.v1"}`
- `event: verifying` — `{"stage": "number_guard", "message": "Verifying numeric claims against deterministic results..."}`
- `event: done` — Full `ChatV2Response` JSON object.
- `event: error` — `{"code": "ai_validation_failed | provider_unavailable | ...", "message": "..."}`
- **Cancellation:** Aborting the HTTP connection (`AbortController.abort()` on the frontend) triggers `request.is_disconnected()` in FastAPI, halting further LLM/tool iterations immediately.

---

## 6. Unavailable & Unsupported Analytical Results

The backend never fabricates values when data is missing or mathematically undefined. It surfaces explicit `status: "unavailable"` with `reason` and `limitations`:

| Condition | Document Type | Affected Result | Status & Reason |
| --- | --- | --- | --- |
| Balance sheet does not reconcile (`Assets != Liabilities + Equity`) | `balance_sheet` | Executive assessment & ratios | `overall_health: "unreliable"`, `balance_difference` reported; recommendations flag discrepancy first. |
| Missing/zero current liabilities | `balance_sheet` | `current_ratio` | `status: "unavailable"`, `"Current liabilities must be non-zero to compute current ratio."` |
| Missing/zero equity or incomplete liability classifications | `balance_sheet` | `debt_to_equity` | `status: "unavailable"`, `"Reported total equity must be present and nonzero."` / `"Liability amounts or classifications are incomplete."` |
| Missing `unit_scale` or `currency` | `balance_sheet` | All scaled metrics & Summary V2 | Blocked at readiness gate (`409 analysis_not_ready`) or marked `unavailable`. |
| Fewer than 2 distinct months in statement | `bank_statement` | Month-over-month comparison & projections | `status: "unavailable"`, `"At least 2 months of data are required for trend comparison/projections."` |
| Positive net cash flow | `bank_statement` | `cash_runway` | `status: "unavailable"` (or `"not_applicable"` note), `"Cash runway is only computed when net cash flow is negative (net burn)."` |
| Missing running balances on transactions | `bank_statement` | Balance projections | `status: "unavailable"`, `"Complete running balance history is required for projections."` |
| Fewer than 3 debit transactions (or IQR = 0) | `bank_statement` | Statistical outlier detection | `status: "unavailable"`, `"Insufficient transaction sample size for statistical outlier detection."` |
| External/non-document queries (tax law, stock prices, credit score) | Both | Chat V2 | `unavailable` block explaining FinGenie only analyzes verified workspace documents. |
