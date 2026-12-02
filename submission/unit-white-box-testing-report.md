# FinGenie — Unit, White-Box & Code Coverage Report (Backend)

- **Owner / Compiler:** Prince Patel (`Prince-Patel84`, ID `202401206`)
- **Repository / Branch:** `github.com/202401206/FinGenie` (`main`)
- **Scope:** Backend unit + white-box tests (`backend/tests/ai/`, `backend/tests/analysis/`, `backend/tests/api/`, `backend/tests/parsers/`, `backend/tests/services/`, `backend/tests/db/`) and full-project per-file backend coverage.
- **Note:** Live LLM API tests (`GroqProvider` / `GeminiProvider` live endpoints) are kept strictly separate from deterministic/mocked unit and white-box tests.

---

## 1. Execution Summary & Commands

| Check | Command (from `backend/`) | Result |
| :--- | :--- | :--- |
| Lint | `python -m ruff check .` | `All checks passed!` |
| Format | `python -m ruff format --check .` | Clean on `tests/ai/test_ai_whitebox_sprint3.py` and `app/ai/*` |
| Unit + Coverage | `python -m coverage run --source=app -m pytest -q tests` | **1,884 passed, 240 skipped, 0 failed** (`18.81s`) |
| Coverage Total | `python -m coverage report -m --skip-empty` | **91%** (`7,452` statements, `699` missed) |

---

## 2. White-Box AI Test Coverage Summary (Key Additions)

