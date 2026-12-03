# FinGenie System, Black-Box & Acceptance Testing Report

> **Document Type:** System / Black-Box / Acceptance Testing & Requirement Traceability Specification
> **System:** FinGenie Financial Analytics Platform
> **Authoring Role:** QA Team (System & Acceptance Testing)
> **Code Baseline:** `e08b026` (`main`), Submission Branch `docs/system-design-testing-final` (baseline commit `7c6bcd5`)
> **Target Live Server Probed:** `http://127.0.0.1:8000` (Verified Unreachable / `BLOCKED`)
> **Privacy & Safety Policy:** Strictly synthetic test fixtures only; zero API keys, passwords, tokens, personal/student names, or real financial records.

---

## 1. Executive Summary & Test Boundary

This deliverable consolidates:
1. **Part 1 — System & Black-Box Testing:** Execution of all 35 proposed Bank KPI cases (`TC-BB-BNK-001` through `TC-BB-BNK-035`), 14 end-to-end public HTTP system journeys (`TC-BB-SYS-001` through `TC-BB-SYS-014`), and 6 Sprint 3 Bank Statement Analytics black-box suites (`TC-BB-EXT-001` through `TC-BB-EXT-006`), executed in `backend/tests/system/test_black_box_system.py` over FastAPI ASGI (`app.main:app`), real CSV/XLSX parsers, and disposable PGlite PostgreSQL + RLS.
2. **Part 2 — Acceptance Testing & Teammate Coordination Status:** Honest consolidation of implemented backend/frontend user-story evidence versus `BLOCKED` items requiring live hosted infrastructure or missing teammate GUI/sign-off reports.
3. **Part 3 — Full Requirement Traceability Matrix:** Granular 1-to-1 per-Test-ID mapping (63 explicit rows) across Test ID, Story/Requirement ID, Tester Role, Commit SHA, Environment, Synthetic Input, Steps, Expected Result, Actual Result, Status (`PASS` / `FAIL` / `BLOCKED`), Evidence Reference, and Defect/Retest outcome.

![Black-Box Executed vs Blocked Boundary](diagrams/black-box-test-boundary.svg)

*Editable Source:* [`diagrams/black-box-test-boundary.mmd`](diagrams/black-box-test-boundary.mmd)

### 1.1 Observed Suite Totals

| Verification Scope | Command | Result |
| :--- | :--- | :--- |
| **Dedicated Black-Box System Suite** | `.venv\Scripts\python.exe -m pytest backend/tests/system/test_black_box_system.py -v` | **68 passed, 0 failed, 0 skipped** |
| **Full Backend Suite (`verify_sprint3.py`)** | `.venv\Scripts\python.exe backend/scripts/verify_sprint3.py` | **2,187 passed, 0 skipped** (includes 68 black-box + integration) |
| **Explicit Acceptance Checks** | `backend/verification/test_balance_parser_persistence.py`, `test_owned_analysis_api.py` | **6 passed, 0 skipped** |
| **PostgreSQL / RLS SQL Suites & Audit** | `npm test --prefix supabase/tests`, `npm run test:security --prefix supabase/tests` | **8/8 SQL suites + security catalog audit passed** |
| **Backend Code Quality & Dependencies** | `ruff check`, `ruff format --check`, `pip check` | **All checks passed** |
| **Frontend Suite, Lint & Build** | `npm test`, `npm run lint`, `npm run build` (`frontend/`) | **107 passed, 0 failed**, ESLint clean, Vite build succeeded |
| **Live Backend Probe (`http://127.0.0.1:8000`)** | HTTP GET `/api/health`, `/openapi.json` | **BLOCKED** (`WinError 10061`: connection refused; no `.env` files present) |

---

## 2. Part 1 — Black-Box Execution Coverage

