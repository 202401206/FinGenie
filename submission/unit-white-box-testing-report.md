# FinGenie — Unit, White-Box & Code Coverage Report (Backend)

- **Owner / Compiler:** Prince Patel (`Prince-Patel84`, ID `202401151`)
- **Repository / Branch:** `github.com/202401206/FinGenie` (`test/white-box-coverage`, PR `#7`)
- **Scope:** Full backend unit + white-box verification (`backend/tests/ai/`, `analysis/`, `api/`, `parsers/`, `services/`, `db/`) covering Statement, Branch/Decision, Condition/Predicate, Loop-Boundary, Data-Flow, and Cyclomatic Complexity / Basis Path criteria.
- **Note:** Live LLM API tests (`GroqProvider` / `GeminiProvider` live endpoints) are kept strictly separate from deterministic/mocked unit and white-box tests.

---

## 1. Execution Summary & Commands

| Check | Command (from `backend/`) | Result |
| :--- | :--- | :--- |
| Lint | `python -m ruff check .` | `All checks passed!` |
| Format | `python -m ruff format --check tests/ai/test_ai_whitebox_sprint3.py` | Formatted cleanly |
| Branch + Statement Suite | `python -m coverage run --branch --source=app -m pytest -q tests` | **1,908 passed, 240 skipped, 0 failed** (`89.25s`) |
| Coverage Report | `python -m coverage report -m --skip-empty` | **91%** (`7,480` stmts, `523` miss, `2,910` branches, `297` partial) |

---

## 2. White-Box Testing Techniques Covered

| Technique | What Was Tested | Evidence / Test Functions |
| :--- | :--- | :--- |
| **1. Statement Coverage** | Executable statements across all non-empty backend modules | `submission/raw/backend_coverage_report.txt` (`91%` overall; `memory.py` `100%`, `number_guard.py` `100%`, `providers/__init__.py` `100%`, `groq_provider.py` `99%`, `summary.py` `98%`, `guard_retry.py` `97%`) |
| **2. Branch / Decision Coverage** | `coverage run --branch` measuring True/False decision outcomes (`2,910` branches) | `submission/raw/backend_coverage_report.txt` (`BrPart` tracked per file) |
| **3. Condition / Predicate Coverage** | Individual boolean sub-conditions (`role` filter, `isinstance(content, str)`, non-empty `content`, `gemini_api_key` `None` vs blank vs valid) | `test_condition_coverage_history_and_provider_config` in [test_ai_whitebox_sprint3.py](../backend/tests/ai/test_ai_whitebox_sprint3.py) |
| **4. Loop-Boundary Testing** | `0` iterations (greeting), `1` iteration, `N=2` iterations, `max_turns` exhausted (`max_turns=2`), `AgentSession` `max_turns+1` eviction | `test_loop_boundary_coverage_turns_and_retries`, `test_agent_session_bounds_and_clear` |
| **5. Data-Flow Testing (Def-Use)** | Caller `workspace_data` and `history` immutability, `executed_tools` -> `calculation_ids`/`source_refs` propagation, `AgentSession.clear()` kill state | `test_data_flow_immutability_and_def_use` |
| **6. Basis Path & Cyclomatic Complexity $V(G)$** | AST McCabe complexity $V(G) = P + 1$ computed across `app/ai/` to size basis test sets | Section 3 below |

---

## 3. McCabe Cyclomatic Complexity $V(G)$ — Top `app/ai/` Functions

| $V(G)$ | Location | Function |
| ---: | :--- | :--- |
| 83 | `app/ai/tools.py:433` | `_execute_bank_tool` |
| 53 | `app/ai/analysis_evidence.py:169` | `build_analysis_evidence` |
| 47 | `app/ai/tools.py:1090` | `_execute_workspace_full_audit` |
| 45 | `app/ai/claim_guard.py:81` | `verify_claims_response` |
| 42 | `app/ai/chatbot.py:47` | `chat_with_workspace` |
| 37 | `app/ai/tools.py:760` | `_execute_query_transactions` |
| 36 | `app/ai/providers/gemini_provider.py:222` | `_execute_request` |
| 32 | `app/ai/number_guard.py:128` | `_verify` |
| 32 | `app/ai/chatbot.py:573` | `_offline_chat_fallback` |
| 27 | `app/ai/tools.py:934` | `_execute_simulate_scenario` |

