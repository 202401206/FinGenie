# FinGenie Object Design Document

> **Document Type:** Object, Schema, Module, and Interaction Design Specification
> **System:** FinGenie Financial Analytics Platform
> **Authoring Role:** System Design & QA Documentation Team
> **Baseline Commit (main):** `e08b026`
> **Verification Standard:** Every class, method, field, and relationship is verified directly against source files on `main`.

---

## 1. Purpose and Scope

This document defines the object-oriented structures, Pydantic data contracts, protocol interfaces, service/repository classes, pure analysis modules, and behavioral interaction sequences across the implemented FinGenie codebase.

---

## 2. Domain & Response Models (`backend/app/schemas/` & `backend/app/db/`)

FinGenie separates **ingestion boundary schemas** (`schemas/bank_statement.py`, `schemas/balance_sheet.py`), **database deserialization models** (`db/models.py`, `db/parsed_models.py`, `db/parsed_read_models.py`), and **API wire contracts** (`schemas/*_responses.py`). All domain models configure `ConfigDict(extra="forbid")` and reject `bool` / non-finite floats (`NaN`, `Infinity`).

![Domain and Response Schemas Class Diagram](diagrams/domain-and-response-schemas-class.svg)

*Editable Source:* [`diagrams/domain-and-response-schemas-class.mmd`](diagrams/domain-and-response-schemas-class.mmd)

### 2.1 Core Ingestion Models

| Class | Source Module | Key Attributes & Constraints | Validators / Behavior |
| :--- | :--- | :--- | :--- |
| `BankStatement` | `app/schemas/bank_statement.py` | `bank`, `account_holder`, `account_type`, `currency`, `period_start`, `period_end`, `opening_balance`, `closing_balance`, `transactions: list[BankTransaction]`, `unmapped: list[UnmappedItem]`, `source_metadata`, `source_locations` | `validate_currency()` enforces 3-letter uppercase ISO code or `None`; `validate_period_dates()` enforces `period_start <= period_end`. |
| `BankTransaction` | `app/schemas/bank_statement.py` | `date: date`, `description: str (min_length=1)`, `debit: Decimal (>=0)`, `credit: Decimal (>=0)`, `balance: Decimal`, `source_row: int (>0)` | Rejects `NaN`/`Inf` (`allow_inf_nan=False`); permits negative `balance` (overdrafts). |
| `BalanceSheet` | `app/schemas/balance_sheet.py` | `company`, `reporting_date: date`, `currency`, `unit_scale`, `assets: SectionItems`, `liabilities: SectionItems`, `equity: Equity`, `unmapped`, `source_metadata`, `source_locations` | `validate_currency()` restricts to `{"INR", "USD"}` or `None`; `validate_unit_scale()` restricts to `{1, 1000, 100000, 1000000, 10000000}` (rejects `bool`). |
| `SectionItems`, `LineItem`, `Equity` | `app/schemas/balance_sheet.py` | `current`, `non_current`, `total`, `canonical_field`, `raw_label`, `value`, `source_row` (`strict=True, gt=0`) | `_reject_boolean_and_nonfinite()` blocks boolean coercion before Decimal parsing. |
| `SourceMetadata`, `SourceLocation`, `UnmappedItem` | `bank_statement.py` / `balance_sheet.py` | `document_id: UUID`, `sheet_name: str \| None`, `source_row: int (>0)`, `raw_label`, `raw_value`, `reason` | Preserves 1-based physical XLSX rows or logical CSV record numbers and audit notes. |

### 2.2 Database Persistence & Read Models (`backend/app/db/`)

| Class | Module | Role |
| :--- | :--- | :--- |
| `Page[T]` | `app/db/models.py` | Generic paginated container (`items: list[T]`, `limit`, `offset`, `total`). |
| `WorkspaceRecord`, `WorkspaceDetails`, `DocumentMetadata`, `TransactionRecord` | `app/db/models.py` | Typed database row projections returned by `WorkspaceRepository`. |
| `ParsedBankStatement`, `ParsedTransaction`, `ParsedSourceMetadata`, `ParsedSaveReceipt` | `app/db/parsed_models.py` | Validated SQL serialization shapes used during atomic upload save (`ParsedDocumentRepository.finalize`). |
| `ParsedBalanceSheet`, `ParsedBalanceSection`, `ParsedBalanceItem`, `ParsedEquity`, `ParsedDocumentContext`, `StoredParsedDocument` | `app/db/parsed_read_models.py` | Decodes persisted `parsed_json` via `require_exact_number()` preserving exact `Decimal` representations. |

### 2.3 API Request & Wire Response Models (`backend/app/schemas/`)

