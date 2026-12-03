# FinGenie — Frontend Aggregate Code Coverage Report

- **Owner / Compiler:** Shlok Patel (`202401156`)
- **Repository / Branch:** `github.com/202401206/FinGenie` (`codex/frontend-person-2-auth`, PR `#25`)
- **Verified Code Commit Under Test:** `92aabb8` (`test(auth): set up frontend coverage and close auth white-box gaps`)
- **Role / Scope:** Frontend Code Coverage Aggregate + Authentication & Client Service Ownership
- **Raw Output Evidence:** [`submission/raw/frontend_coverage_report.txt`](./raw/frontend_coverage_report.txt)

---

## 1. Execution Summary & Coverage Instrumentation

Frontend coverage is configured in [`frontend/package.json`](../frontend/package.json) using Node's built-in V8 coverage collector with inline source maps emitted by [`frontend/tests/setup/jsx-loader.js`](../frontend/tests/setup/jsx-loader.js) so `.jsx` modules report accurate original line, branch, and function metrics without adding external dependencies.

| Check | Command (from `frontend/`) | Exact Result |
| :--- | :--- | :--- |
| Full Test Suite | `npm test` | **163 tests, 163 passed, 0 failed, 0 skipped, 0 cancelled** across 14 `.test.js` files (`4.71s`) |
| Whole-Frontend Coverage | `npm run coverage` | **163 passed, 0 failed**; **`70.07%` line, `78.04%` branch, `76.13%` function** (`5.51s`) |
| ESLint | `npm run lint` (`eslint . --max-warnings 0`) | **0 errors, 0 warnings** |
| Production Build | `npm run build` (`vite build`) | **136 modules transformed, built cleanly in `2.32s`** |

Coverage include/exclude flags in `frontend/package.json`:
- `--test-coverage-include="src/**/*.js"`
- `--test-coverage-include="src/**/*.jsx"`
- `--test-coverage-exclude="src/**/*.css"`
- `--test-coverage-exclude="src/mocks/**"`

> **Honest Target Assessment:** The course target is **100%**, and selected-module coverage is not treated as whole-frontend coverage. While Authentication & Shared Client Services reach **`88.00%–100.00%` line coverage** (and AI Assistant / Summary service logic reach `72.30%–100.00%`), whole-frontend coverage stands at **`70.07%` line / `78.04%` branch / `76.13%` function** primarily because teammate Upload/Settings (`PR #36`, unmerged) and Transaction History page UI modules remain untested in unit suites.

---

## 2. Per-File Whole-Frontend Coverage Breakdown

All figures below are copied directly from [`submission/raw/frontend_coverage_report.txt`](./raw/frontend_coverage_report.txt).

### 2.1 Authentication, Context, Hooks & Shared Client Services (Owned by Shlok Patel)

