# FinGenie — Frontend Aggregate Code Coverage Report

- **Owner / Compiler:** Shlok Patel (`202401156`)
- **Repository / Branch:** `github.com/202401206/FinGenie` (`codex/frontend-person-2-auth`, synced with `origin/main` `01348d7`)
- **Verified Code Commit Under Test:** `cacfb5d` (`chore(auth): merge origin/main (01348d7) and verify integrated auth and coverage suite`)
- **Role / Scope:** Frontend Code Coverage Aggregate + Authentication, `AccountControls` & Client Service Ownership
- **Raw Output Evidence:**
  - Node Unit / White-Box V8 Report: [`submission/raw/frontend_coverage_report.txt`](./raw/frontend_coverage_report.txt)
  - Vitest Component / Integration V8 Report: [`submission/raw/frontend_component_coverage_report.txt`](./raw/frontend_component_coverage_report.txt)
  - Shlok Thakkar Feature Component Summary (merged from `origin/main`): [`submission/shlok-thakkar/frontend-component-coverage.md`](./shlok-thakkar/frontend-component-coverage.md)

---

## 1. Execution Summary & Coverage Instrumentation

Following the `origin/main` integration merge (`01348d7`, `PR #45`), the frontend runs two complementary test harnesses across **285 automated tests (`0` failures, `0` skipped)**:

| Check | Command (from `frontend/`) | Exact Result (`cacfb5d`) |
| :--- | :--- | :--- |
| Static Integration Check | `npm run integration:check` | **9 / 9 entries `PRESENT`** |
| Node Unit & White-Box Suite | `npm run test:unit` (`node --test tests/*.test.js`) | **165 tests, 165 passed, 0 failed, 0 skipped** across 15 `.test.js` files (`4.97s`) |
| Vitest Component Suite | `npm run test:components` (`vitest run`, `NODE_OPTIONS="--no-experimental-webstorage"` on Node `v26.13.1`) | **13 test files passed, 120 tests passed, 0 failed** |
| Combined Suite (`npm test`) | `npm run test:unit && npm run test:components` | **285 tests passed, 0 failed, 0 skipped** |
| Node Unit V8 Coverage | `npm run coverage` | **`70.57%` line, `79.99%` branch, `75.22%` function** (`all files`) |
| Vitest V8 Coverage | `npx vitest run --coverage ...` (`src/**/*.{js,jsx}` excluding `src/**/*.test.*`, `src/test/**`, `src/mocks/**`) | **`52.08%` stmts, `50.33%` branch, `59.75%` function, `53.18%` line** (`All files`) |
| ESLint | `npm run lint` (`eslint . --max-warnings 0`) | **0 errors, 0 warnings** |
| Production Build | `npm run build` (`vite build`) | **178 modules transformed, built in `6.29s`** |

> **Honest Target Assessment:** The course target is **100%**, and selected-module coverage is not treated as whole-frontend coverage. Because Node unit/white-box tests (`tests/*.test.js`) and Vitest component/integration tests (`src/**/*.test.jsx`) execute under separate test runners, each runner only hits the modules exercised by its suite (resulting in `70.57%` lines under Node and `53.18%` lines under Vitest individually). Even across both harnesses combined, genuine gaps remain toward 100%—notably `TransactionHistoryPage.jsx` (`47.82%` lines), `TransactionDetailDrawer.jsx` (`33.33%` lines), `DashboardStates.jsx` (`46.90%` lines), interactive callbacks in `AssistantPage.jsx` / `DashboardPage.jsx`, and `src/main.jsx` (`0%`).

---

## 2. Per-File Consolidated Coverage Breakdown (By Owner Module Group)

Each row cites the verified measurement from the harness that exercises that module, plus its measurement from the companion harness raw log.

### 2.1 Authentication, Session Boundaries, `AccountControls` & Client Services (Shlok Patel)

