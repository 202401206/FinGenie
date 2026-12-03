# FinGenie — Consolidated Unit, White-Box & Code Coverage Report (Backend + Frontend)

- **Overall Compiler / Backend Coverage Lead:** Prince Patel (`Prince-Patel84`, ID `202401151`)
- **Frontend Coverage Aggregate & Auth Owner:** Shlok Patel (`Shlok-Patel-007`, ID `202401156`, `codex/frontend-person-2-auth`, PR `#25`, commit `92aabb8`)
- **Repository / Branch:** `github.com/202401206/FinGenie` (`test/white-box-coverage`, PR `#7`)
- **Scope:** Consolidated backend (`backend/tests/ai/`, `analysis/`, `api/`, `parsers/`, `services/`, `db/`) and frontend (`frontend/tests/`, Node V8 coverage) unit + white-box verification covering Statement, Branch/Decision, Condition/Predicate, Loop-Boundary, Data-Flow, and Cyclomatic Complexity / Basis Path criteria.
- **Note:** Live LLM API tests (`GroqProvider` / `GeminiProvider`) and live Supabase OAuth redirects are kept strictly separate from deterministic/mocked unit and white-box tests.

---

## 1. Execution Summary & Commands

### 1A. Final Release Refresh (`main` `6e705fe` / `test/coverage-100`)

| Check | Command | Result |
| :--- | :--- | :--- |
| Backend Lint | `python -m ruff check .` | `All checks passed!` |
| Backend Branch + Statement Suite | `python -m coverage run --branch --source=app -m pytest -q tests` (offline env) | **2,501 passed, 0 skipped, 0 failed** (`68.60s`) |
| Backend Coverage Report | `python -m coverage report -m --skip-empty` | **99.99% Stmts** (`9,029 / 9,030`, `1` miss) \| **99.88% Branches** (`3,466 / 3,470`, `4` partial); **85/89** modules at **100%/100%** |
| Frontend Vitest + V8 Coverage | `vitest run --coverage` | **247 passed, 0 failed** (`20/20` files); **86.58% Stmts \| 83.38% Branch \| 90.36% Funcs \| 88.30% Lines** |
| Frontend Node Unit Suite | `npm run test:unit` | **215 passed, 0 failed** |
| Frontend ESLint | `npm run lint` (`eslint . --max-warnings 0`) | `0 errors, 0 warnings` |

### 1B. Earlier Baseline (`test/white-box-coverage`, PR `#7`, `89dcdd8` & PR `#25`, `92aabb8`)

| Check | Command (from `backend/`) | Result |
| :--- | :--- | :--- |
| Lint | `python -m ruff check .` | `All checks passed!` |
| Format | `python -m ruff format --check tests/ai/test_ai_whitebox_sprint3.py` | Formatted cleanly |
| Branch + Statement Suite | `python -m coverage run --branch --source=app -m pytest -q tests` | **1,908 passed, 240 skipped, 0 failed** (`89.25s`) |
| Coverage Report | `python -m coverage report -m --skip-empty` | **91%** (`7,480` stmts, `523` miss, `2,910` branches, `297` partial) |
| Frontend Suite & Coverage (`frontend/`) | `npm test` / `npm run coverage` (PR `#25`, `92aabb8`) | **163 passed, 0 failed**; **70.07% line, 78.04% branch, 76.13% function** |
| Frontend Lint & Build (`frontend/`) | `npm run lint` / `npm run build` | `0 errors, 0 warnings`; 136 modules built (`2.32s`) |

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

### 4C. Consolidated Per-File Frontend Coverage (Compiled from Shlok Patel, PR `#25`)

- **Branch / Commits:** `codex/frontend-person-2-auth` (`92aabb8`, submission docs `824c35b`)
- **Command:** `cd frontend && npm run coverage` (`node --enable-source-maps --import ./tests/setup/register-loader.js --test --experimental-test-coverage --test-coverage-include="src/**/*.js" --test-coverage-include="src/**/*.jsx" --test-coverage-exclude="src/**/*.css" --test-coverage-exclude="src/mocks/**" tests/*.test.js`)
- **Whole-Frontend Aggregate (`56` tracked modules):** `163 passed, 0 failed` (`eslint` `0 errors`, `vite build` `136` modules); **70.07% line | 78.04% branch | 76.13% function**