---

## 4. Per-File Backend & Frontend Coverage (`--branch`)

### 4A. AI Module Branch Coverage Summary

Raw full-backend table: [backend_coverage_report.txt](./raw/backend_coverage_report.txt).

| File | Stmts | Miss | Branch | BrPart | Cover |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `app/ai/analysis_evidence.py` | 162 | 8 | 90 | 15 | 91% |
| `app/ai/chatbot.py` | 287 | 29 | 154 | 14 | 88% |
| `app/ai/claim_guard.py` | 141 | 7 | 66 | 5 | 94% |
| `app/ai/guard_retry.py` | 100 | 2 | 40 | 2 | 97% |
| `app/ai/memory.py` | 14 | 0 | 2 | 0 | 100% |
| `app/ai/number_guard.py` | 96 | 0 | 44 | 0 | 100% |
| `app/ai/providers/__init__.py` | 24 | 0 | 8 | 0 | 100% |
| `app/ai/providers/gemini_provider.py` | 156 | 20 | 72 | 17 | 81% |
| `app/ai/providers/groq_provider.py` | 79 | 0 | 16 | 1 | 99% |
| `app/ai/summary.py` | 87 | 1 | 28 | 1 | 98% |
| `app/ai/tools.py` | 478 | 48 | 212 | 37 | 87% |
| **Overall Backend (83 non-empty modules)** | **7,480** | **523** | **2,910** | **297** | **91%** |

### 4B. Complete Backend Per-File Coverage (All 83 Non-Empty Modules)

