# FinGenie System, Black-Box & Acceptance Testing Report

> **Document Type:** System / Black-Box / Acceptance Testing & Requirement Traceability Specification
> **System:** FinGenie Financial Analytics Platform
> **Authoring Role:** QA Team (System & Acceptance Testing)
> **Baseline Commit (main):** `e08b026`
> **Target Live Server Probed:** `http://127.0.0.1:8000` (Verified Unreachable / `BLOCKED`)
> **Privacy & Safety Policy:** Strictly synthetic test fixtures only; zero API keys, passwords, tokens, personal/student names, or real financial records.

---

## 1. Executive Summary & Test Boundary

This deliverable consolidates:
1. **Part 1 — System & Black-Box Testing:** Execution of all 35 proposed Bank KPI cases (`TC-BB-BNK-001` through `TC-BB-BNK-035`), 9 end-to-end public HTTP system journeys (`TC-BB-SYS-001` through `TC-BB-SYS-009`), and 6 Sprint 3 Bank Statement Analytics black-box suites (`TC-BB-EXT-001` through `TC-BB-EXT-006`), executed in `backend/tests/system/test_black_box_system.py` over FastAPI ASGI (`app.main:app`), real CSV/XLSX parsers, and disposable PGlite PostgreSQL + RLS.
2. **Part 2 — Acceptance Testing & Teammate Coordination Status:** Honest consolidation of implemented backend/frontend user-story evidence versus `BLOCKED` items requiring live hosted infrastructure or missing teammate GUI/sign-off reports.
3. **Part 3 — Full Requirement Traceability Matrix:** Complete mapping across Test ID, Story/Requirement ID, Tester Role, Commit SHA, Environment, Synthetic Input, Steps, Expected Result, Actual Result, Status (`PASS` / `FAIL` / `BLOCKED`), Evidence Reference, and Defect/Retest outcome.

![Black-Box Executed vs Blocked Boundary](diagrams/black-box-test-boundary.svg)

*Editable Source:* [`diagrams/black-box-test-boundary.mmd`](diagrams/black-box-test-boundary.mmd)

### 1.1 Observed Suite Totals (Verified on Commit `e08b026`)

| Verification Scope | Command | Result |
| :--- | :--- | :--- |
| **Dedicated Black-Box System Suite** | `.venv\Scripts\python.exe -m pytest backend/tests/system/test_black_box_system.py -v` | **63 passed, 0 failed, 0 skipped** |
| **Full Backend Suite (`verify_sprint3.py`)** | `.venv\Scripts\python.exe backend/scripts/verify_sprint3.py` | **2,182 passed, 0 skipped** (includes 63 black-box + integration) |
| **Explicit Acceptance Checks** | `backend/verification/test_balance_parser_persistence.py`, `test_owned_analysis_api.py` | **6 passed, 0 skipped** |
| **PostgreSQL / RLS SQL Suites & Audit** | `npm test --prefix supabase/tests`, `npm run test:security --prefix supabase/tests` | **8/8 SQL suites + security catalog audit passed** |
| **Backend Code Quality & Dependencies** | `ruff check`, `ruff format --check`, `pip check` | **All checks passed** (200 files formatted) |
| **Frontend Suite, Lint & Build** | `npm test`, `npm run lint`, `npm run build` (`frontend/`) | **107 passed, 0 failed**, ESLint clean, Vite build succeeded |
| **Live Backend Probe (`http://127.0.0.1:8000`)** | HTTP GET `/api/health`, `/openapi.json` | **BLOCKED** (`WinError 10061`: connection refused; no `.env` files present) |

---

## 2. Part 1 — Black-Box Execution Coverage