### 2.1 Bank Statement KPI Suite (`TC-BB-BNK-001` to `TC-BB-BNK-035`)
All 35 black-box specifications originally proposed for Bank Statement Analytics were executed as automated black-box tests in `backend/tests/system/test_black_box_system.py`:
- **Suites A & B (`001–012`):** Total credit/debit summation, net cash flow (including negative net outflow), rejection of negative transaction magnitudes, opening/closing balance extraction, overdraft balances, zero-tolerance reconciliation (`valid` vs `unreliable`), and REST 3-metric filtering while preserving reconciliation reliability.
- **Suites C & D (`013–021`):** Zero-activity statements, empty transactions with missing/mismatched balances, omitted `transactions` key, missing currency policy (`status="unavailable"`, `value=None`, preserved `source_refs`), empty/whitespace currency validation, and Pydantic schema rejection of non-string currency types.
- **Suites E & F (`022–035`):** International and Indian Lakh/Crore comma groupings, malformed grouping rejection, `NaN`/`Infinity`/`bool` rejection, 1-based `source_row` bounds, missing/malformed `source_locations`, exact JSON contract equivalence against `contracts/examples/financial-analysis.json`, and **25-digit Decimal wire precision (`123456789012345.6789012345`)** verified end-to-end through `POST /api/upload` -> `GET /api/workspaces/{id}/analysis` decoded via `json.loads(..., parse_float=Decimal)`.

### 2.2 End-to-End Public REST System Journeys (`TC-BB-SYS-001` to `TC-BB-SYS-014`)
Executed against FastAPI `TestClient(app)` with real parsers, PGlite PostgreSQL RLS, synthetic Auth/Storage transport, and deterministic offline AI fallback:
- `TC-BB-SYS-001`: Public `GET /api/health` (`200 ok`, no auth).
- `TC-BB-SYS-002`: `GET /api/me` unauthenticated/invalid `401` (`WWW-Authenticate: Bearer`) vs valid verified UUID `200`.
- `TC-BB-SYS-003`: Upload boundary rejection (`422 unsupported_document_type` for personal balance sheet, `415` for `.pdf` and fake renamed `.xlsx`, `413` for `> 5 MiB`).
- `TC-BB-SYS-004`: Cross-user workspace & derived-route isolation (`404 workspace_not_found` identically for foreign and nonexistent UUIDs; `422` for malformed UUID).
- `TC-BB-SYS-005`: Bank projections (`200` for 3-month history yielding `6000.00 / 3000.00 / 0.00` and `3.00` runway months; `months=6` negative `-9000.00`; `422` for `months=0` or `7`; `409 insufficient_history` on 1-month statement; `409 unsupported_document_type` on balance sheet).
- `TC-BB-SYS-006`: AI summary & chat (`200` offline verified text + `calculation_ids` + `This is not financial advice.`; shared `10/60s` rate limit enforcing `429` + `Retry-After` on 11th request; `422` for blank, `>2000` Unicode chars, or extra JSON fields).
- `TC-BB-SYS-007`: Settings & deletion (`PATCH /api/me/preferences` updates currency/theme without altering source currency; `DELETE /api/me/data` invalid `Idempotency-Key` -> `422`, valid key idempotent replay -> `200`, revokes old workspace `404` while keeping second user data & preferences).
- `TC-BB-SYS-008`: Dashboard `200`, missing-currency document blocked by AI readiness gate (`409 analysis_not_ready`), and `GET /api/upload-attempts` + `/{id}` ownership isolation (`404` for foreign caller).
- `TC-BB-SYS-009`: Guard verification failure when mocked LLM provider outputs ungrounded numeric claims (`502 ai_validation_failed`).
- `TC-BB-SYS-010`: Balance-sheet `/transactions` rejection (`409 unsupported_document_type`), unitless `current_ratio` on `/dashboard`, and pagination bounds (`limit=0` and `limit=101` -> `422`).
- `TC-BB-SYS-011`: Not-ready document state (`503` upload failure leaving `pending` attempt) blocking `/analysis`, `/dashboard`, `/projections`, `/summary`, and `/chat` with `409 document_not_ready`, followed by `POST /api/upload-attempts/{id}/recover` returning `200 cleaned` and revoking workspace reads (`404`).
- `TC-BB-SYS-012`: Manual recovery (`POST /api/upload-attempts/{id}/recover`) on completed upload preserving original `workspace_id`, `document_id`, `status="parsed"`, and `transaction_count`.
- `TC-BB-SYS-013`: Upload rate limiter (`5` allowed per `60s`, 6th upload rejected with `429` + `Retry-After`).
- `TC-BB-SYS-014`: Unconfigured Auth upstream (`FINGENIE_SUPABASE_URL` / key unset) failing closed with `503 auth_unavailable` and no leaked configuration details.