| Group / File | Line % | Branch % | Funcs % | Owner / Notes |
| :--- | ---: | ---: | ---: | :--- |
| **Authentication & Client Services (Shlok Patel)** | | | | |
| `src/services/auth.js` | 100.00% | 83.33% | 100.00% | Guard defect `DEF-AUTH-WB-01` fixed in `signInWithGoogle()` |
| `src/services/api.js` | 99.25% | 97.17% | 100.00% | Top-level import lines 13, 15-16 only |
| `src/hooks/useAuth.js` | 100.00% | 100.00% | 100.00% | Root hook re-export |
| `src/features/auth/hooks/useAuth.js` | 100.00% | 100.00% | 100.00% | Missing-`AuthProvider` throw check |
| `src/features/auth/index.js` | 100.00% | 100.00% | 100.00% | Feature barrel exports |
| `src/features/auth/context/authContextDefinition.js` | 100.00% | 100.00% | 100.00% | Context definition |
| `src/features/auth/components/RequireAuth.jsx` | 98.80% | 84.62% | 100.00% | Import lines 1-2 only |
| `src/features/auth/pages/ForgotPasswordPage.jsx` | 98.68% | 94.44% | 100.00% | Import lines 1-2 only |
| `src/features/auth/pages/callbackCoordinator.js` | 98.65% | 88.89% | 90.00% | Line 62 fallback |
| `src/features/auth/services/authClient.js` | 98.62% | 77.63% | 91.67% | Lines 139-140, 286-287 |
| `src/features/auth/pages/LoginPage.jsx` | 96.51% | 86.49% | 100.00% | Footer minor branches |
| `src/features/auth/pages/ResetPasswordPage.jsx` | 96.37% | 94.74% | 88.89% | Recovery session edge lines |
| `src/features/auth/pages/SignupPage.jsx` | 96.29% | 87.69% | 91.67% | Resend/error edge branches |
| `src/features/auth/utils/urlSecurity.js` | 94.78% | 87.80% | 100.00% | Lines 68-69, 73-74, 78-79 |
| `src/services/supabase.js` | 94.44% | 73.08% | 100.00% | Env/storage edge lines |
| `src/features/auth/context/AuthContext.jsx` | 90.99% | 85.71% | 93.33% | Visibility refresh/error cleanup |
| `src/features/auth/pages/AuthCallbackPage.jsx` | 88.00% | 81.82% | 100.00% | Mount/timeout UI branches |
| `src/features/auth/LoginPage.jsx` | 87.50% | 100.00% | 100.00% | Re-export wrapper |
| `src/context/AuthContext.jsx` | 40.00% | 100.00% | 100.00% | Legacy root re-export shim |
| `src/features/auth/SignUpPage.jsx` | 25.00% | 100.00% | 0.00% | Legacy compatibility re-export |
| **AI Assistant, AI Summary & Utilities (`main`)** | | | | |
| `src/features/assistant/catalog.js` | 100.00% | 94.12% | 100.00% | Assistant catalog |
| `src/features/assistant/conversation.js` | 100.00% | 91.67% | 100.00% | Conversation state |
| `src/features/assistant/useAssistantConversation.js` | 100.00% | 100.00% | 100.00% | Assistant hook |
| `src/features/assistant/chatService.js` | 99.24% | 83.67% | 87.50% | Chat API service |
| `src/features/assistant/demoChat.js` | 99.14% | 91.30% | 100.00% | Demo chat helper |
| `src/features/assistant/AssistantTurn.jsx` | 85.27% | 66.00% | 91.67% | Assistant turn UI |
| `src/features/assistant/AssistantPage.jsx` | 68.41% | 62.50% | 27.50% | Interactive UI callbacks open |
| `src/features/assistant/ConversationHistory.jsx` | 62.76% | 61.54% | 23.08% | Interactive history callbacks open |
| `src/features/assistant/AssistantIcon.jsx` | 42.55% | 100.00% | 100.00% | Icon component |
| `src/features/summary/summaryMock.js` | 100.00% | 100.00% | 100.00% | Summary fixture mock |
| `src/features/summary/reportInsights.js` | 98.86% | 62.61% | 100.00% | Report insights |
| `src/features/summary/AISummaryPage.jsx` | 87.10% | 76.82% | 81.58% | Summary page |
| `src/features/summary/summaryService.js` | 80.75% | 75.95% | 100.00% | Summary API service |
| `src/features/summary/useFinancialSummary.js` | 72.30% | 90.32% | 66.67% | Summary hook |
| `src/utils/transactionAdapter.js` | 100.00% | 100.00% | 100.00% | Transaction adapter |
| `src/utils/formatters.js` | 94.52% | 92.68% | 100.00% | Formatters |
| **Dashboard Modules (PR `#26` on `main`)** | | | | |
| `src/features/dashboard/components/FinancialMetricsChart.jsx` | 96.82% | 90.48% | 100.00% | Charts |
| `src/features/dashboard/components/BankDashboardView.jsx` | 96.39% | 90.91% | 100.00% | Bank view |
| `src/features/dashboard/dashboardService.js` | 96.23% | 88.24% | 100.00% | Dashboard API service |
| `src/features/dashboard/components/ReliabilityBanner.jsx` | 93.44% | 25.00% | 50.00% | Reliability banner |
| `src/features/dashboard/components/BalanceSheetDashboardView.jsx` | 84.29% | 80.00% | 100.00% | Balance sheet view |
| `src/features/dashboard/components/EvidenceFocusBanner.jsx` | 76.71% | 76.92% | 100.00% | Evidence banner |
| `src/features/dashboard/DashboardPage.jsx` | 73.40% | 79.31% | 25.00% | Interactive UI callbacks open |
| `src/features/dashboard/useDashboardAnalysis.js` | 72.50% | 66.67% | 100.00% | Dashboard hook |
| `src/features/dashboard/components/TransactionExplorer.jsx` | 65.15% | 60.71% | 33.33% | Interactive table callbacks open |
| `src/features/dashboard/components/MetricCard.jsx` | 60.95% | 47.37% | 33.33% | Metric card |
| `src/features/dashboard/components/DashboardStates.jsx` | 51.33% | 100.00% | 75.00% | Empty/error states |
| `src/features/dashboard/components/FinancialSummaryMount.jsx` | 48.18% | 50.00% | 50.00% | Summary mount |
| **App Shell, Upload, Settings & Transactions** | | | | |
| `src/components/layout/Sidebar.jsx` | 93.38% | 71.43% | 75.00% | Shared navigation shell |
| `src/components/layout/AppLayout.jsx` | 50.77% | 50.00% | 100.00% | Layout wrapper |
| `src/App.jsx` | 49.87% | 42.22% | 34.62% | App router & wiring |
| `src/features/transactions/TransactionDetailDrawer.jsx` | 65.63% | 13.33% | 100.00% | Transaction detail modal |
| `src/features/transactions/TransactionHistoryPage.jsx` | 1.04% | 100.00% | 0.00% | Major gap (import only) |
| `src/features/upload/uploadService.js` | 40.68% | 100.00% | 0.00% | Upload/recovery helpers gap |
| `src/features/upload/UploadPage.jsx` | 0.41% | 100.00% | 0.00% | Major gap (Shlok Thakkar; PR `#36` unmerged) |
| `src/features/settings/SettingsPage.jsx` | 0.57% | 100.00% | 0.00% | Major gap (Shlok Thakkar; PR `#36` unmerged) |
| **Whole Frontend Aggregate** | **70.07%** | **78.04%** | **76.13%** | **163 tests passed, 0 failed** |