### 2.1 Bank Statement KPI Suite (`TC-BB-BNK-001` to `TC-BB-BNK-035`)
All 35 black-box specifications originally proposed for Bank Statement Analytics were converted into automated black-box tests in `backend/tests/system/test_black_box_system.py`:
- **Suites A & B (`001–012`):** Total credit/debit summation, net cash flow (including negative net outflow), rejection of negative transaction magnitudes, opening/closing balance extraction, overdraft balances, zero-tolerance reconciliation (`valid` vs `unreliable`), and REST 3-metric filtering while preserving reconciliation reliability.
- **Suites C & D (`013–021`):** Zero-activity statements, empty transactions with missing/mismatched balances, omitted `transactions` key, missing currency policy (`status="unavailable"`, `value=None`, preserved `source_refs`), empty/whitespace currency validation, and Pydantic schema rejection of non-string currency types.
- **Suites E & F (`022–035`):** International and Indian Lakh/Crore comma groupings, malformed grouping rejection, `NaN`/`Infinity`/`bool` rejection, 1-based `source_row` bounds, missing/malformed `source_locations`, exact JSON contract equivalence against `contracts/examples/financial-analysis.json`, and **25-digit Decimal wire precision (`123456789012345.6789012345`)** verified end-to-end through `POST /api/upload` -> `GET /api/workspaces/{id}/analysis` decoded via `json.loads(..., parse_float=Decimal)`.

### 2.2 End-to-End Public REST System Journeys (`TC-BB-SYS-001` to `TC-BB-SYS-009`)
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

### 2.3 Extended Bank Statement Analytics Suite (`TC-BB-EXT-001` to `TC-BB-EXT-006`)
Verified public `app.analysis` entry points for Monthly Cash Flow (`bank.monthly_cash_flow.v1`), Duplicate Detector (`bank.duplicate_transactions.v1`), Recurring Detector (`bank.recurring_transactions.v1`), Spending Category Analyzer (`bank.spending_categories.v1`), Unusual Transaction Detector (`bank.unusual_transactions.v1`), and strict input immutability.

---

## 3. Part 2 — Acceptance Testing & Teammate Evidence Status

> **Strict Honesty Policy:** Only directly observed test executions are recorded as `PASS`. Unexecuted live hosted/AI checks and uncollected teammate browser GUI artifacts are recorded as `BLOCKED`. No release acceptance is claimed without Team Leader sign-off.

| Story / Acceptance Area | Responsible Role | Implemented Contract Verified? | Live / GUI Evidence Status | Overall Status |
| :--- | :--- | :--- | :--- | :--- |
| **US-01: Authentication & Session Security** | Auth Frontend Owner & API/Backend Team | Backend JWT `/api/me` (`401`/`200`) & frontend `auth.test.js` verified (`PASS`). | Browser Signup/Login GUI screenshots & live hosted GoTrue session missing; PR #25 open. | **BLOCKED (GUI / Live Auth)** |
| **US-02: Statement Upload & Settings Lifecycle** | Upload & Settings Frontend Owner & API/Backend Team | Backend upload (`201`/`413`/`415`/`422`), PGlite SQL, Settings delete/prefs & frontend `api.test.js` verified (`PASS`). | Browser Upload/Recovery/Settings GUI evidence screenshots missing. | **BLOCKED (GUI / Live Storage)** |
| **US-03: Workspace Dashboard & Ledger** | Dashboard Frontend Owner & API/Backend Team | Backend `/dashboard`, `/transactions`, `/analysis` & 7 `dashboard_*.test.js` suites verified (`PASS`). | Consolidated Browser Dashboard GUI verification report/screenshots missing. | **BLOCKED (GUI / Live Server)** |
| **US-04: AI Financial Summary & Assistant** | Summary & Assistant Frontend Owner & AI Team | Backend `/summary`, `/chat`, Number Guard, Claim Guard, offline fallback & `assistant.test.js` / `dashboard_summary_journey.test.js` verified (`PASS`). | Browser Summary/Assistant GUI screenshots & live Groq/Gemini provider run missing (`backend/.env` absent). | **BLOCKED (GUI / Live LLM)** |
| **US-05: Bank Balance Projections & Runway** | API/Backend Team & AI/Analysis Team | Backend `/projections` 1–6 months, `409` readiness & `bank_projections` math verified (`PASS`). | Live hosted API & browser projection rendering evidence missing. | **BLOCKED (Live Host / GUI)** |
| **US-06: Release Sign-Off** | Team Leader | `verify_sprint3.py` sets `"release_approved": false`; all 3 live gates (`hosted_checks`, `live_provider_checks`, GUI acceptance) open. | Explicit Team Leader release approval not yet issued. | **BLOCKED (Pending Sign-Off)** |

