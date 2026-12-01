# Sprint 3 API handoff

## Requests and ownership

Use the workspace ID returned by upload or workspace listing. Every request below
needs `Authorization: Bearer <Supabase access token>`. IDs in source references
identify the saved document, not the workspace. The server verifies identity with
Supabase Auth and reads the owned saved document. Do not send owner IDs or parsed
financial JSON.

| Method and path | Body or query | Successful response |
| --- | --- | --- |
| POST /api/workspaces/{workspace_id}/chat | JSON object containing only `message` | One nonstreaming answer with calculation IDs, source references and disclaimer |
| GET /api/workspaces/{workspace_id}/projections | No body; optional `months`, default 3, range 1 to 6 | Deterministic bank forecasts and cash runway |

See [the API contract](../contracts/api/README.md) and the running
`/openapi.json`. Existing upload, analysis, dashboard, summary, settings and
recovery routes continue to use their established contracts.

## Chat

Send `Content-Type: application/json` and this body:

```json
{"message":"What is my net cash flow?"}
```

The message must be a nonblank string of at most 2,000 Python Unicode characters,
including submitted whitespace. The JavaScript string length counts UTF-16 code
units, so it can differ for emoji; the server's validation is authoritative.
Unsupported fields such as history, owner ID, system prompts, tool definitions
or financial data produce the normal FastAPI 422 validation response.

Each request is independent. There is no conversation ID, stored conversation
history, history replay or streaming. Send only after the user explicitly submits
a question. Do not call chat/summary on page load or automatically replay a POST
after a lost response. A retry is a new explicit attempt and may call the provider
again. Keep summary and chat buttons disabled during a shared cooldown.

A complete synthetic response from the three-month bank fixture is:

```json
{
  "text": "Your calculated net cash flow for this period is INR -9000.",
  "calculation_ids": ["bank.net_cash_flow.v1"],
  "source_refs": [{
    "document_id": "30000000-0000-4000-8000-000000000001",
    "sheet_name": null,
    "source_rows": [6, 7, 8, 9],
    "field_paths": [
      "transactions[0].credit", "transactions[2].credit",
      "transactions[1].debit", "transactions[3].debit"
    ]
  }],
  "disclaimer": "This is not financial advice."
}
```

Text can vary with the provider; clients must use the response fields rather
than parsing prose for financial chart values. Render the disclaimer last and
treat generated text as plain text. Tools use the saved document and Number Guard
checks generated numbers. Unsupported questions can return a refusal with empty
calculation IDs/source references. They are not permission to invent a value.

Chat supports ready personal/business bank workspaces and business balance
sheets. The same readiness gate as summary runs even for greetings: currency,
reliability and required bank or balance metrics must be usable. Chat tool
results omit raw account-holder details and transaction descriptions from
provider context. The user's own typed message is sent to the provider, so this
is not a promise to anonymize text the user enters.

The existing engine has a deterministic offline fallback when no provider key
is configured. A successful offline response does not verify live LLM behavior.
Future-balance predictions are not a chat tool; use the projections GET below.

## Projections and cash runway

Example request, with no body:

```http
GET /api/workspaces/20000000-0000-4000-8000-000000000001/projections?months=3
Authorization: Bearer <Supabase access token>
```

The complete, validated [bank projection example](../contracts/examples/bank-projections.json)
comes from the real
[three-month CSV fixture](../backend/tests/parsers/fixtures/synthetic_bank_statement_projection_history.csv).
The integration test compares an uploaded response with that file, normalizing
only generated workspace/document UUIDs. Both CSV and XLSX are covered.

| Response field | Meaning |
| --- | --- |
| `workspace_id`, `document_id` | Owned workspace and saved document UUIDs |
| `currency` | Source currency, without display-preference conversion |
| `method` | `monthly_average_net_flow` |
| `calculation_id` | `bank.balance_projection.v1` |
| `history_months` | Always 3, the historical months used |
| `history_start`, `history_end` | ISO dates of that three-month window |
| `baseline_month` | Statement ending month, formatted YYYY-MM |
| `points` | One `{month, expected_balance}` object per requested month |
| `runway` | `value`, `unit`, `status`, `reason`, `calculation_id`, `source_refs` |
| `assumptions` | Limitations to show alongside estimates |
| `source_refs` | Document, optional sheet, source rows and original field paths |

Eligibility requires one parsed bank statement with known source currency,
opening/closing balances and valid reconciliation/running balances. The declared
period must start on a month's first day and end on a month's last day, covering
at least three consecutive complete months. Use the last three complete months.
An explicitly covered inactive month contributes zero flow; absent or partial
coverage is missing history. Transaction dates alone do not establish coverage.
The existing one-month fixture remains a valid upload but is ineligible here.
Balance sheets cannot produce projections.

For total credits C and total debits D in the selected window, average monthly
net flow is (C-D)/3. Forecast k is computed directly as
`(closing_balance*3 + k*(C-D))/3`, then rounded to 0.01 base-currency units using
ROUND_HALF_UP. Do not repeatedly add a rounded average. Negative results remain
negative. Points follow the statement ending month, including year rollover;
they are not necessarily future months relative to today's date.

Runway measures net burn rather than gross spending. Positive balance with
negative net flow gives balance/average_monthly_burn, rounded to two decimals.
A nonpositive closing balance gives available value 0. Positive balance with
nonnegative flow gives unavailable value null and reason `not_depleting`.
Null is not zero, infinity or a guarantee of safety. Runway uses
`bank.cash_runway.v1` and unit `months`.