| File | Stmts | Miss | Branch | BrPart | Cover |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `app/ai/analysis_evidence.py` | 162 | 8 | 90 | 15 | 91% |
| `app/ai/chatbot.py` | 287 | 29 | 154 | 14 | 88% |
| `app/ai/claim_guard.py` | 141 | 7 | 66 | 5 | 94% |
| `app/ai/guard_retry.py` | 100 | 2 | 40 | 2 | 97% |
| `app/ai/memory.py` | 14 | 0 | 2 | 0 | 100% |
| `app/ai/number_guard.py` | 96 | 0 | 44 | 0 | 100% |
| `app/ai/providers/__init__.py` | 24 | 0 | 8 | 0 | 100% |
| `app/ai/providers/gemini_provider.py` | 156 | 20 | 72 | 17 | 81% |
| `app/ai/providers/groq_provider.py` | 79 | 0 | 16 | 1 | 99% |
| `app/ai/summary.py` | 87 | 1 | 28 | 1 | 98% |
| `app/ai/tools.py` | 478 | 48 | 212 | 37 | 87% |
| `app/analysis/__init__.py` | 7 | 0 | 0 | 0 | 100% |
| `app/analysis/balance_sheet_kpis.py` | 177 | 0 | 74 | 3 | 99% |
| `app/analysis/bank_kpis.py` | 541 | 6 | 254 | 12 | 98% |
| `app/analysis/dashboard_metrics.py` | 225 | 4 | 92 | 4 | 97% |
| `app/analysis/duplicate_detector.py` | 179 | 9 | 88 | 4 | 94% |
| `app/analysis/projections.py` | 283 | 17 | 118 | 17 | 92% |
| `app/analysis/recurring_detector.py` | 264 | 22 | 142 | 13 | 91% |
| `app/analysis/spending_category_analyzer.py` | 141 | 15 | 68 | 7 | 89% |
| `app/analysis/unusual_detector.py` | 255 | 7 | 134 | 7 | 96% |
| `app/api/rate_limits.py` | 28 | 1 | 4 | 1 | 94% |
| `app/api/router.py` | 23 | 0 | 0 | 0 | 100% |
| `app/api/routes/ai.py` | 57 | 1 | 10 | 0 | 99% |
| `app/api/routes/auth.py` | 8 | 0 | 0 | 0 | 100% |
| `app/api/routes/dashboard.py` | 15 | 0 | 0 | 0 | 100% |
| `app/api/routes/health.py` | 6 | 0 | 0 | 0 | 100% |
| `app/api/routes/projections.py` | 25 | 0 | 2 | 0 | 100% |
| `app/api/routes/settings.py` | 50 | 22 | 0 | 0 | 56% |
| `app/api/routes/upload.py` | 54 | 2 | 14 | 3 | 93% |
| `app/api/routes/upload_attempts.py` | 65 | 29 | 4 | 0 | 52% |
| `app/api/routes/workspaces.py` | 40 | 1 | 4 | 1 | 95% |
| `app/api/workspace_dependencies.py` | 28 | 0 | 0 | 0 | 100% |
| `app/core/config.py` | 51 | 0 | 12 | 0 | 100% |
| `app/core/rate_limits.py` | 41 | 0 | 8 | 0 | 100% |
| `app/core/security.py` | 35 | 2 | 8 | 1 | 93% |
| `app/db/dependencies.py` | 14 | 1 | 0 | 0 | 93% |
| `app/db/errors.py` | 5 | 0 | 0 | 0 | 100% |
| `app/db/models.py` | 39 | 0 | 0 | 0 | 100% |
| `app/db/parsed_models.py` | 53 | 1 | 6 | 1 | 97% |
| `app/db/parsed_read_models.py` | 51 | 0 | 2 | 0 | 100% |
| `app/db/repositories/parsed_documents.py` | 89 | 2 | 44 | 2 | 97% |
| `app/db/repositories/settings.py` | 121 | 26 | 34 | 6 | 73% |
| `app/db/repositories/source_uploads.py` | 51 | 3 | 20 | 1 | 94% |
| `app/db/repositories/upload_attempts.py` | 128 | 39 | 48 | 7 | 66% |
| `app/db/repositories/upload_recovery.py` | 71 | 1 | 24 | 2 | 97% |
| `app/db/repositories/workspaces.py` | 119 | 2 | 42 | 2 | 98% |
| `app/main.py` | 14 | 0 | 0 | 0 | 100% |
| `app/parsers/balance_sheet/__init__.py` | 13 | 0 | 4 | 0 | 100% |
| `app/parsers/balance_sheet/csv_parser.py` | 532 | 46 | 284 | 32 | 89% |
| `app/parsers/balance_sheet/xlsx_parser.py` | 188 | 31 | 110 | 19 | 81% |
| `app/parsers/bank_statement/__init__.py` | 13 | 0 | 4 | 0 | 100% |
| `app/parsers/bank_statement/csv_parser.py` | 245 | 16 | 104 | 12 | 92% |
| `app/parsers/bank_statement/xlsx_limits.py` | 28 | 2 | 12 | 2 | 90% |
| `app/parsers/bank_statement/xlsx_parser.py` | 227 | 35 | 114 | 21 | 82% |
| `app/parsers/errors.py` | 10 | 0 | 0 | 0 | 100% |
| `app/schemas/__init__.py` | 6 | 0 | 0 | 0 | 100% |
| `app/schemas/analysis_responses.py` | 39 | 0 | 4 | 0 | 100% |
| `app/schemas/balance_sheet.py` | 85 | 0 | 14 | 0 | 100% |
| `app/schemas/bank_statement.py` | 56 | 0 | 8 | 0 | 100% |
| `app/schemas/common.py` | 11 | 0 | 0 | 0 | 100% |
| `app/schemas/dashboard_responses.py` | 77 | 4 | 12 | 4 | 91% |
| `app/schemas/error_responses.py` | 11 | 0 | 0 | 0 | 100% |
| `app/schemas/projection_responses.py` | 62 | 2 | 14 | 2 | 95% |
| `app/schemas/rate_limit_responses.py` | 7 | 0 | 0 | 0 | 100% |
| `app/schemas/requests.py` | 10 | 0 | 2 | 0 | 100% |
| `app/schemas/responses.py` | 23 | 0 | 0 | 0 | 100% |
| `app/schemas/settings.py` | 20 | 1 | 2 | 1 | 91% |
| `app/schemas/upload_attempt_responses.py` | 16 | 0 | 0 | 0 | 100% |
| `app/schemas/upload_responses.py` | 10 | 0 | 0 | 0 | 100% |
| `app/schemas/workspace_responses.py` | 52 | 2 | 0 | 0 | 96% |
| `app/services/recovery_models.py` | 22 | 0 | 6 | 0 | 100% |
| `app/services/source_dependencies.py` | 34 | 6 | 0 | 0 | 82% |
| `app/services/source_errors.py` | 10 | 0 | 0 | 0 | 100% |
| `app/services/source_models.py` | 71 | 1 | 18 | 1 | 98% |
| `app/services/source_storage.py` | 72 | 2 | 34 | 1 | 97% |
| `app/services/upload.py` | 146 | 13 | 36 | 2 | 92% |
| `app/services/upload_attempt_models.py` | 39 | 3 | 10 | 3 | 88% |
| `app/services/upload_attempts.py` | 45 | 22 | 6 | 0 | 45% |
| `app/services/upload_recovery.py` | 33 | 0 | 4 | 0 | 100% |
| `app/services/upload_validation.py` | 208 | 7 | 88 | 9 | 95% |
| `app/services/workspace_analysis.py` | 34 | 0 | 20 | 0 | 100% |
| `app/services/workspace_dashboard.py` | 32 | 1 | 6 | 1 | 95% |
| `app/services/workspace_projections.py` | 16 | 1 | 6 | 1 | 91% |
| **Overall Backend (83 non-empty modules)** | **7480** | **523** | **2910** | **297** | **91%** |

