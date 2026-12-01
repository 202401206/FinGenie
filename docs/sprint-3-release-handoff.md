# Sprint 3 backend release and frontend handoff

## Current status

Prepared on 1 December 2026 from `feature/backend-sprint-3-release`, after
verification commit `63b17d6`. The release branch includes the reviewed Sprint 3
calculator/API work from integration `b3020c7`. This is the final planned backend
documentation milestone, not a declaration that the whole app is deployed.

Bank and business balance uploads, persistence, owned reads, analysis/dashboard,
summary/chat, bank projections, recovery and Settings are implemented. Local
verification passed 1,722 backend tests, six explicit acceptance tests, all
eight SQL suites/security checks, and 45 frontend tests plus lint/build. Two-user
checks against real Supabase Auth/database/Storage passed through a local API.
See [the exact verification scope](sprint-3-verification.md).

Live Groq, a publicly deployed API and browser acceptance remain unverified.
This checkout does not contain the latest frontend `main`; inspect the final
combined commit before declaring frontend tasks complete.

## Connect the frontend

Follow [local setup](setup.md). Frontend environment names are exactly:

```dotenv
VITE_API_BASE_URL=http://localhost:8000/api
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_PUBLIC_KEY
```

Use the same Supabase project's real URL/public key in both applications. Obtain
them from the backend lead or project dashboard. The values above are placeholders;
do not request passwords, service-role keys or Groq keys for the frontend.
Restart Vite after editing local values; rebuild for deployed values. Backend
CORS must contain the exact frontend origin. Deployment and Auth redirect setup
are in [the deployment runbook](backend-deployment.md).

`frontend/src/services/api.js` already adds the session's Bearer token. Its base
URL includes `/api`, so pass paths such as `/workspaces/${id}/dashboard`, without
another `/api`. Use the active Supabase access token, never a browser-supplied
owner ID. `/api/me` verifies identity; signup/login use Supabase Auth directly.

## Endpoint map

Paths below include `/api`. All except health require Bearer authentication.
Use workspace IDs from upload/listing; document IDs are for document evidence.
The running backend's `/docs` and `/openapi.json` describe the mounted contract.

| Method and path | Input | Result to use |
| --- | --- | --- |
| GET `/api/health` | None | Liveness only; does not verify dependencies |
| GET `/api/me` | None | Verified user `id` |
| POST `/api/upload` | Multipart `file`, `user_type`, `document_type` | 201: `workspace`, `document`; retain `workspace.id`, `document.id`, parsed status |
| GET `/api/workspaces` | `limit=50`, `offset=0` | Owned page: `items`, `limit`, `offset`, `total` |
| GET `/api/workspaces/{id}` | None | `workspace`, `documents` |
| GET `/api/workspaces/{id}/transactions` | Same pagination | Bank transaction page; balance sheets return 409 |
| GET `/api/workspaces/{id}/analysis` | None | Metrics, reliability, warnings and source evidence |
| GET `/api/workspaces/{id}/dashboard` | None | Metadata, analysis, charts, largest inflows/outflows |
| POST `/api/workspaces/{id}/summary` | JSON `{}` | `text`, `calculation_ids`, `source_refs`, `disclaimer` |
| POST `/api/workspaces/{id}/chat` | JSON containing only `message` | Same answer fields; one nonstreaming independent reply |
| GET `/api/workspaces/{id}/projections` | `months=3`, integer 1..6 | Bank projection points, runway, assumptions and evidence |
| GET `/api/upload-attempts` | Same pagination | Owned attempt page, including terminal states |
| GET `/api/upload-attempts/{attempt_id}` | None | Safe original IDs, status, error and optional receipt |
| POST `/api/upload-attempts/{attempt_id}/recover` | JSON `{}` | 200 `completed` plus original receipt, or `cleaned` plus null receipt |
| GET `/api/me/preferences` | None | `default_currency`, `theme` |
| PATCH `/api/me/preferences` | Partial JSON with supported preference values | Confirmed saved preferences |
| DELETE `/api/me/data` | After confirmation; retain a UUID `Idempotency-Key` | 200 `{"status":"deleted"}` only when removal is confirmed |