Assumptions include unchanged historical net flow, only three complete months,
and no interest, inflation, seasonality, special-event or FX prediction.
These are mathematical estimates, not financial advice or guarantees. Keep
source currency and assumptions visible. Money is returned as JSON numbers using
exact Decimal serialization; browser number parsing can lose precision for very
large amounts, so avoid recalculating forecasts with binary floating point.

Projections make no AI/provider call, consume no summary/chat allowance, and
write no financial data, sources or persisted cache.

## Source evidence

References preserve the saved document's original indices and row metadata.
Bank CSV rows are one-based logical CSV records, including preamble and header.
A quoted description containing a line break still occupies one logical record.
XLSX rows are physical worksheet row numbers, with the worksheet name included.
Do not reinterpret CSV references as physical text-line offsets.

Projection references include contributing credits/debits, closing balance and
period evidence. A metadata field can be cited by field path when no physical
row was recorded. Chat references depend on the selected calculation.

The [calculator contract](../contracts/bank-projections.md) and
[parser convention](../backend/app/parsers/README.md) use the same logical CSV
record/physical XLSX row definition. The API preserves stored evidence without
renumbering. The final release handoff corrects earlier physical-CSV-line wording;
the calculation and public evidence values are unchanged.

## Errors and frontend behavior

Expected domain errors use `{"detail":{"code":"...","message":"..."}}`.
Automatic 422 validation uses a `detail` array. Handle both shapes without
logging private input or rendering raw upstream/provider diagnostics.

| HTTP | Code or shape | Handling |
| --- | --- | --- |
| 401 | `unauthorized`, with WWW-Authenticate: Bearer | Refresh identity or sign in again |
| 404 | `workspace_not_found` | Missing and foreign IDs look identical; stop using that workspace |
| 409 | `document_not_ready` | Saved document is not parsed; do not request AI/projections repeatedly |
| 409 | `analysis_not_ready` (chat) | Required saved metrics are incomplete or unreliable, even for greetings |
| 409 | `unsupported_document_type` (projections) | Explain that balance sheets are unsupported |
| 409 | `insufficient_history` (projections) | Request a statement covering three complete calendar months |
| 409 | `projection_not_ready` (projections) | Required values, running balances or reconciliation are unusable |
| 422 | Normal validation array | Correct UUID, query or chat body; do not retry unchanged |
| 429 | `rate_limit_exceeded` (chat/summary) | Honor Retry-After if present; offer an explicit later retry |
| 502 | `ai_validation_failed` or `ai_provider_error` (chat) | Show failure without any partial/unverified answer |
| 503 | `auth_unavailable` or `database_unavailable` | Keep the dependency error distinct from missing data |
| 503 | `provider_unavailable` or `chat_unavailable` (chat) | Keep deterministic analysis/dashboard/projections usable |
| 503 | `rate_limit_unavailable` (chat/summary) | Honor Retry-After and retry only after an explicit action |
| 503 | `projections_unavailable` | No confirmed projection response; do not display guessed points |

Summary and chat share a verified-user allowance across workspaces and tokens.
The default is 10 attempts per 60-second fixed window. Rejected downstream
validation/ownership/provider attempts can still consume it. The application
limiter sends actual Retry-After seconds; a provider 429 may omit that header.
Do not fabricate a countdown when no retry time is known. The limiter is local
to one process and resets on restart. See [request limits](rate-limits.md).

## Python integration and verification

The calculator owns arithmetic; the API service owns the validated public result:

```python
from app.analysis.projections import ProjectionUnavailable, build_bank_projections
from app.services.workspace_projections import build_workspace_projections
from app.schemas.projection_responses import WorkspaceProjectionsResponse

# Calculator input is the owned bank model's model_dump(mode="python") dictionary.
result = build_bank_projections(statement_data, months=3)
# Service input is ParsedDocumentContext from read_owned_document(...).
payload: WorkspaceProjectionsResponse = build_workspace_projections(context, months=3)
```

Known ProjectionUnavailable codes become 409; unsupported balance documents
become projection-specific 409; invalid calculation/serialization results become
safe 503. Owned-reader errors keep their existing mappings. No table, migration,
new parser or alternative AI/number guard is introduced.

Run from `backend`, with the existing SQL dependencies installed:

```powershell
.\.venv\Scripts\python.exe -m pytest tests/api/test_chat_contract.py tests/api/test_workspace_projections.py tests/integration/test_workspace_chat_integration.py tests/integration/test_workspace_projections_integration.py -q
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m ruff format --check .
.\.venv\Scripts\python.exe scripts/verify_sprint3.py
```

The strict verification runs backend tests, eight SQL suites, catalog security
audit, dependencies and six explicit parser/owned-analysis acceptance cases,
and rejects skipped test reports. Automated providers are mocked or offline.

Before merge, request Frontend review of response usability, units and retry
behavior, and AI + Analysis review of numeric/AI contracts and source semantics.
Shreyav owns combined release checks. The
[Sprint 3 verification guide](sprint-3-verification.md) records completed local
and hosted two-user checks through a local API. Browser flows, independent-session
contention, deployed-host and explicitly authorized live-provider verification
remain separate checks. Passing tests do not mark team review or release approval
completed. See the [final handoff](sprint-3-release-handoff.md) for frontend tasks
and the release checklist.
