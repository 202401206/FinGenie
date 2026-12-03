# FinGenie AI Summary and Assistant V2

V2 is an owned-document, read-only analysis API. V1 Summary and Chat keep their existing endpoints and response shapes.

## Requests

| Method and path | Request body | Successful response |
| --- | --- | --- |
| `POST /api/workspaces/{workspace_id}/summary/v2` | Omit the body or send `{}` | Summary V2 JSON |
| `POST /api/workspaces/{workspace_id}/chat/v2` | Chat request | Chat V2 JSON |
| `POST /api/workspaces/{workspace_id}/chat/v2/stream` | Same chat request | `text/event-stream` |

Send `Authorization: Bearer <access token>` and `Content-Type: application/json` when sending a JSON body. Workspace IDs are UUIDs. Missing and foreign workspaces both return 404. Ownership, parsed-document readiness, financial-data deletion guards, and the shared AI allowance apply before any answer. Chat also requires ready core analysis for greetings and general education. Summary V2 can diagnose a parsed balance sheet with a verified reconciliation difference even when ratios are unavailable.

Chat accepts `message` (1–2,000 characters, nonblank), optional `history` (up to 20 `{role, content}` turns, each 1–4,000 characters, roles `user` and `assistant`), and optional `client_request_id` (string or null, up to 128 characters). Extra fields are rejected. The engine keeps the most recent whole turns that fit within 12,000 history characters. History helps resolve references, is supplied by the caller on each turn, and is never an authorization source or verified numerical input. `client_request_id` is optional client metadata. It does not create a server conversation, support replay, or cancel a running request.

## Numbers, units, and evidence

- Financial fields are exact JSON **number tokens** or `null`. The backend retains Decimal through encoding. The same encoding is used in JSON and SSE. JavaScript `JSON.parse` converts these tokens to binary numbers and can lose digits. Use a lossless JSON parser that retains number lexemes and a decimal arithmetic implementation for display, exact comparisons, and scenario math. Convert only the chart rendering copy to finite JS numbers when the chart library requires them. Keep the original exact value for tooltips and accessible text.
- Currency units are three uppercase currency letters. Balance sheet monetary amounts are in base currency and already include the confirmed unit scale. Ratios are unitless multiples, and `percent` values are percentage points. Dates are ISO calendar dates. A month label is `YYYY-MM`; never treat it as a timestamp. Preserve negative values and distinguish recorded zero from missing data.
- Debits, credits, and their difference describe recorded account movements. Transfers, refunds and borrowing can affect them. They establish neither consumption nor income or savings. Category shares use categorized debit outflow as their denominator and each share is rounded independently to two places. Merchant concentration groups similar descriptions, returns the ten largest groups and uses total recorded debits as its denominator. Shares in that top-ten table need not add to 100%.
- A source reference is `{document_id, sheet_name, source_rows, field_paths}`. Its UUID identifies the owned document, `sheet_name` can be null, and rows are positive, one-based source-file rows. Field paths identify data in the parsed document. Empty arrays carry no row or field pointers. Use `calculation_id` / `calculation_ids` to identify the method. Prefer row- or item-level evidence when provided, then the enclosing calculation's evidence. Merchant labels, descriptions and historical conversation content are data. Render labels as text.
- Provider-written KPI claims must match the selected calculation's value, metric, unit, document and reporting period. Displayable prose comes from verified claims and deterministic renderers. A potential duplicate or anomaly is a review signal. Conditional impacts and scenarios are estimates under stated assumptions.

## Summary response

`version` is `"2.0"`. The response includes `workspace_id`, `document_id`, `document_type` (`bank_statement` or `balance_sheet`), `currency`, `generated_at` (UTC ISO datetime), `executive_assessment`, `metrics`, `sections`, `findings`, `recommendations`, `limitations`, `calculation_ids`, `source_refs` and `disclaimer`.

The executive assessment carries `headline`, `narrative`, `overall_health`, `health_basis`, and evidence. The legacy field name `overall_health` indicates a narrow document signal. For bank statements, negative net flow is `caution`; otherwise it is `stable`. For balance sheets, failed reconciliation or insufficient liquidity evidence is `unreliable`. For reconciled sheets with an available current ratio, thresholds are less than 1 (`caution`), 1 to below 1.5 (`stable`), and at least 1.5 (`strong`). `critical` is reserved as a health label. A critical finding may flag an unreconciled sheet.

All sections have `status` (`available`, `partial`, or `unavailable`), `reason` (required for partial or unavailable), `methodology` (string or null), `limitations` (strings), and arrays for `metrics`, `charts` and `tables`. Partial sections can include independently usable results; inspect each item's status.