Pagination limits are 1..100 with nonnegative offsets. Workspace/attempt ordering
is newest first; transactions use original source-row order. No server-side
transaction search/category/channel/date filters or export endpoint are defined.
Client filters over one page must say they cover only that page.

## Frontend work, in priority order

These are gaps observed in this release checkout, not a claim about unmerged PRs
or other branches. Keep existing auth, ledger and Settings behavior while adding
the missing pieces. The API client has wrappers for identity, bank upload and
workspace/transaction reads; Settings already calls its real endpoints.

1. **Extend the shared API client.** Add wrappers for dashboard/analysis,
   summary/chat, projections and attempt listing/recovery; allow business balance
   uploads. Preserve structured `detail` and FastAPI validation-array errors.
   Expose `detail.attempt_id`, deletion `operation_id` and response `Retry-After`
   through the error object. The current client discards retry headers and its
   pending helper misses 409 `state_conflict`; that conflict needs review UI.
2. **Complete document selection and recovery.** Offer personal/business bank
   statements and business-only balance sheets. Send multipart without setting
   its Content-Type manually. Support CSV/XLSX up to 5 MiB; format support is
   defined by [the parser contracts](../contracts/balance-sheet-layouts.md),
   not by every bank's name in a selector. Do not route a balance upload into a
   bank ledger. Show recent attempts and explicit resume/review actions.
3. **Replace dashboard placeholders.** Fetch the selected workspace's dashboard;
   render server metrics/charts by their keys, status, unit and reason. Use
   [the dashboard guide](sprint-2-dashboard-api-handoff.md) and its full examples.
   Show `valid`, `unreliable` or `insufficient_data` plus warnings. A 200 does
   not imply every chart or metric is available.
4. **Add projections and runway.** Fetch the projections endpoint for eligible
   bank workspaces. Show source currency, statement-based month labels,
   assumptions, null/unavailable runway and negative balances. Three complete
   declared calendar months are required; one-month uploads remain valid but
   ineligible. Balance sheets are unsupported. The default fixture produces
   6,000/3,000/zero and three months of runway; do not recompute those in JS.
5. **Replace assistant placeholders and add summary.** Use explicit user actions,
   send only the allowed body, render plain text, evidence and the disclaimer.
   Chat messages are nonblank strings up to 2,000 Python Unicode characters.
   There is no streaming, server conversation history, multi-turn replay or
   future-prediction chat tool. Hide or clearly label the history placeholder;
   do not present browser-only messages as saved backend history.
6. **Finish shared state and acceptance.** Reuse the existing request-generation
   approach: bind every result/error to the current user and workspace; discard
   late results on account/workspace switch, logout or financial-data deletion.
   Preserve same-user token refresh. Apply saved theme preferences and clear all
   new financial caches after confirmed deletion. Test the combined browser flow
   on the actual intended release commit, with mocks/demo data visibly separate.

## Rules that affect every screen

- Source money is returned as JSON numbers with exact backend Decimal handling.
  Browser `Number` can lose large-value precision. Keep calculations on the
  backend; use decimal-aware JSON handling if every digit must be preserved.
  Balance-sheet derived money is already in base currency: never apply its
  `unit_scale` again. Display preferences do not perform FX conversion.
- `null` means unavailable, with its reason. It is different from zero. Preserve
  negative balances and date-only ISO values without timezone shifts.
- Source references identify original document IDs and original field indices.
  CSV rows count logical records including preamble/header; a quoted multiline
  record counts once. XLSX rows are physical worksheet rows with a sheet name.
  References are not download URLs. There is no public source-download route.
- Summary/chat share ten authenticated attempts per 60-second window by default;
  uploads have a separate five-attempt allowance. Honor actual `Retry-After`
  when supplied. Do not automatically replay uploads or AI POSTs after timeouts.
  The limiter is one-process memory and resets on restart; it is not a global
  distributed quota. See [request limits](rate-limits.md).