| File | Line % | Branch % | Funcs % | Notes / Uncovered Areas |
| :--- | ---: | ---: | ---: | :--- |
| `src/services/auth.js` | `100.00%` | `83.33%` | `100.00%` | Guard defect fixed in `signInWithGoogle()` |
| `src/services/api.js` | `99.25%` | `97.17%` | `100.00%` | Top-level import lines `13, 15-16` only |
| `src/hooks/useAuth.js` | `100.00%` | `100.00%` | `100.00%` | Root hook re-export |
| `src/features/auth/hooks/useAuth.js` | `100.00%` | `100.00%` | `100.00%` | Includes missing-`AuthProvider` throw check |
| `src/features/auth/index.js` | `100.00%` | `100.00%` | `100.00%` | Feature barrel exports |
| `src/features/auth/context/authContextDefinition.js` | `100.00%` | `100.00%` | `100.00%` | Context definition |
| `src/features/auth/pages/ForgotPasswordPage.jsx` | `98.68%` | `94.44%` | `100.00%` | Import lines `1-2` only |
| `src/features/auth/components/RequireAuth.jsx` | `98.80%` | `84.62%` | `100.00%` | Import lines `1-2` only |
| `src/features/auth/pages/callbackCoordinator.js` | `98.65%` | `88.89%` | `90.00%` | Line `62` fallback |
| `src/features/auth/services/authClient.js` | `98.62%` | `77.63%` | `91.67%` | Lines `139-140, 286-287` |
| `src/features/auth/pages/LoginPage.jsx` | `96.51%` | `86.49%` | `100.00%` | Footer minor branches |
| `src/features/auth/pages/ResetPasswordPage.jsx` | `96.37%` | `94.74%` | `88.89%` | Recovery session edge lines `25-26, 47-50` |
| `src/features/auth/pages/SignupPage.jsx` | `96.29%` | `87.69%` | `91.67%` | Resend/error edge branches `88-89, 109-114` |
| `src/features/auth/utils/urlSecurity.js` | `94.78%` | `87.80%` | `100.00%` | Lines `68-69, 73-74, 78-79` |
| `src/services/supabase.js` | `94.44%` | `73.08%` | `100.00%` | Env/storage edge lines `15, 17-18, 74-76, 104-105` |
| `src/features/auth/context/AuthContext.jsx` | `90.99%` | `85.71%` | `93.33%` | Visibility refresh/error cleanup lines `146-153, 461-471, 608-612` |
| `src/features/auth/pages/AuthCallbackPage.jsx` | `88.00%` | `81.82%` | `100.00%` | Mount/timeout UI branches `102-103, 126-136, 157-158, 184-187` |
| `src/features/auth/LoginPage.jsx` | `87.50%` | `100.00%` | `100.00%` | Re-export wrapper |
| `src/context/AuthContext.jsx` | `40.00%` | `100.00%` | `100.00%` | Legacy root re-export shim |
| `src/features/auth/SignUpPage.jsx` | `25.00%` | `100.00%` | `0.00%` | Legacy compatibility re-export (`SignupPage.jsx` is canonical) |

### 2.2 AI Assistant, AI Summary & Utilities (Merged from `main`)

| File | Line % | Branch % | Funcs % |
| :--- | ---: | ---: | ---: |
| `src/features/assistant/catalog.js` | `100.00%` | `94.12%` | `100.00%` |
| `src/features/assistant/conversation.js` | `100.00%` | `91.67%` | `100.00%` |
| `src/features/assistant/useAssistantConversation.js` | `100.00%` | `100.00%` | `100.00%` |
| `src/features/assistant/chatService.js` | `99.24%` | `83.67%` | `87.50%` |
| `src/features/assistant/demoChat.js` | `99.14%` | `91.30%` | `100.00%` |
| `src/features/assistant/AssistantTurn.jsx` | `85.27%` | `66.00%` | `91.67%` |
| `src/features/assistant/AssistantPage.jsx` | `68.41%` | `62.50%` | `27.50%` |
| `src/features/assistant/ConversationHistory.jsx` | `62.76%` | `61.54%` | `23.08%` |
| `src/features/assistant/AssistantIcon.jsx` | `42.55%` | `100.00%` | `100.00%` |
| `src/features/summary/summaryMock.js` | `100.00%` | `100.00%` | `100.00%` |
| `src/features/summary/reportInsights.js` | `98.86%` | `62.61%` | `100.00%` |
| `src/features/summary/AISummaryPage.jsx` | `87.10%` | `76.82%` | `81.58%` |
| `src/features/summary/summaryService.js` | `80.75%` | `75.95%` | `100.00%` |
| `src/features/summary/useFinancialSummary.js` | `72.30%` | `90.32%` | `66.67%` |
| `src/utils/transactionAdapter.js` | `100.00%` | `100.00%` | `100.00%` |
| `src/utils/formatters.js` | `94.52%` | `92.68%` | `100.00%` |

### 2.3 Dashboard Modules (`PR #26` on `main`)