| File | Node Unit (Line / Branch / Func) | Vitest (Stmt / Branch / Func / Line) | Notes |
| :--- | ---: | ---: | :--- |
| `src/services/auth.js` | `100.00% / 83.33% / 100.00%` | `0% / 0% / 0% / 0%` | Preserved `signInWithGoogle()` `Proxy` guard fix (**DEF-AUTH-WB-01**) |
| `src/services/api.js` | `99.24% / 97.22% / 100.00%` | `47.79% / 43.05% / 36.36% / 48.85%` | `apiRequest`, `apiRequestWithResponse`, `Retry-After`, `401` guard |
| `src/services/supabase.js` | `94.44% / 73.08% / 100.00%` | `51.72% / 46.66% / 71.42% / 53.70%` | Env validation & token helpers |
| `src/features/settings/AccountControls.jsx` | `0.00% / 100.00% / 0.00%` | `96.61% / 88.33% / 100.00% / 100.00%` | Closed via `src/app/authIntegration.test.jsx` (`94.33%` -> `100.00%` lines) |
| `src/app/AuthBoundary.jsx` | `74.04% / 79.31% / 40.00%` | `84.37% / 91.17% / 70.00% / 84.37%` | Route guard & auth entry transitions (`authIntegration.test.jsx`) |
| `src/app/authAdapter.js` | `64.71% / 66.67% / 100.00%` | `100.00% / 80.00% / 100.00% / 100.00%` | Shared `useAppAuth` status adapter |
| `src/hooks/useAuth.js` | `100.00% / 100.00% / 100.00%` | `0% / 0% / 0% / 0%` | Root auth hook re-export |
| `src/features/auth/hooks/useAuth.js` | `100.00% / 100.00% / 100.00%` | `75.00% / 50.00% / 100.00% / 75.00%` | Includes missing-`AuthProvider` throw check |
| `src/features/auth/index.js` | `100.00% / 100.00% / 100.00%` | `0% / 0% / 0% / 0%` | Feature barrel |
| `src/features/auth/context/authContextDefinition.js` | `100.00% / 100.00% / 100.00%` | `100.00% / 100.00% / 100.00% / 100.00%` | Context definition |
| `src/features/auth/components/RequireAuth.jsx` | `98.19% / 84.62% / 100.00%` | `0% / 0% / 0% / 0%` | Initializing, unavailable+retry, unauthenticated, authenticated |
| `src/features/auth/pages/ForgotPasswordPage.jsx` | `98.03% / 94.44% / 100.00%` | `0% / 0% / 0% / 0%` | Neutral password recovery screen |
| `src/features/auth/pages/callbackCoordinator.js` | `98.65% / 88.89% / 90.00%` | `6.89% / 0% / 0% / 7.69%` | Single-exchange PKCE coordinator |
| `src/features/auth/services/authClient.js` | `98.62% / 77.63% / 91.67%` | `0% / 0% / 0% / 0%` | Timeout, abort & session client |
| `src/features/auth/pages/LoginPage.jsx` | `96.51% / 86.49% / 100.00%` | `0% / 0% / 0% / 0%` | Sign-in form, password mask, validation |
| `src/features/auth/pages/ResetPasswordPage.jsx` | `95.97% / 94.74% / 88.89%` | `0% / 0% / 0% / 0%` | Recovery session & password update |
| `src/features/auth/pages/SignupPage.jsx` | `96.29% / 87.69% / 91.67%` | `0% / 0% / 0% / 0%` | Registration & resend verification |
| `src/features/auth/utils/urlSecurity.js` | `94.78% / 87.80% / 100.00%` | `68.42% / 70.45% / 100.00% / 67.56%` | Open-redirect & path sanitization |
| `src/features/auth/context/AuthContext.jsx` | `90.99% / 85.71% / 93.33%` | `0% / 0% / 0% / 0%` | Session lifecycle, `USER_UPDATED`, `401` token matching |
| `src/features/auth/pages/AuthCallbackPage.jsx` | `88.00% / 81.82% / 100.00%` | `0% / 0% / 0% / 0%` | Provider errors & StrictMode guard |
| `src/features/auth/LoginPage.jsx` | `87.50% / 100.00% / 100.00%` | `0% / 100% / 0% / 0%` | Re-export shim |
| `src/context/AuthContext.jsx` | `40.00% / 100.00% / 100.00%` | `0% / 0% / 0% / 0%` | Legacy root re-export shim |
| `src/features/auth/SignUpPage.jsx` | `25.00% / 100.00% / 0.00%` | `0% / 100% / 0% / 0%` | Legacy re-export shim (`SignupPage.jsx` is canonical) |