| Model | Module | Key Contract Behavior |
| :--- | :--- | :--- |
| `WorkspaceAnalysisResponse`, `AnalysisMetric`, `AnalysisSourceRef` | `analysis_responses.py` | `AnalysisSourceRef` inherits `SourceRefModel` (narrowing `document_id: UUID` and positive `source_rows`); `WorkspaceAnalysisResponse.to_wire_json()` uses `simplejson.dumps(..., use_decimal=True, allow_nan=False)`. |
| `WorkspaceDashboardResponse`, `DashboardMetadata`, `DashboardChart`, `DashboardSeries`, `DashboardPoint`, `DashboardEntry` | `dashboard_responses.py` | Packages metadata, KPI envelope, typed charts (`AnalysisSourceRef`), and top inflows/outflows with `to_wire_json()`. |
| `WorkspaceProjectionsResponse`, `ProjectionPoint`, `CashRunway`, `ProjectionSourceRef` | `projection_responses.py` | `ProjectionSourceRef` inherits `AnalysisSourceRef` (enforcing non-empty `field_paths`); packages 1–6 forecast points (`method="monthly_average_net_flow"`), `CashRunway`, assumptions, and `to_wire_json()`. |
| `SummaryResponse`, `ChatResponse`, `SourceRefModel`, `ChatRequest` | `responses.py`, `requests.py` | `ChatRequest` enforces `extra="forbid"`, nonblank `message` `1..2000` chars; responses enforce `calculation_ids`, `source_refs`, and `disclaimer`. |
| `UploadResponse`, `UploadedDocumentResponse`, `UploadAttemptPage`, `UploadRecoveryResponse`, `RecoverUploadRequest` | `upload_responses.py`, `upload_attempt_responses.py` | Structured upload receipts and attempt recovery status (`pending`, `completed`, `cleaned`, `needs_review`). |
| `UserPreferences`, `PreferencesPatch`, `DataDeleted`, `ErrorResponse`, `UploadErrorResponse`, `RateLimitErrorResponse` | `settings.py`, `error_responses.py`, `rate_limit_responses.py` | Supported currencies (`INR, USD, EUR, GBP, AED, AUD, CAD, JPY`), theme (`light, dark`), structured `detail` wrappers. |

---

## 3. Services, Repositories, Providers, and Guards

![Services, Repositories, and AI Class Diagram](diagrams/services-repositories-ai-class.svg)

*Editable Source:* [`diagrams/services-repositories-ai-class.mmd`](diagrams/services-repositories-ai-class.mmd)

### 3.1 Service Layer (`backend/app/services/`)

- **`StatementParser` (`Protocol` in `upload.py`):** Structural typing protocol (`__call__(content: bytes, kind: SourceKind, document_id: UUID) -> BankStatement | BalanceSheet`) decoupling `UploadService` from concrete CSV/XLSX parser implementations.
- **`UploadService` (`upload.py`):** Coordinates `validate_upload()`, parser invocation (`parse_bank_statement` or `parse_balance_sheet`), attempt reservation, private object storage upload (`SourceStorage`), atomic SQL persistence (`ParsedDocumentRepository.finalize`), and upload failure recovery handoff.
- **`UploadAttemptService` (`upload_attempts.py`) & `UploadRecoveryService` (`upload_recovery.py`):** Lists/fetches owned attempts (`UploadAttemptSummary`, `StoredUploadAttempt`) and resolves unfinished or lost uploads into `RecoveryDecision` / `RecoveryResult`.
- **Workspace Adapters (`workspace_analysis.py`, `workspace_dashboard.py`, `workspace_projections.py`):** Translate `ParsedDocumentContext` into validated `WorkspaceAnalysisResponse`, `WorkspaceDashboardResponse`, and `WorkspaceProjectionsResponse`, applying `unit_scale` once to balance sheet differences and dynamically setting `localcontext().prec` via `_calculation_precision()`.

### 3.2 Repository Layer (`backend/app/db/repositories/`)

Every repository receives a caller-scoped `httpx.AsyncClient`, `user_id: UUID`, and verified Bearer `token: str` (never a privileged service-role key):
- **`WorkspaceRepository` (`workspaces.py`):** `list_workspaces()`, `get_workspace()`, `get_parsed_document()`, `list_transactions()`. Maps missing/unowned records uniformly to `WorkspaceNotFound`.
- **`ParsedDocumentRepository` (`parsed_documents.py`):** `finalize()` executes atomic SQL RPC committing workspace, document, and bank transactions (or zero transactions for balance sheets).
- **`SourceReservationRepository` (`source_uploads.py`):** `get_generation()` and `reserve()` create durable `upload_attempts` journal rows gated against deletion barriers.
- **`UploadAttemptRepository` (`upload_attempts.py`) & `UploadRecoveryRepository` (`upload_recovery.py`):** Manage attempt state transitions (`begin_recovery`, `settle`, `begin`, `release`).
- **`SettingsRepository` (`settings.py`):** `get_preferences()`, `patch_preferences()`, and multi-step `begin_deletion()` / `deletion_sources()` / `remove_sources()` / `confirm_sources()` / `finish_deletion()`, raising `DeletionPending` (`503`) or `DeletionConflict` (`409`) safely.