New Sprint 3 white-box test suites added under `backend/tests/ai/`:
- [test_ai_whitebox_sprint3.py](file:///d:/Code/SE/FinGenie/backend/tests/ai/test_ai_whitebox_sprint3.py):
  - `WB-AI-01`: `AgentSession` bounded turn trimming and `clear()` (`app/ai/memory.py` -> `100%`)
  - `WB-AI-02`: `execute_tool` edge/error branches (`workspace_full_audit` on balance sheet & unsupported dict, unknown tool `ToolExecutionError`, `financial_calculator` division-by-zero & disallowed AST, `bank_query_transactions` filters, `bank_category_transactions` empty filter, balance sheet missing currency/`unit_scale`)
  - `WB-AI-03`: `chat_with_workspace` multi-turn `history`, empty-content synthesis fallback (`tools=None`), and `_offline_chat_fallback` balance sheet reconciliation (balanced/imbalanced) & out-of-scope refusals
  - `WB-AI-04`: `_collect_verification_evidence` (`bool` & `NaN` guards, `%` extraction), `_generate_safe_commentary` split, `_normalize_llm_formatting` detached minus-sign & Unicode minus cleanup (`-INR`, `-₹`, `-**X**`, `−`)
  - `WB-AI-05`: `verify_and_retry_text` blank-draft conversation fallback, `GeminiProvider` network `503` & malformed JSON `502`, and `generate_summary` validation errors
- [test_gemini_provider.py](file:///d:/Code/SE/FinGenie/backend/tests/ai/test_gemini_provider.py):
  - `WB-AI-06`: Deprecated model auto-upgrade (`gemini-1.5/2.0/2.5` -> `gemini-4-hydrogen`), provider factory routing (`auto`/`groq`/`gemini`), `httpx.MockTransport` Interactions API tool-call & `function_result` roundtrip, and `GeminiAPIError` handling
- [test_agentic_capabilities.py](file:///d:/Code/SE/FinGenie/backend/tests/ai/test_agentic_capabilities.py) & [test_scoped_tools_chat.py](file:///d:/Code/SE/FinGenie/backend/tests/ai/test_scoped_tools_chat.py):
  - `WB-AI-07`: Composite `workspace_full_audit`, `bank_compare_months`, `bank_simulate_scenario`, safe AST `financial_calculator`, and Number Guard / Claim Guard rejection of ungrounded numbers

---

## 3. Per-File Backend Code Coverage (`app/`)

Raw report saved at [backend_coverage_report.txt](file:///d:/Code/SE/FinGenie/submission/raw/backend_coverage_report.txt).

### 3.1 AI & Analysis Modules
| File | Stmts | Miss | Cover | Uncovered Lines |
| :--- | ---: | ---: | ---: | :--- |
| `app/ai/analysis_evidence.py` | 162 | 8 | 95% | 103, 114, 128, 145, 161, 192, 198, 218 |
| `app/ai/chatbot.py` | 281 | 55 | 80% | 63, 105-115, 147, 162-163, 190-199, 210, 287, 291, 297, 299-309, 313, 315, 366-368, 399, 456-458, 471, 475, 483, 492-498, 502, 520, 674-676, 680-682, 684-686 |
| `app/ai/claim_guard.py` | 141 | 7 | 95% | 113, 249, 252-253, 255, 258, 264 |
| `app/ai/guard_retry.py` | 87 | 3 | 97% | 134, 154, 190 |
| `app/ai/memory.py` | 14 | 0 | 100% | — |
| `app/ai/number_guard.py` | 96 | 2 | 98% | 73, 77 |
| `app/ai/providers/__init__.py` | 24 | 1 | 96% | 40 |
| `app/ai/providers/gemini_provider.py` | 156 | 20 | 87% | 61, 102, 116-121, 125, 217-218, 244-247, 263, 274, 277-279, 288 |
| `app/ai/providers/groq_provider.py` | 79 | 10 | 87% | 102-103, 114-115, 126-127, 151-152, 168-169 |
| `app/ai/summary.py` | 78 | 14 | 82% | 40-48, 138, 164-175 |
| `app/ai/tools.py` | 478 | 135 | 72% | 18-19, 23-24, 28-29, 33-34, 38-39, 43-44, 48-49, 62, 119, 368, 404-405, 471, 536, 542-543, 550-551, 563-564, 572-573, 613, 620, 632-644, 660-672, 688-708, 724-740, 800, 803, 813, 815, 823, 869, 874, 878, 948, 968, 981-983, 1033, 1036, 1043, 1052, 1081, 1085-1087, 1329-1469 |
| `app/analysis/__init__.py` | 7 | 0 | 100% | — |
| `app/analysis/balance_sheet_kpis.py` | 177 | 18 | 90% | 34, 39, 42-43, 54, 73, 107, 133, 199, 213, 287, 306, 396, 423-425, 449, 463 |
| `app/analysis/bank_kpis.py` | 541 | 24 | 96% | 54, 67, 72, 84, 122, 125, 138, 198, 214, 346, 362, 418, 581, 728, 745, 777, 880, 1157, 1171, 1186, 1255, 1276, 1432-1433 |
| `app/analysis/dashboard_metrics.py` | 225 | 4 | 98% | 67, 75, 240, 261 |
| `app/analysis/duplicate_detector.py` | 179 | 9 | 95% | 82-84, 238-242, 263-266, 320 |
| `app/analysis/projections.py` | 283 | 17 | 94% | 122, 135, 156, 167, 170, 177, 214, 289, 309-310, 318, 381, 403, 413, 427, 442, 470 |
| `app/analysis/recurring_detector.py` | 264 | 22 | 92% | 75, 77, 112, 123, 169, 343-346, 357-360, 363-366, 369-372, 376-379, 382-386, 388-391, 395-398 |
| `app/analysis/spending_category_analyzer.py` | 141 | 15 | 89% | 346-349, 360-363, 372-375, 379-382, 385-389, 391-394, 398-401 |
| `app/analysis/unusual_detector.py` | 255 | 7 | 97% | 81, 103, 112, 350-353, 369-372 |

### 3.2 Overall Backend Total (All 85 Tracked Modules)
- **Total Statements:** `7,452`
- **Missed Statements:** `699`
- **Achieved Backend Coverage:** **91%**

---

## 4. Honest Remaining Gaps & Unrun Checks
1. **240 Skipped Local SQL/DB Tests**: Database-backed integration tests (`tests/integration/test_persistence_recovery.py`, `test_upload_attempts_api.py`, `test_settings_api.py`, `test_workspace_chat_integration.py`) require a local PostgreSQL/Supabase instance and are skipped on Windows local runs (they execute in GitHub Actions CI). This accounts for lower local coverage in `app/services/upload_attempts.py` (51%), `app/api/routes/upload_attempts.py` (55%), `app/api/routes/settings.py` (56%), and `app/db/repositories/upload_attempts.py` (70%).
2. **AI Module Legacy/Fallback Branches**:
   - `app/ai/tools.py` (72%): Internal balance-sheet arithmetic fallbacks (lines `1329-1469`) are bypassed when `app.analysis.balance_sheet_kpis` is importable, and analyzer `status != "available"` wrappers (`632-740`) require analyzer-failure injection.
   - `app/ai/chatbot.py` (80%): Online `GroqProvider` / `GeminiProvider` live network paths are mocked in unit tests and verified separately.
3. **Frontend Coverage (`Shlok Patel`)**: Pending Shlok Patel's consolidated frontend per-file coverage submission for final merge into the combined PDF.