### 4D. Selected Component Coverage — Upload, Documents & Settings (Shlok Thakkar, `frontend_shlokthakkar`)

- **Branch / Revision:** `frontend_shlokthakkar` (`b397d20` + working-tree changes; PR `#36`, not yet merged into `main` / `codex/frontend-person-2-auth`)
- **Command:** `npm run test:coverage -- --coverage.include='src/features/upload/**' --coverage.include='src/features/documents/**' --coverage.include='src/features/settings/**'` (`114` tests passed across `11` files; `@vitest/coverage-v8`)
- **Selected Scope Aggregate (not whole-frontend):** **93.15% stmts** (`340/365`) | **92.06% branches** (`406/441`) | **93.75% funcs** (`75/80`) | **94.95% lines** (`320/337`)

| File | Stmts % | Branch % | Funcs % | Lines % |
| :--- | ---: | ---: | ---: | ---: |
| `features/documents/DocumentDetail.jsx` | 100% | 100% | 100% | 100% |
| `features/documents/DocumentsPage.jsx` | 100% | 93.33% | 100% | 100% |
| `features/documents/documentService.js` | 100% | 100% | 100% | 100% |
| `features/settings/AccountControls.jsx` | 89.83% | 83.33% | 100% | 94.33% |
| `features/settings/DeletionPanel.jsx` | 100% | 100% | 100% | 100% |
| `features/settings/SettingsPage.jsx` | 100% | 100% | 100% | 100% |
| `features/settings/deletionService.js` | 100% | 100% | 100% | 100% |
| `features/settings/deletionStorage.js` | 100% | 100% | 100% | 100% |
| `features/settings/settingsService.js` | 100% | 100% | 100% | 100% |
| `features/upload/RecoveryPanel.jsx` | 91.04% | 88.76% | 84.61% | 91.80% |
| `features/upload/UploadPage.jsx` | 86.81% | 82.85% | 80% | 90.36% |
| `features/upload/recoveryService.js` | 96.29% | 94.59% | 100% | 96.29% |
| `features/upload/uploadService.js` | 100% | 100% | 100% | 100% |