### 3.3 Core Security & Rate Limiting (`backend/app/core/`)

- **`Settings` (`config.py`):** `BaseSettings` loading `FINGENIE_*` configuration (`supabase_url`, `supabase_publishable_key: SecretStr`, `groq_api_key: SecretStr`, `gemini_api_key: SecretStr`, `llm_provider`, `rate_limit_*`, `number_guard_strict`).
- **`RequestRateLimiter` (`rate_limits.py`):** Thread-safe (`threading.Lock`) bounded bucket dictionary (`max_buckets=10000`) tracking `(user_id, group)` `RequestWindow(expires_at, count)` entries; raises `RateLimitCapacityError` when saturated.

### 3.4 AI Orchestration, Providers, and Verification Guards (`backend/app/ai/`)

- **`GroqProvider` & `GeminiProvider` (`ai/providers/`):** Both expose `is_configured`, `generate_with_tools()`, and `generate()`, returning unified `GroqResponse(content, tool_calls: list[ToolCall])` objects while translating provider HTTP failures into safe exceptions.
- **`ToolResult` & `SourceRef` (`ai/tools.py`):** Standardize outputs returned by `execute_tool()` across deterministic calculators (`bank_*`, `balance_sheet_*`, `query_transactions`, `compare_months`, `simulate_scenario`, `financial_calculator`, `workspace_full_audit`).
- **`ToolEvidence` (`Protocol`), `GuardIssue`, `VerificationResult` (`ai/number_guard.py`):** `verify_tool_results_text()` extracts numeric tokens from generated LLM text and asserts exact Decimal membership against executed `ToolResult` outputs.
- **`ClaimEvidence` & `ClaimVerification` (`ai/claim_guard.py`):** `verify_claims_response()` and `verify_analysis_claims_response()` verify factual claims and date ranges against evidence; retries via `guard_retry.py` (`AIValidationError`, `verify_and_retry_text()`, `generate_verified_claims()`).
- **`AnalysisEvidence`, `AnalysisFact`, `AnalysisSourceRef` (`ai/analysis_evidence.py`) & `AgentSession` (`ai/memory.py`):** `build_analysis_evidence()` extracts verified facts and 1-based references from scoped analysis reports; `AgentSession` holds short-lived execution memory state.

### 3.5 Parser Hierarchy & Domain Exceptions

- **Parsers (`backend/app/parsers/`):** `parse_bank_statement_csv()` / `parse_bank_statement_xlsx()` (`validate_xlsx_container`) and `parse_balance_sheet_csv()` (`MetadataAccumulator`, `ScalarTracker`, `TableStateMachine`) / `parse_balance_sheet_xlsx()`.
- **Parser Errors (`parsers/errors.py`):** Base `StatementParserError` -> `BankStatementParserError`, `BalanceSheetParserError`, plus shared leaves `UnsupportedFormatError`, `InvalidStatementError`, `AmbiguousWorksheetError`, and `ResourceLimitError`.
- **Upload Validation & Service Errors (`services/`):** `UploadPolicy`, `ValidatedUpload`, `UploadValidationError` (`upload_validation.py`); `SourceStorage` (`source_storage.py`); `SourceUnavailable`, `SourceUnauthorized`, `SourceConflict`, `SourceTooLarge`, `SourceOutcomeUnknown`, and `ParsedDocumentRejected` (`source_errors.py`).
- **Repository Errors (`db/errors.py`):** `WorkspaceNotFound`, `DocumentNotReady`, `UnsupportedDocumentType`, `DatabaseUnauthorized`, and `DatabaseUnavailable`.

### 3.6 Frontend Client & Feature State Objects (`frontend/src/`)

- **Auth & API Transport (`services/` & `context/`):** `AuthProvider` (`AuthContext.jsx`), `signIn()` / `signUpUser()` / `signInWithGoogle()` / `signOutUser()` (`auth.js`), `getAccessToken()` / `isLiveSupabase` (`supabase.js`), and `ApiError` / `apiRequest()` / `normalizeError()` / `isRecoveryPending()` (`api.js`).
- **Feature Hooks & Adapters:** `useDashboardAnalysis()` (`features/dashboard/`), `useFinancialSummary()` / `useDemoSummary()` (`features/summary/`), `useAssistantConversation()` (`features/assistant/`), `adaptTransaction()` / `adaptTransactionList()` (`utils/transactionAdapter.js`), and pure presentation formatters (`utils/formatters.js`).

---

## 4. Pure Analysis Modules (`backend/app/analysis/`)

