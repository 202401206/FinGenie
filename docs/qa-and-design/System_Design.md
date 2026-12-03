# FinGenie System Design Document

> **Document Type:** System Architecture & Technical Design Specification
> **System:** FinGenie Financial Analytics Platform
> **Authoring Role:** System Design & QA Documentation Team
> **Baseline Commit (main):** `e08b026`
> **API Contract Reference:** `contracts/api/README.md` (`V1 Endpoint Contract`)
> **Status:** Verified Against Implemented Source Code (No Imaginary Endpoints or Modules)

---

## 1. Purpose and Architectural Scope

FinGenie is a deterministic financial document analytics platform designed to ingest exported CSV and XLSX bank statements and corporate balance sheets, preserve exact monetary provenance, calculate auditable financial KPIs and multi-month forecasts, and provide AI-assisted summaries and Q&A guarded by deterministic numeric and claim verification.

### 1.1 Implemented Scope
- **Frontend SPA:** React 19 + Vite (`frontend/src/`) integrating Supabase Auth, file upload, paginated transaction ledger, KPI dashboard & charts, AI Executive Summary, AI Financial Assistant, and user Settings / Data Deletion controls.
- **Backend API:** FastAPI modular monolith (`backend/app/main.py`) exposing 17 REST routes under `/api` across 9 route modules.
- **Managed Infrastructure:** Supabase Auth (GoTrue JWT validation), Supabase PostgreSQL (with Row-Level Security and 8 versioned migrations), and private Supabase Storage (`financial-documents` bucket).
- **LLM Integration:** Configured adapters for Groq (`GroqProvider`) and Gemini (`GeminiProvider`) with an offline deterministic fallback when no API key is configured.

### 1.2 Explicit Out-of-Scope Boundaries
- No live Open Banking / bank scraping connectors.
- No PDF/image OCR statement ingestion (only `.csv` and `.xlsx` files up to 5 MiB / 25 MiB expanded XLSX).
- No multi-file consolidation within a single workspace (V1 holds one original source document per workspace).
- No server-side stored chat history or multi-turn replay persistence (backend chat is single-turn nonstreaming; browser tabs manage client session views).
- No cross-currency FX conversion based on display preferences.

---

## 2. System Architecture

FinGenie uses a **Modular Monolith** backend architecture paired with a **Single-Page Application (SPA)** client and managed cloud persistence. Deterministic financial mathematics (`backend/app/analysis/`) and deterministic document parsing (`backend/app/parsers/`) are strictly decoupled from HTTP transport, database access, and probabilistic LLM calls.

![System Architecture Diagram](diagrams/system-architecture.svg)

*Editable Source:* [`diagrams/system-architecture.mmd`](diagrams/system-architecture.mmd)

---

## 3. Component Responsibilities

| Subsystem | Source Directory | Core Responsibilities | Isolation & Dependencies |
| :--- | :--- | :--- | :--- |
| **Frontend SPA** | `frontend/src/` | Login/Signup (`AuthContext`), Upload UI (`uploadService.js`), Ledger (`TransactionHistoryPage.jsx`), Dashboard (`DashboardPage.jsx`), AI Summary (`summaryService.js`), Assistant (`chatService.js`), Settings (`SettingsPage.jsx`). | Communicates via HTTPS/REST Bearer JWT (`services/api.js`) and `@supabase/supabase-js`. Zero financial math in JS. |
| **API Layer** | `backend/app/api/` | Mounts 17 routes via `api_router`, enforces HTTP status/error contracts, request-body bounds, and rate-limit dependencies (`rate_limits.py`). | Depends on `core`, `services`, `db`, `ai`, and `schemas`. |
| **Core & Security** | `backend/app/core/` | Pydantic settings (`config.py`), caller JWT verification (`security.py: require_user`), bounded process-local sliding rate counters (`rate_limits.py: RequestRateLimiter`). | Calls Supabase `/auth/v1/user` with publishable key only. |
| **Parsers** | `backend/app/parsers/` | Bounded CSV/XLSX ingestion, multi-layout alias resolution, date/number normalization, unmapped-row auditing, 1-based physical/logical `source_row` capture. | Imports `schemas` and standard libraries (`csv`, `openpyxl`). Zero DB or network calls. |
| **Services** | `backend/app/services/` | Coordinates upload policy validation (`upload_validation.py`), atomic reservation/storage/SQL upload (`upload.py`), recovery decisions (`upload_recovery.py`, `upload_attempts.py`), and owned workspace analytics/dashboard/projections adapters. | Bridges `parsers`, `analysis`, `db/repositories`, and `SourceStorage`. |
| **Database Layer** | `backend/app/db/` | Caller-authenticated REST/RPC queries against PostgreSQL (`WorkspaceRepository`, `ParsedDocumentRepository`, `SourceReservationRepository`, `UploadAttemptRepository`, `UploadRecoveryRepository`, `SettingsRepository`) and exact Decimal decoding (`parsed_read_models.py`). | Uses caller Bearer token + publishable key; enforces PostgreSQL RLS (zero service-role bypass). |
| **Pure Analysis Engine** | `backend/app/analysis/` | Pure Python `Decimal` computation: Bank KPIs & Monthly Cash Flow (`bank_kpis.py`), Balance Sheet KPIs (`balance_sheet_kpis.py`), Dashboard Charts (`dashboard_metrics.py`), Projections & Runway (`projections.py`), Duplicate/Recurring/Category/Unusual Detectors. | **Strictly Pure:** Zero imports from `api`, `db`, `services`, `ai`, or network libraries. |
| **AI & Safety Subsystem** | `backend/app/ai/` | Summary generation (`summary.py`), conversational Q&A (`chatbot.py`), deterministic tool dispatch (`tools.py`), numeric verification (`number_guard.py`), claim verification (`claim_guard.py`), bounded retries (`guard_retry.py`), LLM adapters (`GroqProvider`, `GeminiProvider`). | Reads verified document context only after readiness gate (`reliability == "valid"`). |