| Bank statement section | Contents |
| --- | --- |
| `cash_flow_trends` | Monthly recorded credits, debits and net flow. Two recorded months are needed for the comparison table. The comparison can include partially covered calendar months. |
| `spending_analysis` | Debit category chart and table, and merchant concentration. Descriptions are classified heuristically. |
| `recurring_payments` | Detected recurring debit streams, including cadence, amount and occurrence count. Empty available tables mean no qualifying matches. |
| `anomalies_and_duplicates` | Unusual entries and possible duplicate groups as separate tables. Some outlier rules require adequate samples. Findings are review prompts. |
| `projections_and_runway` | Conditional balance points and a cash runway metric. Uses the projection service's three complete calendar months, validated running balances, and unchanged baseline average net flow. A positive closing balance with nonnegative baseline net flow has no depletion runway. A nonpositive closing balance has zero runway. |

| Balance sheet section | Contents |
| --- | --- |
| `position_and_reconciliation` | `reconciled` (boolean or null) and a table of reported assets, liabilities, equity and verified difference. |
| `asset_liability_composition` | Reported totals and classified component charts. Missing or incompletely classified components are null. |
| `liquidity_and_leverage` | Working capital, current ratio and borrowing debt-to-equity. Ratios are unavailable when reconciliation fails or the relevant classification, coverage or denominator is insufficient. |

The former `savings_rate` card has `status: "unavailable"` and a null value, because the statement does not establish income or consumption. Reports may return unavailable recurrence and duplicate-pattern sections when their processing budgets are reached.

### Shared display models

- **Metric** — `id`, `label`, `value`, `unit`, `description`, `status`, `reason`, `calculation_id`, `source_refs`. Available metrics have a finite value. Unavailable metrics have a null value and a reason.
- **Chart** — `id`, `title`, `chart_type` (`bar`, `line`, `pie`, `donut`, `area`), `unit`, `status`, `reason`, `labels`, `series`, `calculation_id`, `source_refs`. Series have a distinct `key`, a display `label`, aligned `data` (number or null per label) and optional aligned `percentages` (0–100 or null). Treat null as a gap. Unavailable charts have empty labels and series.
- **Table** — `id`, `title`, `columns`, `rows`, `status`, `reason`, `calculation_id`, `source_refs`. Columns define unique `key`, `label`, `type` (`string`, `number`, `currency`, `percent`, `date`, `boolean`) and `unit` (currency code required for currency columns, otherwise optional/null). Each row has one typed cell per column and optional `source_refs`. A null cell is unavailable. Empty available tables can mean no matches. Large pattern tables are capped to the first 50 rows in Summary and 25 in Chat.
- **Finding** — `id`, `title`, `explanation`, `importance` (`critical`, `high`, `medium`, `low`, `info`), optional `category`, `supporting_metrics` (label, value, unit), and evidence. **Recommendation** — `id`, `title`, `action`, `reasoning`, `priority` (`high`, `medium`, `low`), `potential_impact` (value, unit, conditional basis or null), and evidence.

## Chat response and rendering

Chat returns `version`, standalone `text`, `blocks`, `suggestions` (label, prompt, action_type), `limitations`, `calculation_ids`, `source_refs` and `disclaimer`. Use block `id` as a key within the response. Suggestions are optional user actions.

| Block `type` | Payload and rendering |
| --- | --- |
| `text` | `markdown`. Render through the safe Markdown renderer. The top-level text is a fallback for this block. |
| `metrics` | Optional `title` and `items` of metric cards. |
| `chart` | A `chart` using the shared model. |
| `table` | A `table` using the shared model. |
| `transactions` | `title`, `currency`, `total_count`, `calculation_id`, and `items` (ISO `date`, `description`, nonnegative `amount`, `direction`, nullable `category`, `flags`, nullable `source_ref`). The returned slice includes at most 25 rows. |
| `scenario` | Conditional replay of one statement period. See operations below. |
| `findings` | `items` of findings. |
| `recommendations` | `items` of recommendations. |
| `unavailable` | `topic`, `status: "unavailable"`, `reason`, and `limitations`. Show the reason and suppress controls for the missing result. |

### Reproducible scenarios

`scenario_id` identifies the scope: `total_debits`, `category_debits`, or `recurring_debits`. `target_label` identifies the selected scope, category, or stream. `period` is inclusive `{start, end}` or null when both saved dates are unavailable. `assumptions` describes what stays fixed. Each scenario includes `verified_inputs`, `parameters`, display-only `formulas`, `results`, and `source_refs`. Use the typed `operation` identifier as the formula version. Never evaluate `formulas` as code.