| File | Line % | Branch % | Funcs % |
| :--- | ---: | ---: | ---: |
| `src/features/dashboard/components/FinancialMetricsChart.jsx` | `96.82%` | `90.48%` | `100.00%` |
| `src/features/dashboard/components/BankDashboardView.jsx` | `96.39%` | `90.91%` | `100.00%` |
| `src/features/dashboard/dashboardService.js` | `96.23%` | `88.24%` | `100.00%` |
| `src/features/dashboard/components/ReliabilityBanner.jsx` | `93.44%` | `25.00%` | `50.00%` |
| `src/features/dashboard/components/BalanceSheetDashboardView.jsx` | `84.29%` | `80.00%` | `100.00%` |
| `src/features/dashboard/components/EvidenceFocusBanner.jsx` | `76.71%` | `76.92%` | `100.00%` |
| `src/features/dashboard/DashboardPage.jsx` | `73.40%` | `79.31%` | `25.00%` |
| `src/features/dashboard/useDashboardAnalysis.js` | `72.50%` | `66.67%` | `100.00%` |
| `src/features/dashboard/components/TransactionExplorer.jsx` | `65.15%` | `60.71%` | `33.33%` |
| `src/features/dashboard/components/MetricCard.jsx` | `60.95%` | `47.37%` | `33.33%` |
| `src/features/dashboard/components/DashboardStates.jsx` | `51.33%` | `100.00%` | `75.00%` |
| `src/features/dashboard/components/FinancialSummaryMount.jsx` | `48.18%` | `50.00%` | `50.00%` |

### 2.4 App Shell, Upload, Settings & Transactions (Remaining Aggregate Gaps)

| File | Line % | Branch % | Funcs % | Owner / Status |
| :--- | ---: | ---: | ---: | :--- |
| `src/components/layout/Sidebar.jsx` | `93.38%` | `71.43%` | `75.00%` | Shared navigation shell |
| `src/components/layout/AppLayout.jsx` | `50.77%` | `50.00%` | `100.00%` | Layout wrapper |
| `src/App.jsx` | `49.87%` | `42.22%` | `34.62%` | Shared app router, workspace/summary/chat wiring |
| `src/features/transactions/TransactionDetailDrawer.jsx` | `65.63%` | `13.33%` | `100.00%` | Transaction detail modal |
| `src/features/transactions/TransactionHistoryPage.jsx` | `1.04%` | `100.00%` | `0.00%` | **Major gap** (only module import hit) |
| `src/features/upload/uploadService.js` | `40.68%` | `100.00%` | `0.00%` | **Gap** (upload/recovery helpers untested directly) |
| `src/features/upload/UploadPage.jsx` | `0.41%` | `100.00%` | `0.00%` | **Major gap** (Shlok Thakkar; `PR #36` unmerged) |
| `src/features/settings/SettingsPage.jsx` | `0.57%` | `100.00%` | `0.00%` | **Major gap** (Shlok Thakkar; `PR #36` unmerged) |

### 2.5 Overall Aggregate

| Scope | Line % | Branch % | Funcs % |
| :--- | ---: | ---: | ---: |
| **Whole Frontend (`all files`)** | **`70.07%`** | **`78.04%`** | **`76.13%`** |

---

## 3. Collection Status & Honest Gaps Toward 100% Target

1. **Shlok Patel (Auth + Services):** White-box and lifecycle tests in `tests/auth.test.js`, `tests/auth-lifecycle.test.js`, `tests/api.test.js`, and `tests/auth-coverage-whitebox.test.js` closed major gaps across `RequireAuth`, `LoginPage`, `SignupPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `AuthCallbackPage`, `callbackCoordinator`, `authClient`, `AuthContext`, `urlSecurity`, `services/auth.js`, `services/supabase.js`, and `services/api.js` (`88.00%–100.00%` lines).
2. **Prithviraj Nalvaya (AI Summary / Assistant) & Parth Sanghani (Dashboard):** Existing suites already contribute `62%–100%` across service logic and core dashboard/summary/assistant views; UI interaction callbacks in `TransactionExplorer.jsx` (`33.33%` funcs), `DashboardPage.jsx` (`25.00%` funcs), `AssistantPage.jsx` (`27.50%` funcs), and `ConversationHistory.jsx` (`23.08%` funcs) remain open to raise whole-frontend coverage.
3. **Shlok Thakkar (Upload & Settings):** `PR #36` (`frontend_shlokthakkar`) was still open/unmerged on `origin` at verification time and was intentionally not force-merged into `PR #25`. On `codex/frontend-person-2-auth`, `UploadPage.jsx` (`0.41%`), `SettingsPage.jsx` (`0.57%`), and `TransactionHistoryPage.jsx` (`1.04%`) are the largest uncovered files pulling down the `70.07%` aggregate.
4. **Live Environment Caveat:** All Node test runner (`node --test`) unit tests run offline using JSDOM and synthetic tokens/mocks; live Google OAuth redirect flows against deployed Supabase credentials remain outside deterministic offline unit coverage.