---

## 4. Frontend / Backend Communication

### 4.1 Transport, CORS, and Serialization
- **API Prefix & Base URL:** FastAPI mounts `api_router` under `/api` (`app.include_router(api_router, prefix="/api")` in `backend/app/main.py`). The frontend defaults `VITE_API_BASE_URL` to `http://localhost:8000/api`.
- **CORS Configuration:** `CORSMiddleware` allows configured origins (`cors_origins`, defaulting to `http://localhost:5173` and `http://127.0.0.1:5173`), methods `GET, POST, PATCH, DELETE`, headers `Authorization, Content-Type, Idempotency-Key`, and exposes `Retry-After`. `allow_credentials` is `False` because Bearer tokens are used instead of cookies.
- **Exact Numeric Wire Serialization:** Response models (`WorkspaceAnalysisResponse`, `WorkspaceDashboardResponse`, `WorkspaceProjectionsResponse`) implement `to_wire_json()` using `simplejson.dumps(..., use_decimal=True, allow_nan=False, default=str)` so exact decimal values are emitted as unrounded JSON numbers on the wire.
- **Frontend State Guards & Client Architecture:** `frontend/src/context/AuthContext.jsx` (`AuthProvider`) wraps session state backed by `frontend/src/services/auth.js` (`signIn`, `signUpUser`, `signInWithGoogle`, `signOutUser`) and `frontend/src/services/supabase.js` (`getAccessToken`, `isLiveSupabase`). `frontend/src/services/api.js` (`apiRequest`, `normalizeError`, `ApiError`, `isRecoveryPending`) attaches the Bearer token, preserves structured `detail` objects/arrays, and surfaces `Retry-After` headers. Feature hooks (`useDashboardAnalysis`, `useFinancialSummary`, `useDemoSummary`, `useAssistantConversation`) and `frontend/src/App.jsx` maintain request-generation counters bound to `(userId, workspaceId)` so late responses across user switches, workspace switches, logout, or financial deletion are discarded.

### 4.2 Mounted Endpoint Catalog (17 Routes)

| Method & Path | Purpose | Auth / Rate Limit | Primary Success / Error Codes |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | Process liveness probe | Public / None | `200` (`{"status": "ok", "service": "fingenie-api"}`) |
| `GET /api/me` | Return verified user UUID | Bearer / None | `200`, `401`, `503 auth_unavailable` |
| `POST /api/upload` | Bounded CSV/XLSX ingestion | Bearer / Upload (`5/60s`) | `201`, `401`, `409`, `413`, `415`, `422`, `429`, `503` |
| `GET /api/workspaces` | List caller-owned workspaces (`1..100`) | Bearer / None | `200`, `401`, `422` |
| `GET /api/workspaces/{id}` | Workspace + document metadata | Bearer / None | `200`, `401`, `404 workspace_not_found`, `422` |
| `GET /api/workspaces/{id}/transactions` | Paginated bank ledger rows | Bearer / None | `200`, `404`, `409 unsupported_document_type`, `422` |
| `GET /api/workspaces/{id}/analysis` | Core financial KPI envelope | Bearer / None | `200`, `404`, `409 document_not_ready`, `503` |
| `GET /api/workspaces/{id}/dashboard` | Metadata, KPIs, charts, top inflows/outflows | Bearer / None | `200`, `404`, `409 document_not_ready`, `503` |
| `GET /api/workspaces/{id}/projections` | 1–6 month forecast & cash runway | Bearer / None | `200`, `404`, `409`, `422`, `503` |
| `POST /api/workspaces/{id}/summary` | AI-guarded executive summary | Bearer / AI (`10/60s`) | `200`, `404`, `409`, `429`, `502`, `503` |
| `POST /api/workspaces/{id}/chat` | Single-turn guarded financial Q&A | Bearer / AI (`10/60s`) | `200`, `404`, `409`, `422`, `429`, `502`, `503` |
| `GET /api/upload-attempts` | List caller's upload attempt journal | Bearer / None | `200`, `401`, `422` |
| `GET /api/upload-attempts/{attempt_id}` | Attempt status & optional receipt | Bearer / None | `200`, `401`, `404 upload_attempt_not_found` |
| `POST /api/upload-attempts/{attempt_id}/recover` | Reconcile / clean unfinished attempt | Bearer / None | `200`, `404`, `409 state_conflict`, `503` |
| `GET /api/me/preferences` | Read `default_currency` & `theme` | Bearer / None | `200`, `401`, `503` |
| `PATCH /api/me/preferences` | Update currency/theme display prefs | Bearer / None | `200`, `401`, `422`, `503` |
| `DELETE /api/me/data` | Delete financial data (preserves Auth/prefs) | Bearer / None | `200`, `401`, `409`, `422`, `503` |

