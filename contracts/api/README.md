# V1 endpoint contract

This file describes the implemented V1 routes and their frontend contracts.
Sprint 3 chat and bank projections are integrated on the release branch. See
the [final frontend/release handoff](../../docs/sprint-3-release-handoff.md) and
[verification scope](../../docs/sprint-3-verification.md). Deployed-host,
live-provider and browser acceptance remain separate release checks.

| Sprint | Method | Path | Success |
| --- | --- | --- | --- |
| Initial | GET | `/api/health` | 200 |
| 1 foundation | GET | `/api/me` | 200 |
| 1 | POST | `/api/upload` | 201 |
| 1 | GET | `/api/workspaces` | 200 |
| 1 | GET | `/api/workspaces/{id}` | 200 |
| 1 | GET | `/api/workspaces/{id}/transactions` | 200 |
| 2 | GET | `/api/workspaces/{id}/analysis` | 200 |
| 2 | GET | `/api/workspaces/{id}/dashboard` | 200 |
| 2 | POST | `/api/workspaces/{id}/summary` | 200 |
| 2 | GET | `/api/upload-attempts` | 200 |
| 2 | GET | `/api/upload-attempts/{attempt_id}` | 200 |
| 2 | POST | `/api/upload-attempts/{attempt_id}/recover` | 200 |
| 2 | GET | `/api/me/preferences` | 200 |
| 2 | PATCH | `/api/me/preferences` | 200 |
| 2 | DELETE | `/api/me/data` | 200 |
| 3 | POST | `/api/workspaces/{id}/chat` | 200 |
| 3 | GET | `/api/workspaces/{id}/projections` | 200 |

## Common rules

Health is public. Every other endpoint requires
`Authorization: Bearer <Supabase access token>`. Verify token signature, expiry,
issuer/audience as appropriate; derive the user from the verified token. All
workspace routes enforce ownership, including transactions, AI and projections.
Uploads/listing are scoped to the authenticated user. A nonexistent or unowned
workspace returns 404 to avoid disclosing another user's data.

Supabase Auth handles signup/login: no duplicate password authentication endpoints.
JSON endpoints use `Content-Type: application/json`; upload uses multipart.
List endpoints accept `limit` (default 50, range 1-100) and `offset` (default 0,
nonnegative). Stable ordering: workspaces by `created_at DESC, id DESC`, transactions
by original `source_row ASC, id ASC`. Pagination uses the limits above.
`{id}` is a workspace UUID. Responses expose no private storage paths or keys.

## Initial: health

`GET /api/health`, no body, no auth. Current response:

```json
{"status": "ok", "service": "fingenie-api"}
```

This is a liveness check only. It does not connect to any external service.

## Sprint 1 foundation: current user

`GET /api/me` requires `Authorization: Bearer <Supabase access token>`.
FastAPI checks the token with the project's Supabase Auth server at `/auth/v1/user`.
It does not decode and trust a client-supplied user ID or JWT payload.

200 response: `{"id":"20000000-0000-4000-8000-000000000001"}` (synthetic example).
Only the verified user UUID is returned, with no email, token or user metadata.
Missing, malformed, invalid or expired tokens return 401 and `WWW-Authenticate: Bearer`.
Missing server configuration, an unavailable Auth service or malformed upstream
responses return 503 `auth_unavailable`, without upstream error details.
This endpoint does not replace Supabase's signup/login API.

## Sprint 1: upload and workspaces

`POST /api/upload`: multipart fields `user_type` (`personal`/`business`),
`document_type` (`bank_statement`/`balance_sheet`), `file` (CSV/XLSX bytes).
No client-provided owner ID. The browser sets the multipart boundary; callers
using FormData must not manually set `Content-Type`.

Bank statements are accepted for personal and business workspaces. Balance sheets
are accepted for business workspaces in CSV or XLSX (layouts A and B). Submitting
a personal balance sheet returns 422 `unsupported_document_type`. The response
shape is the same for both document types. Balance amounts stay in reported units
and the reporting date stays in parsed JSON. The bank period columns stay null.

The working intake caps are 5 MiB for source files and 25 MiB for expanded XLSX.
See [upload limits](../../backend/app/services/upload-validation.md) and
[upload orchestration](../../backend/app/services/upload.md).

Validate allowed combinations, file type/content, required columns and eventual
size limit; then parse and validate standardized JSON. The synchronous flow is:
return 201 only after parsing and persistence succeed. Do not imply background
processing or add a queue. Never accept PDF or arbitrary renamed content.