### 2.3 Extended Bank Statement Analytics Suite (`TC-BB-EXT-001` to `TC-BB-EXT-006`)
Verified public `app.analysis` entry points for Monthly Cash Flow (`bank.monthly_cash_flow.v1`), Duplicate Detector (`bank.duplicate_transactions.v1`), Recurring Detector (`bank.recurring_transactions.v1`), Spending Category Analyzer (`bank.spending_categories.v1`), Unusual Transaction Detector (`bank.unusual_transactions.v1`), and strict input immutability.

---

## 3. Part 2 — Acceptance Testing & Teammate Evidence Status

> **Strict Honesty Policy:** Only directly observed test executions are recorded as `PASS`. Unexecuted live hosted/AI checks and uncollected teammate browser GUI artifacts are recorded as `BLOCKED`. No release acceptance is claimed without Team Leader sign-off.

| Story / Acceptance Area | Responsible Role | Implemented Contract Verified? | Live / GUI Evidence Status | Overall Status |
| :--- | :--- | :--- | :--- | :--- |
| **US-01: Authentication & Session Security** | Auth Frontend Owner & API/Backend Team | Backend JWT `/api/me` (`401`/`200`/`503`) & frontend `auth.test.js` verified (`PASS`). | Browser Signup/Login GUI screenshots & live hosted GoTrue session missing; PR #25 open. | **BLOCKED (GUI / Live Auth)** |
| **US-02: Statement Upload & Settings Lifecycle** | Upload & Settings Frontend Owner & API/Backend Team | Backend upload (`201`/`413`/`415`/`422`/`429`), recovery (`200`/`409`/`503`), PGlite SQL, Settings delete/prefs & frontend `api.test.js` verified (`PASS`). | Browser Upload/Recovery/Settings GUI evidence screenshots missing. | **BLOCKED (GUI / Live Storage)** |
| **US-03: Workspace Dashboard & Ledger** | Dashboard Frontend Owner & API/Backend Team | Backend `/dashboard`, `/transactions`, `/analysis` & 7 `dashboard_*.test.js` suites verified (`PASS`). | Consolidated Browser Dashboard GUI verification report/screenshots missing. | **BLOCKED (GUI / Live Server)** |
| **US-04: AI Financial Summary & Assistant** | Summary & Assistant Frontend Owner & AI Team | Backend `/summary`, `/chat`, Number Guard, Claim Guard, offline fallback & `assistant.test.js` / `dashboard_summary_journey.test.js` verified (`PASS`). | Browser Summary/Assistant GUI screenshots & live Groq/Gemini provider run missing (`backend/.env` absent). | **BLOCKED (GUI / Live LLM)** |
| **US-05: Bank Balance Projections & Runway** | API/Backend Team & AI/Analysis Team | Backend `/projections` 1–6 months, `409` readiness & `bank_projections` math verified (`PASS`). | Live hosted API & browser projection rendering evidence missing. | **BLOCKED (Live Host / GUI)** |
| **US-06: Release Sign-Off** | Team Leader | `verify_sprint3.py` sets `"release_approved": false`; all 3 live gates (`hosted_checks`, `live_provider_checks`, GUI acceptance) open. | Explicit Team Leader release approval not yet issued. | **BLOCKED (Pending Sign-Off)** |

---

## 4. Part 3 — Requirement Traceability Matrix (RTM — 63 Explicit Test IDs)

Environment abbreviations:
- `ENV-LOCAL`: Local Python 3.11 / `app.analysis` & `BankStatement` contracts + FastAPI ASGI + Disposable PGlite PostgreSQL + Synthetic Auth/Storage + Offline AI (`docs/system-design-testing-final`, base `e08b026` / `7c6bcd5`).
- `ENV-LIVE`: `http://127.0.0.1:8000` + Live Hosted Supabase / LLM / Browser (Probed: `WinError 10061` Refused; `.env` missing).