---

## 5. Authentication, Authorization, and Tenant Isolation

![Authentication and RLS Isolation Flow](diagrams/auth-and-isolation-flow.svg)

*Editable Source:* [`diagrams/auth-and-isolation-flow.mmd`](diagrams/auth-and-isolation-flow.mmd)

1. **No Local Password Endpoints:** Signup and login occur directly between the React SPA (`services/auth.js`) and Supabase Auth (GoTrue).
2. **Server-Side Token Verification (`core/security.py`):** `require_user` extracts the `Authorization: Bearer` token and validates it against Supabase `/auth/v1/user` using only the project's publishable key (`apikey`). FastAPI never trusts client-supplied owner IDs or unverified decoded JWT claims.
3. **Database Row-Level Security (RLS):** Repositories initialize `httpx.AsyncClient` with the caller's verified JWT and `FINGENIE_SUPABASE_PUBLISHABLE_KEY`. PostgreSQL RLS policies across all 9 tables enforce `auth.uid()` ownership.
4. **Uniform Non-Disclosure (`404`):** Missing workspace UUIDs and foreign-owned workspace UUIDs return identical `404 workspace_not_found` responses across workspace details, transactions, analysis, dashboard, projections, summary, and chat routes. Attempt recovery routes enforce identical `404 upload_attempt_not_found`.

---

## 6. Database, Storage, Upload Recovery, and Deletion Lifecycle

![Upload Recovery and Deletion Lifecycle](diagrams/upload-recovery-lifecycle.svg)

*Editable Source:* [`diagrams/upload-recovery-lifecycle.mmd`](diagrams/upload-recovery-lifecycle.mmd)

1. **Bounded Upload Intake (`create_upload_router` + `upload_validation.py`):** Streams multipart upload while enforcing `max_bytes + 64 KiB` at the ASGI boundary (`5 MiB` file limit, `25 MiB` expanded XLSX guard), extension/MIME validation (`.csv`, `.xlsx` only), and combination checks (personal balance sheets rejected with `422 unsupported_document_type`).
2. **Two-Phase Commit Gap Mitigation (Storage vs. PostgreSQL):** Because Supabase Storage and PostgreSQL RPC transactions cannot share a distributed two-phase commit, `UploadService` writes a durable `upload_attempts` journal record (`SourceReservationRepository.reserve`) before uploading raw bytes to private bucket `{user_id}/{workspace_id}/{document_id}/source.*` and invoking atomic SQL finalization (`ParsedDocumentRepository.finalize`).
3. **Manual Recovery (`UploadRecoveryService`):** When an upload HTTP response is lost or partially fails (`503 reconciliation_required` / `cleanup_required`), `POST /api/upload-attempts/{attempt_id}/recover` inspects stored SQL & storage state:
   - Confirmed completed save returns `200 completed` with the original `workspace_id`, `document_id`, and `transaction_count` (`0` for balance sheets).
   - Confirmed incomplete upload is cleaned up safely (`200 cleaned`, `receipt: null`).
   - Conflicting snapshots preserve evidence and return `409 state_conflict` (`needs_review`).

4. **Generation-Barrier Financial Data Deletion (`DELETE /api/me/data`):** `SettingsRepository.begin_deletion()` advances an account-level `financial_data_state` generation barrier so stale deletion keys cannot erase newly uploaded workspaces. Owned storage files, workspaces, documents, transactions, and attempt logs are deleted while preserving the user's Supabase Auth account and `user_preferences`.

---

## 7. Analytics, Projections, and AI Verification Architecture

