# FinGenie — Unit, White-Box & Code Coverage Report (Backend)

- **Owner / Compiler:** Prince Patel (`Prince-Patel84`, ID `202401206`)
- **Repository / Branch:** `github.com/202401206/FinGenie` (`test/white-box-coverage`, PR `#7`)
- **Scope:** Full backend unit + white-box verification (`backend/tests/ai/`, `analysis/`, `api/`, `parsers/`, `services/`, `db/`) covering Statement, Branch/Decision, Condition/Predicate, Loop-Boundary, Data-Flow, and Cyclomatic Complexity / Basis Path criteria.
- **Note:** Live LLM API tests (`GroqProvider` / `GeminiProvider` live endpoints) are kept strictly separate from deterministic/mocked unit and white-box tests.

---

## 1. Execution Summary & Commands

| Check | Command (from `backend/`) | Result |
| :--- | :--- | :--- |
| Lint | `python -m ruff check .` | `All checks passed!` |
| Format | `python -m ruff format --check tests/ai/test_ai_whitebox_sprint3.py` | Formatted cleanly |
| Branch + Statement Suite | `python -m coverage run --branch --source=app -m pytest -q tests` | **1,906 passed, 240 skipped, 0 failed** (`19.24s`) |
| Coverage Report | `python -m coverage report -m --skip-empty` | **91%** (`7,478` stmts, `547` miss, `2,910` branches, `313` partial) |

---

## 2. White-Box Testing Techniques Covered

| Technique | What Was Tested | Evidence / Test Functions |
| :--- | :--- | :--- |
| **1. Statement Coverage** | Executable statements across all 85 tracked backend modules | `submission/raw/backend_coverage_report.txt` (`91%` overall; `app/ai/memory.py` `100%`, `number_guard.py` `97%`, `groq_provider.py` `99%`) |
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

## 4. Per-File AI Module Branch Coverage (`--branch`)

Raw full-backend table (all 85 modules): [backend_coverage_report.txt](./raw/backend_coverage_report.txt).

| File | Stmts | Miss | Branch | BrPart | Cover |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `app/ai/analysis_evidence.py` | 162 | 8 | 90 | 15 | 91% |
| `app/ai/chatbot.py` | 287 | 35 | 154 | 20 | 86% |
| `app/ai/claim_guard.py` | 141 | 7 | 66 | 5 | 94% |
| `app/ai/guard_retry.py` | 98 | 8 | 40 | 8 | 88% |
| `app/ai/memory.py` | 14 | 0 | 2 | 0 | 100% |
| `app/ai/number_guard.py` | 96 | 2 | 44 | 2 | 97% |
| `app/ai/providers/__init__.py` | 24 | 1 | 8 | 1 | 94% |
| `app/ai/providers/gemini_provider.py` | 156 | 20 | 72 | 17 | 81% |
| `app/ai/providers/groq_provider.py` | 79 | 0 | 16 | 1 | 99% |
| `app/ai/summary.py` | 87 | 10 | 28 | 2 | 86% |
| `app/ai/tools.py` | 478 | 48 | 212 | 37 | 87% |
| **Overall Backend (85 modules)** | **7,478** | **547** | **2,910** | **313** | **91%** |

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
| `CC-03` | Safe Error Messages & Rate Limiting | Prince Patel | `a553b1b` | Local FastAPI `TestClient` (mocked engine) | Simulated engine failure & shared rate-limit exhaustion | Execute `test_engine_errors_use_safe_messages_*` & `test_chat_and_summary_keep_shared_limiter_and_real_retry_after` | Safe error message returned; real `Retry-After` preserved | Safe error returned; `Retry-After` header verified | Pass | `backend/tests/api/test_chat_contract.py` | None | N/A |

---

## 7. Honest Remaining Gaps & Unrun Checks
1. **240 Skipped Local SQL/DB Tests**: DB-backed integration tests (`test_persistence_recovery.py`, `test_upload_attempts_api.py`, `test_settings_api.py`, `test_workspace_chat_integration.py`) require GitHub Actions CI's local PostgreSQL/Supabase instance and are skipped locally.
2. **Frontend Coverage (`Shlok Patel`)**: Pending Shlok Patel's frontend per-file coverage submission for final merge into the combined PDF.
3. **Live LLM Endpoints**: Live `GroqProvider` and `GeminiProvider` calls are tested separately from mocked deterministic unit/white-box runs.
