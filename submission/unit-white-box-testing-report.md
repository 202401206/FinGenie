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
| **3. Condition / Predicate Coverage** | Individual boolean sub-conditions (`role` filter, `isinstance(content, str)`, non-empty `content`, `gemini_api_key` `None` vs blank vs valid) | `test_condition_coverage_history_and_provider_config` in [test_ai_whitebox_sprint3.py](file:///d:/Code/SE/FinGenie/backend/tests/ai/test_ai_whitebox_sprint3.py) |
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

Raw full-backend table (all 85 modules): [backend_coverage_report.txt](file:///d:/Code/SE/FinGenie/submission/raw/backend_coverage_report.txt).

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

## 5. Honest Remaining Gaps & Unrun Checks
1. **240 Skipped Local SQL/DB Tests**: DB-backed integration tests (`test_persistence_recovery.py`, `test_upload_attempts_api.py`, `test_settings_api.py`, `test_workspace_chat_integration.py`) require GitHub Actions CI's local PostgreSQL/Supabase instance and are skipped locally.
2. **Frontend Coverage (`Shlok Patel`)**: Pending Shlok Patel's frontend per-file coverage submission for final merge into the combined PDF.
3. **Live LLM Endpoints**: Live `GroqProvider` and `GeminiProvider` calls are tested separately from mocked deterministic unit/white-box runs.