| Response | UI action |
| --- | --- |
| 401 | Reauthenticate the same owner; clear stale identity-bound state |
| 404 workspace/attempt not found | Treat foreign/missing identically; stop using the ID |
| 409 `document_not_ready` | Keep pending state and offer the original attempt's recovery |
| 409 `analysis_not_ready` | Keep available dashboard data; explain why AI is blocked |
| 409 `insufficient_history`, `projection_not_ready`, `unsupported_document_type` | Explain eligibility/type; show no fabricated forecast |
| 409 `state_conflict` | Preserve original IDs/data and request review; never force-clean |
| 413/415/422 | Correct file/body/query; handle both object and array `detail` |
| 429 or 503 `rate_limit_unavailable` | Show shared AI cooldown if provided; retry explicitly |
| 503 `reconciliation_required` / `cleanup_required` | Preserve attempt ID; explicit recovery, no replacement upload |
| 502/503 provider or dependency failure | Show safe failure; keep independent successful sections usable |

For a wholly lost upload response, list owned attempts rather than assuming
failure. Recovery uses the original IDs and checks saved state before cleanup.
A completed balance receipt has `transaction_count=0`. A cleaned attempt is a
failed upload that has been removed, not successful parsing. Deletion has its own
pending/outdated-key rules; follow [Settings](settings-api-handoff.md) exactly.

## Contract reference

| Topic | Authoritative detail/examples |
| --- | --- |
| All endpoints and current request shapes | [API contract](../contracts/api/README.md) |
| Workspace/ledger and upload | [Sprint 1](sprint-1-api-handoff.md), [Sprint 2](sprint-2-api-handoff.md) |
| Metrics and charts | [Dashboard handoff](sprint-2-dashboard-api-handoff.md) |
| Chat, projections and errors | [Sprint 3 API handoff](sprint-3-api-handoff.md) |
| Preference/deletion behavior | [Settings handoff](settings-api-handoff.md) |
| Recovery implementation | [Attempt journal](sprint-2-upload-attempt-handoff.md), with current public routes in the API contract |
| Complete synthetic response JSON | [Contract index](../contracts/README.md) |

## Demo and release checklist

Use disposable users and synthetic fixtures only. From
`backend/tests/parsers/fixtures/`, upload `synthetic_bank_statement.csv` for the
basic ledger and `synthetic_bank_statement_projection_history.csv` for the
three-month forecast. February is explicitly covered and inactive in the latter.
For business balances, use `synthetic_balance_sheet_layout_a.csv` or
`synthetic_balance_sheet_layout_b.csv`. Existing automated tests generate real
XLSX variants; renaming a CSV to `.xlsx` does not create a workbook.

- Verify login, workspace selection, both upload types, dashboard and evidence.
  Bank ledger, summary/chat and eligible projection results must agree.
- Verify not-ready/unreliable/missing metadata and short-history UI. Verify
  foreign-user denial, switching accounts/workspaces mid-request, and explicit
  recovery of original IDs after restart. Test failure injection in an isolated
  harness, never by disrupting shared services.
- Confirm financial deletion, pending retry and old-ID invalidation. Preserve
  the other user's data, Auth account and preferences. Clear client caches.
- Run `python scripts/verify_sprint3.py` from backend after installing SQL test
  dependencies. Run frontend tests/lint/build. Require the final PR's own CI
  and affected-team review; earlier green checks do not cover later merges.
- Deploy using [the runbook](backend-deployment.md), record the actual SHA, and
  repeat health/CORS/authenticated browser checks against that host. Separately
  verify an authorized live Groq configuration and safe provider failures.
- Resolve or explicitly record the known frontend critical cross-spawn audit
  finding and Supabase leaked-password warning from the verification guide.
  They are not cleared by passing build/tests. Public deployment/live-provider
  verification and full browser acceptance are still pending.

On GitHub, first open a PR with base `feature/backend-sprint-3` and compare
`feature/backend-sprint-3-release`. After review and green checks, merge it there.
Then prepare the final PR with base `main` and compare `feature/backend-sprint-3`.
Review the combined backend/frontend diff and any conflicts with newer `main`;
rerun checks and complete the outstanding release items before that merge.
The project owner opens/merges PRs; this documentation does not publish anything.

Current scope excludes PDF/scanned input, arbitrary unsupported layouts,
multi-file workspaces, balance-sheet forecasts, stored chat history and PDF
report export. Do not build a frontend flow that promises those APIs exist.