| Module | Exported Entry Points & Calculation IDs | Key Internal Helpers / Data Structures |
| :--- | :--- | :--- |
| `bank_kpis.py` | `analyze_bank_statement()`, `calculate_total_credit()`, `calculate_total_debit()`, `calculate_net_cash_flow()`, `calculate_opening_balance()`, `calculate_closing_balance()`, `calculate_monthly_cash_flow()` (`bank.monthly_cash_flow.v1`, `bank.highest_income_month.v1`, `bank.highest_expense_month.v1`, `bank.average_monthly_expenses.v1`, `bank.mom_cash_flow_change.v1`) | `_to_decimal()`, `_parse_transaction_date()`, `_is_valid_currency()`, `_is_valid_source_row()`, `_get_source_metadata()`, `_build_source_ref()` |
| `balance_sheet_kpis.py` | `analyze_balance_sheet()`, `calculate_working_capital()` (`balance_sheet.working_capital.v1`), `calculate_current_ratio()` (`balance_sheet.current_ratio.v1`), `calculate_balance_difference()` (`balance_sheet.balance_difference.v1`), `serialize_analysis_result()` | `_extract_line_items_total()`, `_get_document_metadata()` |
| `dashboard_metrics.py` | `bank_dashboard_metrics()`, `balance_dashboard_metrics()` | `_precision()`, `_refs()`, `_scalar_fields()`, `_transaction_fields()`, `CATEGORY_KEYWORDS` |
| `projections.py` | `build_bank_projections()` (`bank.balance_projection.v1`, `bank.cash_runway.v1`), `ProjectionUnavailable`, `PreparedProjectionHistory` | `_require_exact_decimal()` |
| `duplicate_detector.py` | `detect_duplicate_transactions()` (`bank.duplicate_transactions.v1`) | `_normalize_description()`, `_calculate_similarity()`, `_is_valid_similarity_threshold()`, `_CandidateTransaction` |
| `recurring_detector.py` | `detect_recurring_transactions()` (`bank.recurring_transactions.v1`) | `_advance_months()`, `_advance_date_by_cadence()`, `_is_valid_cadence_step()`, `_is_amount_compatible()` |
| `spending_category_analyzer.py` | `analyze_spending_categories()` (`bank.spending_categories.v1`) | `ORDERED_CATEGORIES`, `CATEGORY_PRIORITY`, `MERCHANT_OVERRIDES`, `_classify_description()` |
| `unusual_detector.py` | `detect_unusual_transactions()` (`bank.unusual_transactions.v1`) | `_compute_median()`, `_compute_directional_quantiles()`, `_matches_penalty_or_fee()`, `_ValidTransaction` |

---

## 5. Key Workflow Sequence Diagrams

### 5.1 Dashboard & Bank Balance Projection Sequence

![Upload to Analysis, Dashboard, and Projections Sequence](diagrams/workflow-upload-to-analysis-sequence.svg)

*Editable Source:* [`diagrams/workflow-upload-to-analysis-sequence.mmd`](diagrams/workflow-upload-to-analysis-sequence.mmd)

### 5.2 AI Chat, Readiness Gate, Tool Dispatch, and Guard Sequence

![AI Chat and Safety Guard Sequence](diagrams/workflow-ai-chat-guard-sequence.svg)

*Editable Source:* [`diagrams/workflow-ai-chat-guard-sequence.mmd`](diagrams/workflow-ai-chat-guard-sequence.mmd)

---

## 6. Design Patterns Observed in Codebase

1. **Functional Core, Imperative Shell:** Pure Decimal modules in `backend/app/analysis/` execute without DB, HTTP, or LLM side effects, invoked by thin async FastAPI services in `backend/app/services/`.
2. **Structural Typing (`Protocol`):** `StatementParser` (`upload.py`) and `ToolEvidence` (`number_guard.py`) decouple business orchestration from concrete implementations.
3. **Router Factory (`create_upload_router`):** Injects `bank_parser`, `balance_parser`, and `UploadPolicy` together with an ASGI `BoundedUploadRoute` class enforcing stream-level byte caps before multipart disk spooling.
4. **Uniform Non-Disclosure Error Translation:** `workspace_dependencies.read_owned_document()` and `WorkspaceRepository` collapse missing and foreign-owned IDs into `404 workspace_not_found`.
5. **Context-Isolated Arbitrary-Exponent Arithmetic:** `workspace_dashboard.py` (`_calculation_precision`) and `projections.py` (`localcontext`) adjust `Decimal` precision safely without mutating the process-global decimal context.
6. **Fail-Closed Verification Retries:** `guard_retry.py`, `number_guard.py`, and `claim_guard.py` guarantee ungrounded AI responses trigger `502 ai_validation_failed` rather than returning hallucinated numbers.