### 4C. Frontend Per-File Coverage (Shlok Patel — Pending)

- **Status:** Pending Shlok Patel's consolidated frontend coverage export (`frontend/src/context/`, `auth/`, `upload/`, `settings/`, `dashboard/`, `summary/chat`). Once received, this section will be populated with the per-file frontend statement/branch table for the final release package.

---

## 5. Chat Contract & AI Security Support (NFR Handoff)

Verified via [test_chat_contract.py](../backend/tests/api/test_chat_contract.py) and deterministic AI guardrail tests for Srujan's Security/NFR compilation:

- **Input & Schema Hardening:** Blank, oversized, non-string, and extra-field chat payloads are rejected before invoking the AI engine (`test_blank_or_oversized_message_is_rejected_before_engine`, `test_message_must_be_a_string`, `test_extra_fields_are_rejected_before_engine`).
- **Ownership & Ready-Data Isolation:** Missing workspaces and unready/non-owned financial data cannot invoke the AI engine (`test_greeting_still_requires_ready_owned_financial_data`, `test_missing_workspace_cannot_invoke_engine`).
- **Safe Failure & Rate Limiting:** Engine errors return safe user-facing messages without invented retry times, while preserving real `Retry-After` headers from the shared limiter (`test_engine_errors_use_safe_messages_without_invented_retry_time`, `test_chat_and_summary_keep_shared_limiter_and_real_retry_after`).
- **Numeric & Claim Grounding:** `number_guard.py` (`97%` branch/stmt) and `claim_guard.py` (`94%` branch/stmt) enforce grounded outputs and safe fallback on truncated/unverified replies.

---

## 6. Test Case Traceability Matrix