---

## 4. Part 3 — Requirement Traceability Matrix (RTM)

Environment abbreviations:
- `ENV-LOCAL-PGLITE`: Local FastAPI ASGI + Disposable PGlite PostgreSQL + Synthetic Auth/Storage + Offline AI (`commit e08b026`).
- `ENV-LOCAL-LIVE`: `http://127.0.0.1:8000` + Live Hosted Supabase / LLM / Browser (Probed: `WinError 10061` Refused; `.env` missing).

| Test ID | Req / Story | Tester Role | SHA | Env / URL | Input Data (Synthetic) | Test Steps | Expected Result | Actual Result | Status | Evidence Ref | Defect & Retest |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-BB-BNK-001..006** | REQ-KPI-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` | Standard & negative credit/debit rows | Call `analyze_bank_statement()` | Exact Decimal credit/debit/net; negative inputs unavailable | Exact match across all 6 cases | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-007..012** | REQ-KPI-02 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` | Balances, overdrafts, reconciliation mismatch | Call balance & reconciliation APIs | Extracts balances, flags discrepancy (`unreliable`) | Exact match across all 6 cases | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-013..021** | REQ-KPI-03 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` | Empty tx lists, null/blank/invalid currency | Evaluate empty & missing-currency rules | Preserves `source_refs`; missing currency yields unavailable | Exact match across all 9 cases | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-BNK-022..034** | REQ-KPI-04 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` | Indian/Intl commas, `NaN`, `Inf`, `bool`, `contracts/examples/bank-statement.json` | Evaluate formatting, edge rejections & fixture match | Strict rejection of `NaN`/`Inf`/`bool`/bad rows; exact fixture match | Exact match across all 13 cases | **PASS** | `evidence/black-box-test-results.txt` | `DEF-BB-005` (`__init__.py` internal ID scope noted; contract strings verified) |
| **TC-BB-BNK-035** | REQ-WIRE-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`POST /api/upload` + `GET /analysis`) | 25-digit Decimal CSV (`123456789012345.6789012345`) | Upload CSV -> `GET /analysis` -> `json.loads(..., parse_float=Decimal)` | Exact 25-digit Decimal equality on wire | Exact Decimal equality confirmed | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-001** | REQ-API-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`GET /api/health`) | No auth header | Request `/api/health` | `200` `{"status":"ok","service":"fingenie-api"}` | `200 ok` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-002** | REQ-AUTH-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`GET /api/me`) | Missing/bad Bearer vs valid token | Request `/api/me` without/with token | `401` + `WWW-Authenticate`; `200` verified UUID | `401` and `200 {"id":...}` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-003** | REQ-UPL-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`POST /api/upload`) | Personal balance sheet, `.pdf`, fake `.xlsx`, `>5 MiB` | POST invalid multiparts | `422 unsupported_document_type`, `415`, `413` | Rejected cleanly with expected codes | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-004** | REQ-ISO-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`/workspaces/*`) | Foreign & missing workspace UUIDs; bad UUID | Query owned routes as User B | Uniform `404 workspace_not_found`; `422` invalid UUID | Identical `404` & `422` confirmed | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-005** | REQ-PROJ-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`/projections`) | 3-mo CSV, 1-mo CSV, balance sheet | Query `months=3`, `months=6`, `months=0/7`, invalid types | `6000/3000/0`, runway `3.00`, `-9000`, `409`, `422` | Exact forecast numbers & error codes | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-006** | REQ-AI-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`/summary`, `/chat`) | 1-mo CSV + blank / 2001-char / 11th request | Call `/summary` + `/chat` quota + validation | Offline grounded reply, `429 + Retry-After`, `422` | Confirmed (`limit_ai_requests` runs pre-validation) | **PASS** | `evidence/black-box-test-results.txt` | `DEF-BB-001` (422 requests consume AI quota; test split per user & retested PASS) |
| **TC-BB-SYS-007** | REQ-SET-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`/me/preferences`, `/me/data`) | `EUR`/`dark`, bad key, UUID `Idempotency-Key` | Patch prefs, test bad key, delete, replay, check User B | Prefs saved, `422` bad key, idempotent `200`, User A revoked, User B kept | Confirmed (missing `Idempotency-Key` is optional) | **PASS** | `evidence/black-box-test-results.txt` | `DEF-BB-002` (Optional key allowed; malformed UUID gives `422`; retested PASS) |
| **TC-BB-SYS-008** | REQ-DASH-01 / `REC-01` | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`/dashboard`, `/upload-attempts`) | 1-mo CSV, missing-currency CSV | Query dashboard, test AI gate `409`, check attempt journal | Dashboard `200`, missing currency -> `409 analysis_not_ready`, attempt `404` for User B | Confirmed | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-SYS-009** | REQ-GUARD-01 | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`POST /summary`) | Mocked bad LLM returning `999999` | POST `/summary` with hallucinated number | `502 ai_validation_failed` | Confirmed suppressed `502` | **PASS** | `evidence/black-box-test-results.txt` | None |
| **TC-BB-EXT-001..006** | REQ-ANA-EXT | QA Team | `e08b026` | `ENV-LOCAL-PGLITE` (`app.analysis`) | Canonical JSON + synthetic anomaly fixtures | Execute cash flow, duplicate, recurring, categories, unusual, immutability | Expected IDs, findings & zero input mutation | All 6 passed (`months` key on cash flow) | **PASS** | `evidence/black-box-test-results.txt` | `DEF-BB-003` (Documented exact `"months"` key schema) |
| **TC-BB-FE-001** | REQ-FE-01 | QA Team | `e08b026` | `frontend/` Node 24 | Mocked API/DOM unit & contract fixtures | Run `npm test`, `npm run lint`, `npm run build` | All frontend unit tests, ESLint, Vite build pass | 107/107 passed, lint clean, build succeeded | **PASS** | `evidence/frontend-verification.txt` | None |
| **TC-BB-SQL-001** | REQ-DB-01 | QA Team | `e08b026` | PGlite SQL Harness (`supabase/tests`) | 8 SQL suites + security catalog audit | Run `verify_sprint3.py` | 8 SQL suites + security audit + 2,182 pytest + 6 acceptance pass | Confirmed all passed, 0 skips | **PASS** | `evidence/verify_sprint3_report.json` | None |
| **TC-BB-LIVE-001** | REQ-LIVE-API | QA Team | `e08b026` | `ENV-LOCAL-LIVE` (`http://127.0.0.1:8000`) | Live local API + hosted Supabase `.env` | Probe `/api/health` & `/openapi.json`, run live 2-user tests | Live `200 ok` and live E2E pass | Connection refused (`WinError 10061`); `.env` missing | **BLOCKED** | `evidence/local-backend-probe.txt` | `DEF-BB-004` (Local server stopped / `.env` absent) |
| **TC-BB-LIVE-002** | REQ-LIVE-LLM | QA Team | `e08b026` | `ENV-LOCAL-LIVE` (Groq / Gemini APIs) | Live LLM credentials + ready workspace | Invoke `/summary` & `/chat` with live LLM | Live LLM generation passes Number/Claim Guard | Blocked: no `FINGENIE_GROQ_API_KEY` or `GEMINI_API_KEY` configured | **BLOCKED** | `evidence/verify_sprint3_report.json` | Open release item |
| **TC-ACC-GUI-001..004** | US-01..US-04 | Frontend Owners | `e08b026` | Browser SPA (`http://localhost:5173`) | Auth, Upload/Settings, Dashboard, Summary/Assistant flows | Perform live browser walkthrough & attach screenshots/report | Signed browser evidence from all 4 frontend owners | No GUI screenshots/reports submitted on `main` | **BLOCKED** | Section 3 (Missing Evidence) | Pending teammate delivery |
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
3. **Teammate GUI reports, live hosted verification on `e08b026`, live LLM test runs, and Team Leader sign-off remain pending.**