### 4E. Final Release Consolidated Coverage (`main` `6e705fe` / `test/coverage-100`)

#### Backend (`9,030` Stmts, `3,470` Branches — 89 Non-Empty Modules)
Full per-file output is recorded in [backend_coverage_report.txt](./raw/backend_coverage_report.txt). Added deterministic white-box suites: `tests/test_whitebox_schemas_api_db_100.py`, `tests/analysis/test_whitebox_analysis_100.py`, `tests/parsers/test_whitebox_parsers_100.py`, and `tests/ai/test_whitebox_ai_100.py`.

| Subsystem | Modules | Stmts | Miss | Branch | BrPart | Coverage |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `app/ai/*` | 16 | 2,635 | 0 | 1,174 | 2 | **100% Stmts \| 99.83% Branch** (`14/16` at 100%/100%) |
| `app/analysis/*` | 9 | 2,167 | 0 | 988 | 1 | **100% Stmts \| 99.90% Branch** (`8/9` at 100%/100%) |
| `app/api/*` + `app/main.py` | 13 | 509 | 0 | 42 | 0 | **100% Stmts \| 100% Branch** |
| `app/core/*` | 3 | 127 | 0 | 28 | 0 | **100% Stmts \| 100% Branch** |
| `app/db/*` | 11 | 731 | 0 | 222 | 0 | **100% Stmts \| 100% Branch** |
| `app/parsers/*` | 8 | 1,256 | 1 | 632 | 1 | **99.92% Stmts \| 99.84% Branch** (`7/8` at 100%/100%) |
| `app/schemas/*` | 16 | 842 | 0 | 160 | 0 | **100% Stmts \| 100% Branch** |
| `app/services/*` | 13 | 763 | 0 | 224 | 0 | **100% Stmts \| 100% Branch** |
| **Total Backend** | **89** | **9,030** | **1** | **3,470** | **4** | **99.99% Stmts \| 99.88% Branch** (`2,501 passed, 0 failed`) |

#### Frontend (`vitest run --coverage` — `20/20` files, `247/247` tests + `215/215` `test:unit`)
Added deterministic Vitest suites: `src/features/summary/summaryCoverage100.test.jsx`, `src/features/assistant/assistantCoverage100.test.jsx`, `src/services/servicesCoreCoverage100.test.jsx`, and `src/features/featuresCoverage100.test.jsx`.