| Test ID | Requirement | Tester | Commit | Environment | Input | Steps | Expected Result | Actual Result | Status | Evidence | Defect | Retest |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `WB-01` | Statement & Branch Coverage (`--branch`) | Prince Patel | `a553b1b` | Local Python 3.11 + `pytest` + `coverage.py` | Full backend test suite (`tests/`) | Run `coverage run --branch --source=app -m pytest -q tests` and `coverage report -m` | All non-DB unit/white-box tests pass; per-file branch & statement metrics generated | `1,906 passed, 240 skipped, 0 failed`; `91%` overall (`7,478` stmts, `2,910` branches) | Pass | `submission/raw/backend_coverage_report.txt` | None | N/A |
| `WB-02` | Condition / Predicate Coverage | Prince Patel | `a553b1b` | Local Python 3.11 (`pytest`) | Synthetic chat history entries (`role`, `content` types) & `gemini_api_key` (`None`, `""`, valid) | Execute `test_condition_coverage_history_and_provider_config` | Each boolean sub-condition independently drives True/False branch outcomes | All predicate combinations evaluated and asserted cleanly | Pass | `backend/tests/ai/test_ai_whitebox_sprint3.py` | None | N/A |
| `WB-03` | Loop-Boundary Coverage (`0`, `1`, `N`, `max_turns`) | Prince Patel | `a553b1b` | Local Python 3.11 (`pytest`) | Greeting (`0` tool turns), single tool call (`1`), multi-turn (`N=2`), `max_turns=2` exhaustion | Execute `test_loop_boundary_coverage_turns_and_retries` & `test_agent_session_bounds_and_clear` | Loop exits cleanly at `0`, `1`, `N`; safe fallback at `max_turns`; FIFO eviction at `max_turns+1` | All loop boundaries and eviction limits behaved as specified | Pass | `backend/tests/ai/test_ai_whitebox_sprint3.py` | None | N/A |
| `WB-04` | Data-Flow Testing (Def-Use & Immutability) | Prince Patel | `a553b1b` | Local Python 3.11 (`pytest`) | Synthetic `workspace_data`, `history`, `executed_tools`, `AgentSession` | Execute `test_data_flow_immutability_and_def_use` | Caller inputs remain unmutated; `executed_tools` propagates to `calculation_ids`/`source_refs`; `clear()` resets state | Inputs unchanged; metadata propagated; session cleared | Pass | `backend/tests/ai/test_ai_whitebox_sprint3.py` | None | N/A |
| `WB-05` | Tool & Provider Error Handling | Prince Patel | `a553b1b` | Local Python 3.11 (`pytest`, mocked providers) | Invalid tool args, missing balance sheet, Gemini/Groq error status & retry exhaustion | Execute `test_tools_whitebox_edge_and_error_branches` & `test_guard_retry_conversation_fallback_and_gemini_errors` | Errors handled gracefully without unhandled exceptions; deterministic fallback returned | All error/retry branches returned safe structured responses | Pass | `backend/tests/ai/test_ai_whitebox_sprint3.py` | None | N/A |
| `WB-06` | AST McCabe Cyclomatic Complexity $V(G)$ | Prince Patel | `a553b1b` | Local Python 3.11 (`ast`) | `backend/app/ai/*.py` source files | Traverse AST decision nodes (`V(G) = P + 1`) | Identify high-complexity functions to size basis-path coverage | Top 10 functions ranked (`_execute_bank_tool` $V(G)=83$ down to `_execute_simulate_scenario` $V(G)=27$) | Pass | Section 3 above | None | N/A |
| `CC-01` | Chat Payload Validation Contract | Prince Patel | `a553b1b` | Local FastAPI `TestClient` (mocked engine) | Blank, oversized, non-string, and extra-field JSON payloads | Execute `test_blank_or_oversized_message_*`, `test_message_must_be_a_string`, `test_extra_fields_are_rejected_*` | HTTP 422 validation rejection before engine invocation | Requests rejected at schema boundary; engine not called | Pass | `backend/tests/api/test_chat_contract.py` | None | N/A |
| `CC-02` | Ownership & Ready-Data Gate | Prince Patel | `a553b1b` | Local FastAPI `TestClient` (mocked engine) | Greeting or query against missing/unready workspace | Execute `test_greeting_still_requires_ready_owned_financial_data` & `test_missing_workspace_cannot_invoke_engine` | Request blocked before engine invocation | Blocked cleanly; engine call count remained `0` | Pass | `backend/tests/api/test_chat_contract.py` | None | N/A |
| `CC-03` | Safe Error Messages & Rate Limiting | Prince Patel | `c615300` | Local FastAPI `TestClient` (mocked engine) | Simulated engine failure & shared rate-limit exhaustion | Execute `test_engine_errors_use_safe_messages_*` & `test_chat_and_summary_keep_shared_limiter_and_real_retry_after` | Safe error message returned; real `Retry-After` preserved | Safe error returned; `Retry-After` header verified | Pass | `backend/tests/api/test_chat_contract.py` | None | N/A |
| `PRV-01` | Provider Factory & Gemini/Groq Contracts | Prince Patel | `test/white-box-coverage` | Local Python 3.11 (`pytest`, mocked HTTP) | `"groq"`, `"gemini"`, `"auto"` provider configs & HTTP error/retry responses | Execute `test_gemini_provider.py`, `test_groq_provider.py`, `test_provider_factory_summary_strict_and_number_guard_edge_branches` | Correct provider selected; API/config errors handled cleanly | All provider contract & factory tests passed (`providers/__init__.py` `100%`, `groq_provider.py` `99%`) | Pass | `backend/tests/ai/test_gemini_provider.py`, `test_groq_provider.py`, `test_ai_whitebox_sprint3.py` | None | N/A |
| `SUM-01` | Summary Generation & Strict Reconciliation Contract | Prince Patel | `test/white-box-coverage` | Local Python 3.11 (`pytest`, `TestClient`) | Bank & balance-sheet workspaces (valid, unreconciled, missing/non-owned) | Execute `test_summary.py`, `test_ai_routes.py` (`test_post_summary_*`), `test_provider_factory_summary_strict_*` | Valid summaries cite `calculation_ids`/`source_refs`; unreconciled/unowned blocked safely | All summary unit & route contract tests passed (`summary.py` `98%`) | Pass | `backend/tests/ai/test_summary.py`, `backend/tests/api/test_ai_routes.py`, `test_ai_whitebox_sprint3.py` | None | N/A |
| `WB-07` | Truncated / Unfinished Replies & Retry State | Prince Patel | `test/white-box-coverage` | Local Python 3.11 (`pytest`, mocked LLM) | Retry replies with `finish_reason='length'`, pending `tool_calls`, `content_filter` | Execute `test_truncated_retry_unsupported_question_and_scoped_guard_branches` | Incomplete retry drafts must not pass verification; raise `AIValidationError` after `max_retries` | Fixed `guard_retry.py` state update bug (`last_finish_reason`, `has_tool_calls`); all retry/truncation cases passed (`guard_retry.py` `97%`) | Pass | `backend/app/ai/guard_retry.py`, `backend/tests/ai/test_ai_whitebox_sprint3.py` | Fixed stale retry metadata | Retested: 350/350 AI tests pass |
| `WB-08` | Unsupported Questions, Numbers & Citations Grounding | Prince Patel | `test/white-box-coverage` | Local Python 3.11 (`pytest`, mocked LLM) | Out-of-scope market question, mixed evidence formats, unverified numbers | Execute `test_number_guard.py`, `test_claim_guard.py`, `test_truncated_retry_unsupported_question_*` | Refusal returns `calculation_ids=[]`, `source_refs=[]`; unverified/mixed numbers rejected | Refusal returned empty citations; `number_guard.py` reached `100%`, `claim_guard.py` `94%` | Pass | `backend/tests/ai/test_number_guard.py`, `test_claim_guard.py`, `test_ai_whitebox_sprint3.py` | None | N/A |
| `LIVE-01` | Live LLM Separation from Deterministic Tests | Prince Patel | `test/white-box-coverage` | Local Python 3.11 (`pytest`) | Live `GroqProvider`/`GeminiProvider` keys vs mocked `_StubProvider` | Run `pytest -q tests` with deterministic stubs; keep live API checks in separate manual/showcase runs | Deterministic suite makes zero live network LLM calls | All `1,908` passing tests ran deterministically offline | Pass | `backend/tests/ai/`, `docs/sprint-3-api-handoff.md` | None | N/A |

---

## 7. Honest Remaining Gaps & Unrun Checks
1. **240 Skipped Local SQL/DB Tests**: DB-backed integration tests (`test_persistence_recovery.py`, `test_upload_attempts_api.py`, `test_settings_api.py`, `test_workspace_chat_integration.py`) require GitHub Actions CI's local PostgreSQL/Supabase instance and are skipped locally.
2. **Frontend Coverage (`Shlok Patel`)**: Pending Shlok Patel's frontend per-file coverage submission for final merge into the combined PDF.
3. **Live LLM Endpoints**: Live `GroqProvider` and `GeminiProvider` calls are tested separately from mocked deterministic unit/white-box runs.