Example 201:

```json
{
  "workspace": {
    "id": "20000000-0000-4000-8000-000000000001",
    "name": "Synthetic January statement",
    "user_type": "personal",
    "document_type": "bank_statement",
    "created_at": "2026-01-31T12:00:00Z"
  },
  "document": {
    "id": "10000000-0000-4000-8000-000000000001",
    "status": "parsed"
  }
}
```

Name generation/defaults remain a Backend/UI agreement; `name` is not an additional
required upload field. Do not calculate summaries or call an LLM during upload.

`GET /api/workspaces?limit=50&offset=0`: no body; current user's workspaces only.
Each item has the same fields as the `workspace` object above. Example 200:

```json
{
  "items": [
    {
      "id": "20000000-0000-4000-8000-000000000001",
      "name": "Synthetic January statement",
      "user_type": "personal",
      "document_type": "bank_statement",
      "created_at": "2026-01-31T12:00:00Z"
    }
  ],
  "limit": 50,
  "offset": 0,
  "total": 1
}
```

`GET /api/workspaces/{id}`: no body. Example 200:

```json
{
  "workspace": {
    "id": "20000000-0000-4000-8000-000000000001",
    "name": "Synthetic January statement",
    "user_type": "personal",
    "document_type": "bank_statement",
    "created_at": "2026-01-31T12:00:00Z"
  },
  "documents": [
    {
      "id": "10000000-0000-4000-8000-000000000001",
      "status": "parsed",
      "original_filename": "synthetic-bank.csv",
      "currency": "INR",
      "period_start": "2026-01-01",
      "period_end": "2026-01-31"
    }
  ]
}
```

An array anticipates the PDF's potential multi-file extension; V1 holds one file.
Balance-sheet period dates may be null; reporting date remains in parsed JSON.
Sanitize any displayed original filename. Do not expose raw financial content in lists.

`GET /api/workspaces/{id}/transactions?limit=50&offset=0`: no body. Example 200:

```json
{
  "items": [
    {
      "id": "30000000-0000-4000-8000-000000000001",
      "document_id": "10000000-0000-4000-8000-000000000001",
      "date": "2026-01-05",
      "description": "Synthetic salary",
      "debit": 0,
      "credit": 5000,
      "balance": 15000,
      "source_row": 6
    }
  ],
  "limit": 50,
  "offset": 0,
  "total": 1
}
```

This one-item response illustrates the shape independently of the three-row fixture.
Balance-sheet workspaces return 409 `unsupported_document_type`. Date/category
filters can be proposed when their UI is designed; none are promised here.

## Sprint 2 dashboard

`GET /api/workspaces/{workspace_id}/dashboard` reads the signed-in user's saved
document. Send Authorization with the bearer access token and no body. The 200
response contains workspace_id, document_id, document_type, nullable metadata,
the analysis envelope, typed charts, and separate largest_inflows/largest_outflows.

See the complete [bank dashboard](../examples/bank-dashboard.json) and
[balance sheet dashboard](../examples/balance-sheet-dashboard.json) examples, and
the [frontend handoff](../../docs/sprint-2-dashboard-api-handoff.md) for all keys,
formulas, units, source references and limitations.

Charts cover the entire saved document. Bank flow charts show observed dates
and months. Missing periods are gaps. Daily balances require verified chronology.
Balance charts show a current snapshot. Monetary output uses base source currency,
with balance unit_scale applied once, and ratios remain unscaled. Null values
and unavailable charts have explanations. Preserve reliability and warnings.

Missing and foreign workspaces both return 404 workspace_not_found. Unparsed
documents return 409 document_not_ready. Invalid UUIDs return 422. Missing or
rejected tokens return 401, and unavailable dependencies or invalid dashboard
results return safe 503 errors. Incomplete or unreliable parsed inputs return
200 with their warnings and unavailable sections.

## Sprint 2: analysis and summary

See the [Sprint 2 frontend handoff](../../docs/sprint-2-api-handoff.md) for request examples and local verification.

`GET /api/workspaces/{id}/analysis`: no body. 200 body matches
[bank analysis](../examples/financial-analysis.json) or
[balance-sheet analysis](../examples/balance-sheet-analysis.json).
The route reads the signed-in user's saved parsed document before computing KPIs.
Missing and foreign workspaces both return 404. The response contains source
references and exact numeric JSON values. No database access occurs inside
the deterministic analysis functions.
Unreliable parsed data produces explicit reliability/warnings and unavailable
metrics where necessary. Balance sheets with unknown currency or scale withhold
monetary values and ratios. Unresolved classifications or missing current amounts
withhold working capital and current ratio. Prior periods, reported subtotals,
nonfinancial notes, and repeated matching totals stay in the source record.
Unparsed or failed workspaces return 409 `document_not_ready`.