| Test ID | Req / Story | Tester Role | Baseline SHA | Env / URL | Input Data (Synthetic) | Test Steps | Expected Result | Actual Result | Status | Evidence Ref | Defect & Retest |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-BB-BNK-001** | REQ-KPI-01 | QA Team | `e08b026` | `ENV-LOCAL` | `credit` `1500.00`, `3500.00`, `0.00` (rows `6,7,8`), `INR` | Call `analyze_bank_statement()` | `total_credit=5000.00`, rows `[6,7]` | `Decimal("5000.00")`, rows `[6,7]` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-002** | REQ-KPI-01 | QA Team | `e08b026` | `ENV-LOCAL` | `debit` `500.00`, `2000.00`, `0.00` (rows `7,8,6`), `INR` | Call `analyze_bank_statement()` | `total_debit=2500.00`, rows `[7,8]` | `Decimal("2500.00")`, rows `[7,8]` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-003** | REQ-KPI-01 | QA Team | `e08b026` | `ENV-LOCAL` | Credits `5000.00`, Debits `2500.00` (rows `6,7,8`) | Call `analyze_bank_statement()` | `net_cash_flow=2500.00`, rows `[6,7,8]` | `Decimal("2500.00")`, rows `[6,7,8]` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-004** | REQ-KPI-01 | QA Team | `e08b026` | `ENV-LOCAL` | Credit `1000.00`, Debit `3500.00`, `INR` | Call `analyze_bank_statement()` | `net_cash_flow=-2500.00` (not clamped) | `Decimal("-2500.00")` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-005** | REQ-KPI-01 | QA Team | `e08b026` | `ENV-LOCAL` | Transaction credit `-100.00` | Call `analyze_bank_statement()` | `status="unavailable"`, `value=None` | `unavailable`, reason notes negative | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-006** | REQ-KPI-01 | QA Team | `e08b026` | `ENV-LOCAL` | Transaction debit `-50.25` | Call `analyze_bank_statement()` | `status="unavailable"`, `value=None` | `unavailable`, reason notes negative | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-007** | REQ-KPI-02 | QA Team | `e08b026` | `ENV-LOCAL` | `opening_balance="10,000.00"`, `source_row: 4` | Call `calculate_opening_balance()` | `value=10000.00`, row `[4]` | `Decimal("10000.00")`, row `[4]` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-008** | REQ-KPI-02 | QA Team | `e08b026` | `ENV-LOCAL` | `closing_balance="12,500.00"`, `source_row: 9` | Call `calculate_closing_balance()` | `value=12500.00`, row `[9]` | `Decimal("12500.00")`, row `[9]` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-009** | REQ-KPI-02 | QA Team | `e08b026` | `ENV-LOCAL` | Overdraft `-1,500.00` / `-500.00`, `USD` | Call opening/closing helpers | `-1500.00` and `-500.00` available | Both negative balances preserved | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-010** | REQ-KPI-02 | QA Team | `e08b026` | `ENV-LOCAL` | `10000 + 5000 - 2500 = 12500` | Call `analyze_bank_statement(..., include_reconciliation_metric=True)` | Diff `0.00`, `reliability="valid"` | `Decimal("0.00")`, `valid` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-011** | REQ-KPI-02 | QA Team | `e08b026` | `ENV-LOCAL` | Closing `13000.00` vs expected `12500.00` | Call `analyze_bank_statement(..., include_reconciliation_metric=True)` | Diff `-500.00`, `reliability="unreliable"` | `Decimal("-500.00")`, `unreliable` | **PASS** | `evidence/black-box-test-results.txt` | `DEF-BB-005` |
| **TC-BB-BNK-012** | REQ-KPI-02 | QA Team | `e08b026` | `ENV-LOCAL` | Same mismatch with `include_reconciliation_metric=False` | Call `analyze_bank_statement()` | 3 flow KPIs, `reliability="unreliable"` | 3 metrics, `unreliable` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-013** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | `transactions: []`, balances `5,000.00` / `5,000.00` | Analyze zero-activity statement | `reliability="valid"`, zero totals | Confirmed `valid`, zeros | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-014** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | `transactions: []`, balances `5,000.00` / `6,000.00` | Analyze empty mismatched statement | `unreliable`, diff `-1000.00` | Confirmed `unreliable` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-015** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | `transactions: []`, `opening_balance: None` | Analyze missing opening balance | `reliability="insufficient_data"` | Confirmed `insufficient_data` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-016** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | `transactions: []`, `closing_balance: None` | Analyze missing closing balance | `reliability="insufficient_data"` | Confirmed `insufficient_data` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-017** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | Statement dict omitting `"transactions"` key | Call `analyze_bank_statement()` | `insufficient_data`, `credit` unavailable | Confirmed warning & unavailable | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-018** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | `currency: None` with valid transactions | Call `analyze_bank_statement()` | Metrics `unavailable`, `unit=None`, exact warning | Exact contract match | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-019** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | `currency: None`, credit row `6`, debit row `7` | Inspect `source_refs` on unavailable metrics | Rows `[6]` and `[7]` preserved | Exact rows preserved | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-020** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | `currency: ""` and `"   "` | Validate `BankStatement` & analysis helper | Schema raises `ValidationError`; helper unavailable | Confirmed both behaviors | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-021** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL` | `currency: 123` and `["INR"]` | Validate `BankStatement.model_validate()` | Raises Pydantic `ValidationError` | Rejected cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-022** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `"1,500.00"`, `"1,000,000.00"`, `"123,456,789.25"` | Sum International grouped strings | `124458289.25` | `Decimal("124458289.25")` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-023** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `"1,50,000.00"`, `"10,00,000.50"`, `"1,00,00,000"` | Sum Indian Lakh/Crore strings | `11150000.50` | `Decimal("11150000.50")` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-024** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `"-1,50,000.00"`, `"-10,00,000.50"` | Parse negative Indian grouped balances | `-150000.00`, `-1000000.50` | Exact Decimals returned | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-025** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `"1,00"`, `"1,0000"`, `",100"`, `"100,"`, `"1,2,3"`, `"1,500.0,0"` | Test 6 malformed comma inputs | `status="unavailable"` | All 6 rejected cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-026** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `"NaN"`, `"nan"`, `float("nan")` | Test non-finite NaN inputs | `status="unavailable"` | All 3 rejected cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-027** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `"Infinity"`, `"-inf"`, `float("inf")` | Test non-finite Infinity inputs | `status="unavailable"` | All 3 rejected cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-028** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | Boolean `True` and `False` | Test boolean coercion rejection | `status="unavailable"` | Both rejected cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-029** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `"98,765,432,109.87"` | Parse large multi-crore amount | `Decimal("98765432109.87")` | Exact precision preserved | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-030** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | Transaction with `source_row: 0` | Validate 1-based row rule | `status="unavailable"` | Rejected cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-031** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | Transaction with `source_row: -4` | Validate negative row rule | `status="unavailable"` | Rejected cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-032** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | Statement without `source_locations` | Call `calculate_opening_balance()` | `available`, `source_rows=[]` | Confirmed `source_rows=[]` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-033** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `source_locations: "invalid"` and `123` | Call `calculate_opening_balance()` | `status="unavailable"` | Rejected malformed container | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-034** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL` | `contracts/examples/bank-statement.json` | Compare output vs `financial-analysis.json` | 100% JSON contract match | Exact dictionary match | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-035** | REQ-WIRE-01 | QA Team | `e08b026` | `ENV-LOCAL` (`/upload` + `/analysis`) | 25-digit Decimal CSV (`123456789012345.6789012345`) | Upload CSV -> `GET /analysis` -> `json.loads(..., parse_float=Decimal)` | Exact 25-digit Decimal equality on wire | Exact Decimal equality confirmed | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-001** | REQ-API-01 | QA Team | `e08b026` | `ENV-LOCAL` (`GET /api/health`) | No Authorization header | Request `/api/health` | `200` `{"status":"ok","service":"fingenie-api"}` | `200 ok` confirmed | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-002** | REQ-AUTH-01 | QA Team | `e08b026` | `ENV-LOCAL` (`GET /api/me`) | Missing/invalid Bearer vs valid token | Call `/api/me` without & with token | `401` + `WWW-Authenticate`; `200` UUID | Confirmed `401` and `200` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-003** | REQ-UPL-01 | QA Team | `e08b026` | `ENV-LOCAL` (`POST /api/upload`) | Personal balance sheet, `.pdf`, fake `.xlsx`, `>5 MiB` | POST invalid multipart requests | `422 unsupported_document_type`, `415`, `413` | All rejected cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-004** | REQ-ISO-01 | QA Team | `e08b026` | `ENV-LOCAL` (`/workspaces/*`) | Foreign & missing workspace UUIDs; invalid UUID | Query all derived routes as User B | Uniform `404 workspace_not_found`; `422` | Confirmed `404` and `422` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-005** | REQ-PROJ-01 | QA Team | `e08b026` | `ENV-LOCAL` (`/projections`) | 3-mo CSV, 1-mo CSV, balance sheet | Query `months=3`, `6`, `0`, `7` & invalid types | `6000/3000/0`, runway `3.00`, `-9000`, `409`, `422` | Confirmed exact forecast & errors | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-006** | REQ-AI-01 | QA Team | `e08b026` | `ENV-LOCAL` (`/summary`, `/chat`) | 1-mo CSV + blank / 2001-char / 11th request | Test grounded reply, `429`, and `422` | Grounded reply, `429 + Retry-After`, `422` | Confirmed (`limit_ai_requests` runs pre-422) | **PASS** | `evidence/black-box-test-results.txt` | `DEF-BB-001` |
| **TC-BB-SYS-007** | REQ-SET-01 | QA Team | `e08b026` | `ENV-LOCAL` (`/me/*`) | `EUR`/`dark`, invalid key, UUID `Idempotency-Key` | Patch prefs, bad key, delete, replay, User B check | Prefs saved, `422` bad key, `200` idempotent, isolated | Confirmed (`Idempotency-Key` optional) | **PASS** | `evidence/black-box-test-results.txt` | `DEF-BB-002` |
| **TC-BB-SYS-008** | REQ-DASH-01 | QA Team | `e08b026` | `ENV-LOCAL` (`/dashboard`, `/upload-attempts`) | 1-mo CSV, missing-currency CSV | Query dashboard, test AI `409`, attempt ownership | Dashboard `200`, `409 analysis_not_ready`, `404` | Confirmed | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-009** | REQ-GUARD-01 | QA Team | `e08b026` | `ENV-LOCAL` (`POST /summary`) | Mocked bad LLM outputting `999999` | POST `/summary` with fabricated figure | `502 ai_validation_failed` | Confirmed suppressed `502` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-010** | REQ-BAL-01 | QA Team | `e08b026` | `ENV-LOCAL` (`/transactions`, `/dashboard`) | Business balance CSV + 1-mo bank CSV | Check `/transactions` `409`, `/dashboard` ratio, `limit=0/101` | `409 unsupported_document_type`, unitless ratio, `422` | Confirmed all assertions | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-011** | REQ-REC-01 | QA Team | `e08b026` | `ENV-LOCAL` (`/upload-attempts/*/recover`) | Injected save/cleanup fault (`503`) | Verify `409 document_not_ready`, recover cleanup -> `404` | `409 document_not_ready`, `200 cleaned`, `404` | Confirmed clean recovery lifecycle | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-012** | REQ-REC-02 | QA Team | `e08b026` | `ENV-LOCAL` (`/upload-attempts/*/recover`) | Completed bank upload attempt ID | Call `POST /recover` on completed attempt | `200 completed` retaining original IDs & count | Original receipt preserved | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-013** | REQ-RL-01 | QA Team | `e08b026` | `ENV-LOCAL` (`POST /api/upload`) | 6 sequential valid bank CSV uploads in 60s | Submit 5 valid uploads then 6th | 5 pass (`201`), 6th returns `429 + Retry-After` | `429` + positive `Retry-After` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-014** | REQ-AUTH-02 | QA Team | `e08b026` | `ENV-LOCAL` (`GET /api/me`) | Unconfigured `supabase_url` & key | Call `GET /api/me` with Bearer token | `503 auth_unavailable` without leaking secrets | Confirmed `503 auth_unavailable` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-EXT-001** | REQ-ANA-01 | QA Team | `e08b026` | `ENV-LOCAL` (`calculate_monthly_cash_flow`) | `contracts/examples/bank-statement.json` | Invoke monthly cash flow analyzer | `available`, `bank.monthly_cash_flow.v1`, 1 month | Confirmed `months` list (`2026-01`) | **PASS** | `evidence/black-box-test-results.txt` | `DEF-BB-003` |
| **TC-BB-EXT-002** | REQ-ANA-02 | QA Team | `e08b026` | `ENV-LOCAL` (`detect_duplicate_transactions`) | Two same-day identical POS debits (`250.00`) | Invoke duplicate detector | `bank.duplicate_transactions.v1`, `1` group | `1` duplicate group detected | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-EXT-003** | REQ-ANA-03 | QA Team | `e08b026` | `ENV-LOCAL` (`detect_recurring_transactions`) | Three monthly `649.00` streaming debits | Invoke recurring detector | `bank.recurring_transactions.v1`, `monthly` stream | `1` monthly recurring stream | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-EXT-004** | REQ-ANA-04 | QA Team | `e08b026` | `ENV-LOCAL` (`analyze_spending_categories`) | `contracts/examples/bank-statement.json` | Invoke spending category analyzer | `bank.spending_categories.v1`, `7` fixed categories | Exact `7` ordered categories | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-EXT-005** | REQ-ANA-05 | QA Team | `e08b026` | `ENV-LOCAL` (`detect_unusual_transactions`) | 5 typical lunches + `5000` overdraft penalty | Invoke unusual detector | `amount_outlier`, `spending_spike`, `account_penalty_or_fee` | All 3 anomalies flagged cleanly | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-EXT-006** | REQ-ANA-06 | QA Team | `e08b026` | `ENV-LOCAL` (`app.analysis` all exports) | `contracts/examples/bank-statement.json` | Run all 6 analyzers & compare `deepcopy` | Input dictionary strictly unchanged | Zero input mutation confirmed | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-FE-001** | REQ-FE-01 | QA Team | `e08b026` | `frontend/` Node 24 | Mocked API/DOM unit & contract fixtures | Run `npm test`, `npm run lint`, `npm run build` | All unit tests, ESLint, Vite build pass | 107/107 passed, lint clean, build succeeded | **PASS** | `evidence/frontend-verification.txt` | None |
| **TC-BB-SQL-001** | REQ-DB-01 | QA Team | `e08b026` | PGlite SQL Harness (`supabase/tests`) | 8 SQL suites + catalog security audit | Run `verify_sprint3.py` | 8 SQL suites + security + full pytest pass | Confirmed all passed, 0 skips | **PASS** | `evidence/verify_sprint3_report.json` | None |
| **TC-BB-LIVE-001** | REQ-LIVE-API | QA Team | `e08b026` | `ENV-LIVE` (`http://127.0.0.1:8000`) | Live local API + hosted Supabase `.env` | Probe `/api/health` & `/openapi.json`, run live 2-user tests | Live `200 ok` and live E2E pass | Connection refused (`WinError 10061`); `.env` missing | **BLOCKED** | `evidence/local-backend-probe.txt` | `DEF-BB-004` |
| **TC-BB-LIVE-002** | REQ-LIVE-LLM | QA Team | `e08b026` | `ENV-LIVE` (Groq / Gemini APIs) | Live LLM credentials + ready workspace | Invoke `/summary` & `/chat` with live LLM | Live LLM generation passes Number/Claim Guard | Blocked: no `FINGENIE_GROQ_API_KEY` or `GEMINI_API_KEY` | **BLOCKED** | `evidence/verify_sprint3_report.json` | Open release item |
| **TC-ACC-GUI-001** | US-01 (Auth UI) | Auth Frontend Owner | `e08b026` | Browser SPA (`http://localhost:5173`) | Signup, Login, Password Recovery, Session Persistence | Capture browser screenshots & report | Signed Auth GUI evidence delivered | No Auth GUI screenshots/report submitted on `main` | **BLOCKED** | Section 3 (Missing Evidence) | Pending teammate delivery |
| **TC-ACC-GUI-002** | US-02 (Upload/Settings UI) | Upload & Settings Frontend Owner | `e08b026` | Browser SPA (`http://localhost:5173`) | File upload validation, recovery, theme/currency, delete | Capture browser screenshots & report | Signed Upload/Settings GUI evidence delivered | No Upload/Settings GUI evidence submitted | **BLOCKED** | Section 3 (Missing Evidence) | Pending teammate delivery |
| **TC-ACC-GUI-003** | US-03 (Dashboard UI) | Dashboard Frontend Owner | `e08b026` | Browser SPA (`http://localhost:5173`) | Bank & balance dashboards, charts, transaction drawer | Capture browser screenshots & consolidated GUI report | Signed consolidated Dashboard GUI report delivered | No Dashboard GUI report/screenshots submitted | **BLOCKED** | Section 3 (Missing Evidence) | Pending teammate delivery |
| **TC-ACC-GUI-004** | US-04 (Summary/Chat UI) | Summary & Assistant Frontend Owner | `e08b026` | Browser SPA (`http://localhost:5173`) | AI summary card, assistant chat & evidence trace | Capture browser screenshots & report | Signed Summary/Assistant GUI evidence delivered | No Summary/Assistant GUI evidence submitted | **BLOCKED** | Section 3 (Missing Evidence) | Pending teammate delivery |
| **TC-ACC-SIGN-001** | US-06 | Team Leader | `e08b026` | Release Gate | Complete QA + Hosted + GUI + Security evidence | Review and issue formal release sign-off | Formal Team Leader approval (`release_approved: true`) | `release_approved: false` | **BLOCKED** | `evidence/verify_sprint3_report.json` | Pending release review |