### 7.1 Deterministic Analysis Modules (`backend/app/analysis/`)
- **Bank KPIs & Monthly Cash Flow (`bank_kpis.py`):** Exact `Decimal` aggregation (`total_credit`, `total_debit`, `net_cash_flow`, `opening_balance`, `closing_balance`, zero-tolerance `balance_reconciliation`, and multi-month breakdown with highest income/expense month and month-over-month changes).
- **Balance Sheet KPIs (`balance_sheet_kpis.py`):** Working capital, current ratio, and balance sheet equation difference (`Assets - (Liabilities + Equity)`). `workspace_analysis.py` applies `unit_scale` once to monetary balance metrics while leaving `current_ratio` unitless.
- **Dashboard Metrics (`dashboard_metrics.py`):** Whole-document flow trends, rule-based transaction categories (`CATEGORY_KEYWORDS`), asset/liability/debt snapshots, and top inflows/outflows.
- **Bank Projections & Cash Runway (`projections.py`):** Enforces exact 3 consecutive complete calendar months (first day to last day of months), verified running balances, zero reconciliation error, and `ROUND_HALF_UP` output rounding (`0.01`) without caller-context mutation.
- **Extended Bank Statement Detectors:**
  - `duplicate_detector.py` (`bank.duplicate_transactions.v1`): Greedy clique grouping over exact date/direction/amount + similarity `>= 0.85`.
  - `recurring_detector.py` (`bank.recurring_transactions.v1`): Calendar-aware cadence streams (weekly, bi-weekly, monthly, quarterly, annual) with `10%` median tolerance.
  - `spending_category_analyzer.py` (`bank.spending_categories.v1`): Fixed 7-category deterministic debit classification.
  - `unusual_detector.py` (`bank.unusual_transactions.v1`): Directional Tukey IQR + median-floor outliers, 30% debit concentration spikes, same-day merchant bursts (`>= 3`), and fee/penalty narrative detection.

### 7.2 AI Readiness Gate, Tools, and Guards (`backend/app/ai/`)
- **Strict Readiness Gate (`routes/ai.py: get_ready_workspace_data`):** Blocks `/summary` and `/chat` with `409 analysis_not_ready` unless `analysis.reliability == "valid"`, `currency` is known, and all required `SUMMARY_METRICS` are `"available"`.
- **Rate Limiting (`core/rate_limits.py`):** Process-local sliding windows stored on `app.state.rate_limiter` enforce shared `10 requests / 60s` across `/summary` + `/chat` and `5 requests / 60s` on `/upload` per verified user UUID, emitting `429` with `Retry-After`. Requires single-worker deployment for deterministic enforcement.
- **LLM Providers & Offline Fallback:** `GroqProvider` (`openai/gpt-oss-120b`) and `GeminiProvider` (`gemini-4-hydrogen`) normalize outputs into `GroqResponse`. When unconfigured, deterministic offline generators (`_offline_chat_fallback`, deterministic summary text) produce verified responses with zero LLM calls.
- **Post-Generation Verification:** Every AI output must pass `number_guard.py` (`verify_tool_results_text`) and `claim_guard.py` (`verify_analysis_claims_response`) within bounded retries (`guard_retry.py`), otherwise returning `502 ai_validation_failed`.

---

## 8. Error Handling and Reliability Contracts

| Condition / Failure | HTTP Status | Error `detail.code` | System Behavior |
| :--- | :--- | :--- | :--- |
| Missing/expired/invalid JWT | `401` | `unauthorized` | Returns `WWW-Authenticate: Bearer`; skips DB/service work. |
| Auth upstream unavailable | `503` | `auth_unavailable` | Never leaks upstream Supabase errors or keys. |
| Foreign or nonexistent workspace/attempt | `404` | `workspace_not_found` / `upload_attempt_not_found` | Identical response prevents cross-tenant existence probing. |
| Incomplete / unreliable AI input | `409` | `analysis_not_ready` | Keeps `/dashboard` and `/analysis` readable while blocking AI. |
| Unfinished upload workspace read | `409` | `document_not_ready` | Guides user to manual recovery on the original `attempt_id`. |
| Short/incomplete bank history or balance sheet forecast | `409` | `insufficient_history` / `projection_not_ready` / `unsupported_document_type` | Never fabricates forecasts for ineligible documents. |
| Oversized upload / invalid MIME / schema | `413` / `415` / `422` | `file_too_large` / `unsupported_file_type` / validation errors | Rejects before persistence; FastAPI 422 preserves `detail[]` array. |
| Quota exhausted (`ai` or `upload`) | `429` | `rate_limit_exceeded` | Exposes integer `Retry-After` header to browser CORS. |
| Number Guard / Claim Guard failure | `502` | `ai_validation_failed` | Suppresses ungrounded LLM prose completely. |