`POST /api/workspaces/{id}/summary`: JSON request `{}`. Returns a nonstreaming,
validated summary of the signed-in user's saved document. Only verified metrics
are sent to the summary provider. Missing and foreign workspaces return 404
`workspace_not_found`. If the document has not parsed, the route returns 409
`document_not_ready`. If required metrics are unavailable or results are
unreliable, it returns 409 `analysis_not_ready` before calling the provider.
Example 200:

```json
{
  "text": "Calculated net cash flow is INR 2500 for this statement period.",
  "calculation_ids": ["bank.net_cash_flow.v1"],
  "source_refs": [
    {
      "document_id": "10000000-0000-4000-8000-000000000001",
      "sheet_name": null,
      "source_rows": [6, 7, 8],
      "field_paths": ["transactions[0].credit", "transactions[1].debit", "transactions[2].debit"]
    }
  ],
  "disclaimer": "This is not financial advice."
}
```

Always display the disclaimer last. The numeric guard validates generated text
against calculation outputs. Persistent verification failure returns 502
`ai_validation_failed`.

## Sprint 2: upload attempt recovery

Upload errors retain `detail.code` and `detail.message` and may include
`detail.attempt_id` once the attempt was recorded or its recording became
uncertain. If the entire upload reply was lost, list recent attempts. Use the
current signed-in user's bearer token for all three routes.

| Request | Successful response |
| --- | --- |
| GET /api/upload-attempts?limit=50&offset=0 | 200 with `items`, `limit`, `offset`, `total`. Limit is 1 to 100. Offset is nonnegative. |
| GET /api/upload-attempts/{attempt_id} | 200 with the latest recorded status for the attempt. |
| POST /api/upload-attempts/{attempt_id}/recover | Send `{}`. 200 with `attempt_id`, `status` (`completed` or `cleaned`), and `receipt` (null if cleaned). |

List and detail include the attempt, workspace and document IDs, document type,
status, last error code, receipt and timestamps. Recent attempts are ordered
newest first by creation time and ID. Status can be `pending`, `completed`,
`cleaned` or `needs_review`. Only a completed attempt has a receipt. It contains
`workspace_id`, `document_id`, `status: "parsed"` and `transaction_count`.
Balance sheets have a transaction count of zero. Private recovery context
stays on the server.

Missing and foreign IDs both return 404 `upload_attempt_not_found`. Recovery may
return 401 if a fresh token is needed, 409 `state_conflict` if the attempt needs
review, or 503 `reconciliation_required` / `cleanup_required` if the result
remains uncertain. Recovery errors after an attempt is identified include its ID
where appropriate. Retry using the same attempt ID. Recovery checks or cleans up
the original attempt. A cleaned attempt means the original upload failed.

## Sprint 3: chat and projections

Both routes are implemented on the API branch. Use the signed-in user's bearer
access token and the workspace ID returned by upload/listing. The server reads
the owned saved document; callers cannot choose an owner or supply financial JSON.
Missing and foreign IDs return the same 404 `workspace_not_found`.

See the [Sprint 3 frontend handoff](../../docs/sprint-3-api-handoff.md) for complete
requests, fields, errors, source-row conventions and integration instructions.

### Chat

`POST /api/workspaces/{id}/chat`, with `Content-Type: application/json`:

```json
{"message":"What is my net cash flow?"}
```

Only `message` is accepted. It must be a nonblank string of at most 2,000 Python
Unicode characters. Extra fields, whitespace-only text and oversized/wrong-type
messages return normal FastAPI 422 validation arrays.

The response has `text`, `calculation_ids`, `source_refs` and `disclaimer`.
Show generated text as plain text and the disclaimer last. Unsupported questions
may return a refusal with empty calculation IDs/references. Do not parse prose
to calculate charts or claim every question has an available tool.

One explicit send produces one independent, nonstreaming response. There is no
stored chat history or conversation ID. Do not replay history, generate AI on
page load or automatically resend POSTs after a lost response. Ready bank and
business balance workspaces are supported; the same summary readiness gate runs
even for greetings. Incomplete or unreliable required values give 409
`analysis_not_ready` before provider execution. Unparsed documents give 409
`document_not_ready`.