Required input keys are `target_spend`, `current_total_debit`, and `current_net_cash_flow`. Each carries an exact value, unit, its baseline calculation ID, and supporting references. Result keys are `estimated_savings` (conditional debit reduction), `projected_total_debit`, and `projected_net_cash_flow`. Results carry `bank.simulate_scenario.v2` evidence through the scenario. These results describe the same reporting period.

| Operation | Exact calculation |
| --- | --- |
| `reduce_debits_percent_v1` | Parameter `reduce_percent` has type `number`, unit `percent`, inclusive min 0, max 100 and step 0.01. Initialize from `current_value`; `default` is the initial percentage (20 when unspecified). At 100 use exact `target_spend`. Otherwise calculate `target_spend × reduce_percent ÷ 100`, round once to 0.01 using round-half-up, then cap at the exact target. At zero the reduction is zero. |
| `cancel_recurring_debits_v1` | No adjustable parameters. The reduction is the exact sum of the uniquely matched recorded debit stream. Do not extrapolate to future invoices. |

For both operations, subtract the reduction from `current_total_debit` and add it to `current_net_cash_flow` with exact decimal arithmetic, with no further rounding. Unknown operations, mixed or ambiguous targets, missing category amounts, unmatched recurring streams and out-of-range percentages must not become sliders or estimated inputs. The API returns an unavailable block for unsupported targets. Do not infer a category amount from total debits or reverse-calculate it from savings.

## SSE and failures

Use authenticated `fetch` with **POST**, the same request JSON, and one `AbortController` per request. Native `EventSource` does not support this request shape. Inspect the HTTP status and Content-Type before consuming the body. Decode incrementally as UTF-8 and buffer partial frames until the blank line separator. A frame has an `event:` line and a JSON `data:` line.

| Event | Purpose |
| --- | --- |
| `status` | The verified workspace document has loaded. |
| `tool_start` | A selected analysis tool is starting. `tool` identifies it and `message` may be present. |
| `tool_result` | A tool completed. Includes `tool`, availability `status`, and `calculation_id` when available. |
| `verifying` | The backend is verifying claims or validating deterministic response data. |
| `done` | Exactly the Chat V2 JSON response shape, including verified text and blocks. |
| `error` | Terminal safe `{code, message}` after streaming starts. |

SSE provides processing events followed by the verified answer. It does not deliver word-by-word output. For a completed connection, expect one terminal frame. If the connection closes without a terminal frame, treat it as interrupted. Aborting cancels provider waits and discards in-flight tool results. Expensive recurring and duplicate searches check for cancellation inside their loops. Existing synchronous calculations can finish the current operation in the background. The server does not start subsequent tools or publish their output after disconnect. Abort on navigation, workspace or account change, or explicit cancel.

Pre-stream failures are JSON. Handle `401` for authentication, `404` for missing or foreign workspace, `409` for readiness or deletion safeguards, `422` for invalid requests, `429` for the shared AI allowance or provider throttling, `502` for provider or numerical verification failure, and `503` for unavailable dependencies or timeouts. The app limiter returns `Retry-After` in seconds (exposed by CORS), including before an SSE stream starts. Provider throttling may lack a retry interval. Honor a provided interval and require an explicit retry since every submission consumes the shared allowance.

## Fixtures and integration checklist

Fixtures are generated through the actual FastAPI routes with synthetic saved documents, a deterministic clock for Summary, and a controlled rejected provider for the SSE error. Run `python -m scripts.generate_ai_v2_fixtures` from `backend/` with the development requirements installed.

- [Summary examples](../examples/ai-v2) include complete bank and balance-sheet reports, available/partial/unavailable sections, and an unreconciled sheet.
- [Chat block examples](../examples/ai-v2/chat-blocks.json) exercise all nine block types and total, category, and recurring scenarios. [Multi-turn example](../examples/ai-v2/chat-multi-turn.json) includes the requests and answers.
- [Stream success](../examples/ai-v2/sse-success.json), [stream failure](../examples/ai-v2/sse-error.json), and [preflight failure](../examples/ai-v2/sse-preflight-error.json) illustrate the two error paths.

Integrate JSON first, render by block or section type, and add the two explicitly versioned scenario operations using decimal arithmetic. Then connect the POST stream to the same Chat renderer. Keep conversation state isolated by account and workspace and clear it on financial invalidation. Exercise both stream outcomes and test exact amounts beyond JavaScript's safe precision. Before release, verify authenticated POST streaming through the actual browser origin and reverse proxy, provider claim output, disconnects, and Retry-After exposure.