### 2.2 Upload, Documents, Settings & App Shell / State (Shlok Thakkar + Release Integration, `PR #45`)

| File | Vitest (Stmt / Branch / Func / Line) | Node Unit (Line / Branch / Func) |
| :--- | ---: | ---: |
| `src/App.jsx` | `100.00% / 70.00% / 100.00% / 100.00%` | `70.59% / 85.71% / 75.00%` |
| `src/main.jsx` | `0% / 0% / 100% / 0%` | — |
| `src/app/WorkspaceFeature.jsx` | `90.00% / 90.00% / 100.00% / 90.00%` | `71.43% / 71.43% / 100.00%` |
| `src/app/WorkspacePages.jsx` | `69.23% / 50.00% / 57.14% / 69.23%` | `34.15% / 66.67% / 25.00%` |
| `src/app/confirmedRequest.js` | `100.00% / 92.85% / 100.00% / 100.00%` | `14.29% / 100.00% / 0.00%` |
| `src/app/routeRegistry.jsx` | `100.00% / 50.00% / 100.00% / 100.00%` | `25.93% / 66.67% / 100.00%` |
| `src/features/documents/DocumentDetail.jsx` | `100.00% / 100.00% / 100.00% / 100.00%` | `0.00%` |
| `src/features/documents/DocumentsPage.jsx` | `100.00% / 93.33% / 100.00% / 100.00%` | `1.02%` |
| `src/features/documents/documentService.js` | `100.00% / 100.00% / 100.00% / 100.00%` | `94.29% / 28.57% / 100.00%` |
| `src/features/settings/DeletionPanel.jsx` | `100.00% / 100.00% / 100.00% / 100.00%` | `0.00%` |
| `src/features/settings/SettingsPage.jsx` | `100.00% / 100.00% / 100.00% / 100.00%` | `0.00%` |
| `src/features/settings/deletionService.js` | `100.00% / 100.00% / 100.00% / 100.00%` | `23.08%` |
| `src/features/settings/deletionStorage.js` | `100.00% / 100.00% / 100.00% / 100.00%` | `34.78%` |
| `src/features/settings/settingsService.js` | `100.00% / 100.00% / 100.00% / 100.00%` | `60.53% / 60.00% / 66.67%` |
| `src/features/upload/RecoveryPanel.jsx` | `91.04% / 88.76% / 84.61% / 91.80%` | `0.00%` |
| `src/features/upload/UploadPage.jsx` | `86.81% / 82.85% / 80.00% / 90.36%` | `0.00%` |
| `src/features/upload/recoveryService.js` | `96.29% / 94.59% / 100.00% / 96.29%` | `10.39%` |
| `src/features/upload/uploadService.js` | `100.00% / 100.00% / 100.00% / 100.00%` | `29.63%` |
| `src/features/demo/DemoPage.jsx` | `78.57% / 50.00% / 50.00% / 78.57%` | `0.00%` |
| `src/state/AppProviders.jsx` | `100.00% / 100.00% / 100.00% / 100.00%` | `77.27% / 100.00% / 100.00%` |
| `src/state/FinancialProvider.jsx` | `92.37% / 81.66% / 100.00% / 92.85%` | `34.26% / 66.67% / 50.00%` |
| `src/state/PreferencesProvider.jsx` | `96.22% / 85.29% / 100.00% / 98.00%` | `59.81% / 41.18% / 75.00%` |
| `src/state/WorkspaceExperienceProvider.jsx` | `71.42% / 75.00% / 66.66% / 71.42%` | `67.63% / 66.67% / 50.00%` |
| `src/state/WorkspaceExperienceContext.js` | `80.00% / 50.00% / 100.00% / 100.00%` | `100.00% / 66.67% / 100.00%` |
| `src/state/WorkspaceProvider.jsx` | `100.00% / 79.16% / 100.00% / 100.00%` | `82.89% / 61.54% / 75.00%` |
| `src/state/contexts.js` | `90.00% / 50.00% / 100.00% / 100.00%` | `92.86% / 80.00% / 75.00%` |
| `src/state/useOwnedRead.js` | `100.00% / 94.73% / 100.00% / 100.00%` | `100.00% / 100.00% / 85.71%` |
| `src/components/evidence/SourceReferences.jsx` | `100.00% / 76.08% / 100.00% / 100.00%` | — |
| `src/components/layout/AppLayout.jsx` | `87.87% / 73.33% / 85.71% / 89.28%` | `60.56% / 35.71% / 66.67%` |
| `src/components/layout/FinancialOutlet.jsx` | `100.00% / 100.00% / 100.00% / 100.00%` | `71.43% / 50.00% / 100.00%` |
| `src/components/layout/Sidebar.jsx` | `92.30% / 91.89% / 85.71% / 92.30%` | `82.00% / 75.00% / 71.43%` |
| `src/components/layout/WorkspaceSelector.jsx` | `83.33% / 100.00% / 75.00% / 83.33%` | `88.24% / 80.00% / 25.00%` |
| `src/components/ui/Dialog.jsx` | `81.81% / 100.00% / 75.00% / 81.81%` | `0.00%` |
| `src/components/ui/Notice.jsx` | `100.00% / 87.50% / 100.00% / 100.00%` | `70.00% / 50.00% / 100.00%` |