Summary/chat share the configured verified-user AI allowance, default 10 attempts
per 60 seconds. Application limit errors include actual Retry-After seconds;
provider limits may omit it. Show a shared cooldown and explicit later retry.
Number Guard failure returns 502 `ai_validation_failed`, with no partial answer.
Provider failures return safe 429/502/503 errors. The existing unconfigured
provider path is a deterministic offline fallback, not live-model verification.

### Bank projections and cash runway

`GET /api/workspaces/{id}/projections?months=3`: no body. Months defaults to 3
and allows integer values 1 through 6. Invalid UUID/query values return 422.
This read-only route uses no AI/provider or AI allowance.

The complete [synthetic response](../examples/bank-projections.json) includes:

| Fields | Meaning |
| --- | --- |
| `workspace_id`, `document_id`, `currency` | Owned IDs and source currency |
| `method`, `calculation_id` | `monthly_average_net_flow`, `bank.balance_projection.v1` |
| `history_months`, `history_start`, `history_end` | Three months used and their ISO date boundaries |
| `baseline_month` | Statement ending month, YYYY-MM |
| `points` | Exactly `months` consecutive `{month, expected_balance}` objects |
| `runway` | Value/null, months unit, availability/reason, `bank.cash_runway.v1` and references |
| `assumptions`, `source_refs` | Model limitations and original document/sheet/rows/field paths |

Eligible bank statements need known currency/balances, reliable reconciliation
and running balances, and a declared period covering at least three consecutive
complete calendar months. The boundaries must be the first and last days of
calendar months. Use the last three months; covered inactive months contribute
zero. Partial/unknown/short history gives 409 `insufficient_history`; missing or
unreliable required values give 409 `projection_not_ready`. The existing one-month
fixture is intentionally ineligible. Balance sheets give 409
`unsupported_document_type`, and unparsed documents give 409 `document_not_ready`.

Let C/D be credits/debits over the selected history. Forecast k is
`(closing_balance*3 + k*(C-D))/3`, rounded only at output to 0.01 using ROUND_HALF_UP.
Keep negative forecasts. Months follow the statement ending month, not today's
date. Cash runway uses net burn: a nonpositive closing balance returns available
0; positive balance with nonnegative net flow returns unavailable null with
`not_depleting`; otherwise return balance divided by average monthly net burn,
rounded to two decimals. Null is not zero or infinity.

Return money as exact JSON numbers without a float round-trip. Units stay in the
source currency and are not converted by display preferences. Assumptions exclude
interest, inflation, seasonality, events and FX prediction; estimates are not
financial advice or guarantees. Browser number parsing has its own precision
limits, so clients should display server results rather than recompute them.

References preserve saved source semantics: bank CSV uses logical records
(quoted line breaks count once); XLSX uses physical worksheet rows. Do not invent
physical line offsets for CSV metadata. The calculator contract uses the same
stored-evidence convention; the API does not renumber source references.

Unexpected calculator/serialization failures return sanitized 503
`projections_unavailable`; dependency errors retain existing safe mappings.
Neither route changes ownership boundaries or accepts a second financial source
of truth.

## Error format

Use FastAPI's `detail` wrapper. Expected domain errors may have an object:

```json
{
  "detail": {
    "code": "insufficient_history",
    "message": "At least three complete calendar months of statement history are required."
  }
}
```

FastAPI's automatic 422 validation errors retain their normal array shape:

```json
{"detail":[{"loc":["body","message"],"msg":"Field required","type":"missing"}]}
```

Clients must handle domain objects, validation arrays and default string `detail`
responses. Do not log validation payloads containing private financial content.

| Status | Cases |
| --- | --- |
| 401 | Missing/invalid/expired Supabase token |
| 404 | Workspace absent or not owned by caller |
| 409 | Not parsed yet, unsupported analysis type, insufficient history |
| 413 | File exceeds the team-agreed size limit |
| 415 | Unsupported file type |
| 422 | Invalid fields/combination/document content or schema validation error |
| 429 | Configured per-user AI/upload allowances or provider rate limit |
| 502/503 | AI validation/provider failure or temporarily unavailable dependency |

Unexpected errors must not expose stack traces, tokens, account numbers or raw
rows to clients. Implemented routes sanitize expected Auth, upload/domain, rate-limit and provider
errors. See the Sprint 3 handoff and request-limit documentation for mappings.