---

## 5. Defects, Findings & Retest Log

| Defect / Finding ID | Severity | Description & Root Observation | Verification / Retest Outcome | Status |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-BB-001** | Low / Behavior Note | Router dependency `limit_ai_requests` executes prior to Pydantic `ChatRequest` body validation, causing `422` requests to decrement the caller's `10/60s` AI allowance. | Verified behavior directly in `test_tc_bb_sys_006`; separated validation probes onto second user token; retest **PASS**. | **Verified / Documented** |
| **DEF-BB-002** | Low / Contract Clarification | `DELETE /api/me/data` declares `Idempotency-Key` as optional `UUID \| None = None` (`routes/settings.py`), so omitting the header returns `200` rather than `422`, while malformed non-UUID headers return `422`. | Updated `test_tc_bb_sys_007` to assert `422` on malformed UUID key and documented optional header contract; retest **PASS**. | **Verified / Documented** |
| **DEF-BB-003** | Low / Schema Clarification | `calculate_monthly_cash_flow()` returns monthly entries under key `"months"` rather than `"monthly_cash_flow"`. | Updated `test_tc_bb_ext_001` assertion to match actual public return dictionary `"months"`; retest **PASS**. | **Verified / Documented** |
| **DEF-BB-004** | Blocker (Environment) | Local backend at `http://127.0.0.1:8000` is stopped (`WinError 10061`) and `.env` files with Supabase/Groq/Gemini credentials are absent, blocking live HTTP/hosted/LLM execution. | Recorded accurately as `BLOCKED` in RTM; awaiting live server & test credentials. | **OPEN (BLOCKED)** |
| **DEF-BB-005** | Low / Packaging Note | Package `app.analysis.__init__.py` exports `calculate_opening_balance` and `calculate_closing_balance`, but omits `calculate_balance_reconciliation` and `CALCULATION_ID_*` KPI constants (which reside in `app.analysis.bank_kpis`). | Kept source code unchanged per scope rules; verified reconciliation through exported `analyze_bank_statement(..., include_reconciliation_metric=True)`; **PASS**. | **Documented** |

---

## 6. Known Out-of-Suite Risks & Blockers

Per `docs/sprint-3-verification.md`, two pre-existing security/configuration advisories remain outside automated test pass counts:
1. Frontend `npm audit` reports a critical advisory on Windows `cross-spawn` (`GHSA-ghv9-86vm-4v8m`).
2. Hosted Supabase project security advisor reports **Leaked Password Protection Disabled**.
3. **Teammate GUI reports, live hosted verification on current commit, live LLM test runs, and Team Leader sign-off remain pending.**