| Area | Stmts % | Branch % | Funcs % | Lines % | Notes |
| :--- | ---: | ---: | ---: | ---: | :--- |
| `src/features/transactions/` | 100.00% | 96.90% | 100.00% | 100.00% | `TransactionDetailDrawer.jsx` 100% across all 4 |
| `src/features/summary/` | 99.22% | 94.21% | 100.00% | 100.00% | `summaryService.js`, `useFinancialSummary.js`, `summaryMock.js` 100% |
| `src/features/settings/` | 98.42% | 95.45% | 100.00% | 100.00% | `SettingsPage.jsx` 100% Stmts/Funcs/Lines |
| `src/utils/` | 98.18% | 95.09% | 100.00% | 100.00% | `formatters.js` 100% across all 4 |
| `src/services/` | 97.95% | 97.88% | 100.00% | 97.86% | `api.js` 99.27% Stmts, `supabase.js` 94.82% Stmts |
| `src/features/upload/` | 95.71% | 92.18% | 95.34% | 97.46% | `uploadService.js` 100%, `recoveryService.js` 100% Stmts/Funcs/Lines |
| `src/state/` | 94.88% | 85.50% | 98.41% | 96.66% | `AppProviders.jsx`, `useOwnedRead.js` 100% |
| `src/features/ai-v2/` + `assistant/` | 88–100% | 84–100% | 92–100% | 93–100% | `api.js`, `cooldown.js`, `decimal.js`, `eventStream.js`, `scenario.js`, `FinancialTable.jsx`, `capabilities.js`, `CapabilityExplorer.jsx` 100% |
| **Whole Frontend (`All files`)** | **86.58%** | **83.38%** | **90.36%** | **88.30%** | Includes `0%` `.css` files and unused legacy shims (`src/hooks/useAuth.js`, `src/context/AuthContext.jsx`, `src/state/index.js`) |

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
| `WB-AUTH-01..09` | Frontend Auth, PKCE, Session Lifecycle & Client Security | Shlok Patel | `92aabb8` | Node v26 + JSDOM (`npm run coverage`) | Synthetic JWTs, `useAuth` outside provider, `RequireAuth` 4 states, PKCE StrictMode double-mount, stale `/api/me` & 401, open redirects | Execute `tests/auth.test.js`, `auth-lifecycle.test.js`, `api.test.js`, `auth-coverage-whitebox.test.js` | All auth guards, race conditions, URL security, and `signInWithGoogle()` config checks pass | `163 passed, 0 failed`; Auth/Service lines `88.00%–100.00%`; whole-frontend `70.07%` line / `78.04%` branch | Pass | `frontend/tests/auth*.test.js`, `auth-unit-whitebox-evidence.pdf`, `frontend-coverage-report.pdf` | `DEF-AUTH-WB-01` fixed in `92aabb8` | Retested: `src/services/auth.js` `100.00%` |

---

## 7. Honest Remaining Gaps & Unrun Checks
1. **Backend Remaining 1 Statement & 4 Partial Branches (99.99% Stmts / 99.88% Branches):** With PGlite installed (`supabase/tests`), all **2,501** backend tests run and pass (`0` skipped). The only remaining uncovered items in `app/` without altering production code are unreachable/defensive guards: `app/parsers/balance_sheet/csv_parser.py:1220` (`=` formula already rejected at line `1041`), `app/analysis/unusual_detector.py:480->exit`, `app/ai/chatbot.py:432->453`, and `app/ai/chatbot_v2.py:1353->1344`.
2. **Frontend Aggregate (`86.58%` Stmts / `83.38%` Branch / `90.36%` Funcs / `88.30%` Lines):** Vitest's `All files` aggregate includes `.css` stylesheets and unused legacy re-export shims (`src/hooks/useAuth.js`, `src/context/AuthContext.jsx`, `src/state/index.js`) at `0%`, plus minor UI branches in `AssistantPage.jsx`, `AppLayout.jsx`, `Sidebar.jsx`, `DemoPage.jsx`, and `auth/pages/`.
3. **Live Provider & OAuth Endpoints:** Live `GroqProvider` / `GeminiProvider` calls and live Google OAuth redirects against deployed Supabase credentials are tested separately from deterministic mocked unit/white-box runs.