### 2.3 Dashboard (Parth Sanghani), AI Summary & Assistant (Prithviraj Nalvaya), Transactions & Utils

| File | Node Unit (Line / Branch / Func) | Vitest (Stmt / Branch / Func / Line) |
| :--- | ---: | ---: |
| `src/features/dashboard/components/FinancialMetricsChart.jsx` | `96.82% / 90.59% / 100.00%` | `62.85% / 29.28% / 57.14% / 64.28%` |
| `src/features/dashboard/components/BankDashboardView.jsx` | `96.39% / 90.91% / 100.00%` | `92.30% / 95.45% / 100.00% / 100.00%` |
| `src/features/dashboard/dashboardService.js` | `96.23% / 88.24% / 100.00%` | `64.70% / 66.66% / 100.00% / 78.57%` |
| `src/features/dashboard/components/ReliabilityBanner.jsx` | `93.44% / 91.67% / 50.00%` | `87.50% / 71.42% / 50.00% / 87.50%` |
| `src/features/dashboard/components/BalanceSheetDashboardView.jsx` | `84.29% / 80.00% / 100.00%` | `0% / 0% / 0% / 0%` |
| `src/features/dashboard/components/EvidenceFocusBanner.jsx` | `76.71% / 76.92% / 100.00%` | `0% / 0% / 0% / 0%` |
| `src/features/dashboard/DashboardPage.jsx` | `73.40% / 86.21% / 25.00%` | `44.82% / 62.87% / 25.00% / 44.82%` |
| `src/features/dashboard/useDashboardAnalysis.js` | `68.33% / 45.45% / 100.00%` | `62.96% / 40.62% / 100.00% / 66.66%` |
| `src/features/dashboard/components/TransactionExplorer.jsx` | `65.15% / 58.62% / 33.33%` | `55.55% / 43.01% / 33.33% / 53.84%` |
| `src/features/dashboard/components/MetricCard.jsx` | `60.95% / 47.37% / 33.33%` | `63.15% / 55.93% / 33.33% / 70.58%` |
| `src/features/dashboard/components/FinancialSummaryMount.jsx` | `48.18% / 50.00% / 50.00%` | `66.66% / 31.81% / 50.00% / 66.66%` |
| `src/features/dashboard/components/DashboardStates.jsx` | `46.90% / 80.00% / 75.00%` | `7.14% / 5.00% / 25.00% / 7.14%` |
| `src/features/assistant/catalog.js` | `100.00% / 94.12% / 100.00%` | `94.73% / 72.72% / 100.00% / 100.00%` |
| `src/features/assistant/conversation.js` | `100.00% / 91.67% / 100.00%` | `45.37% / 28.20% / 52.77% / 53.40%` |
| `src/features/assistant/useAssistantConversation.js` | `100.00% / 100.00% / 100.00%` | `100.00% / 100.00% / 100.00% / 100.00%` |
| `src/features/assistant/chatService.js` | `99.24% / 83.67% / 87.50%` | `30.76% / 31.57% / 75.00% / 34.37%` |
| `src/features/assistant/demoChat.js` | `99.14% / 91.30% / 100.00%` | `12.12% / 0% / 0% / 13.33%` |
| `src/features/assistant/AssistantTurn.jsx` | `84.88% / 66.00% / 91.67%` | `67.44% / 60.81% / 83.33% / 69.04%` |
| `src/features/assistant/AssistantPage.jsx` | `68.27% / 62.50% / 27.50%` | `53.33% / 53.59% / 53.33% / 55.94%` |
| `src/features/assistant/ConversationHistory.jsx` | `62.34% / 61.54% / 23.08%` | `2.56% / 3.12% / 7.69% / 2.70%` |
| `src/features/assistant/AssistantIcon.jsx` | `42.55% / 100.00% / 100.00%` | `100.00% / 100.00% / 100.00% / 100.00%` |
| `src/features/summary/summaryMock.js` | `100.00% / 100.00% / 100.00%` | `100.00% / 100.00% / 100.00% / 100.00%` |
| `src/features/summary/reportInsights.js` | `98.86% / 62.61% / 100.00%` | `68.46% / 47.25% / 86.48% / 69.10%` |
| `src/features/summary/AISummaryPage.jsx` | `87.10% / 76.82% / 81.58%` | `79.00% / 71.29% / 81.57% / 81.72%` |
| `src/features/summary/summaryService.js` | `80.75% / 76.25% / 100.00%` | `64.10% / 57.44% / 89.47% / 64.28%` |
| `src/features/summary/useFinancialSummary.js` | `58.11% / 86.96% / 58.33%` | `71.66% / 71.05% / 70.58% / 74.07%` |
| `src/utils/transactionAdapter.js` | `100.00% / 94.12% / 100.00%` | `91.66% / 59.25% / 100.00% / 100.00%` |
| `src/utils/formatters.js` | `94.52% / 92.68% / 100.00%` | `69.76% / 62.50% / 100.00% / 76.92%` |
| `src/features/transactions/TransactionDetailDrawer.jsx` | `2.08%` | `50.00% / 22.22% / 100.00% / 33.33%` |
| `src/features/transactions/TransactionHistoryPage.jsx` | `1.04%` | `44.00% / 44.44% / 22.22% / 47.82%` |

---

## 3. Environment & Honest Gaps Summary

1. **Node v26 Compatibility Note:** Under Node `v26.13.1`, Vitest component tests require `NODE_OPTIONS="--no-experimental-webstorage"` so Node's experimental incomplete `localStorage` flag does not shadow `jsdom`'s `localStorage` (`285/285` tests pass cleanly once set; Node 22 CI does not emit this flag).
2. **Genuine Remaining Module Gaps Toward 100%:** `TransactionHistoryPage.jsx` (`47.82%` lines), `TransactionDetailDrawer.jsx` (`33.33%` lines), `DashboardStates.jsx` (`46.90%` lines), `WorkspacePages.jsx` (`69.23%`), legacy stub `Button.jsx`/`TopNav.jsx` (`0%`), interactive handlers in `AssistantPage.jsx` (`68.27%`), `DashboardPage.jsx` (`73.40%`), and `src/main.jsx` (`0%`).
3. **Live Environment Boundaries:** Automated Node & Vitest suites use `jsdom` and synthetic JWTs/fetch doubles; live Supabase Google OAuth redirects and live backend API end-to-end flows are outside deterministic offline unit coverage.
