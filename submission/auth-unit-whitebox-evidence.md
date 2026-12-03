# FinGenie — Authentication Unit & White-Box Testing Evidence

- **Owner:** Shlok Patel (`202401156`)
- **Repository / Branch:** `github.com/202401206/FinGenie` (`codex/frontend-person-2-auth`, PR `#25`)
- **Verified Code Commit Under Test:** `92aabb8` (`test(auth): set up frontend coverage and close auth white-box gaps`)
- **Test Files:** [`frontend/tests/auth.test.js`](../frontend/tests/auth.test.js), [`frontend/tests/auth-lifecycle.test.js`](../frontend/tests/auth-lifecycle.test.js), [`frontend/tests/api.test.js`](../frontend/tests/api.test.js), [`frontend/tests/auth-coverage-whitebox.test.js`](../frontend/tests/auth-coverage-whitebox.test.js)
- **Raw Log:** [`submission/raw/frontend_coverage_report.txt`](./raw/frontend_coverage_report.txt)

---

## 1. Execution Summary

| Command (from `frontend/`) | Result |
| :--- | :--- |
| `npm test` | **163 tests, 163 passed, 0 failed, 0 skipped, 0 cancelled** (`4.71s`) |
| `npm run coverage` | **163 passed, 0 failed**; Auth & Service modules `88.00%–100.00%` line coverage |
| `npm run lint` | `eslint . --max-warnings 0` — **0 errors, 0 warnings** |
| `npm run build` | `vite build` — **136 modules transformed (`2.32s`)** |

---

## 2. Defect Found & Retested During White-Box Testing

| Defect ID | Module | Root Cause Found | Fix Applied (`92aabb8`) | Retest Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-AUTH-WB-01** | `frontend/src/services/auth.js` | `signInWithGoogle()` checked `if (!supabase)`. Because `supabase` is exported as an ES `Proxy` wrapper around a nullable internal client, `!supabase` always evaluated to `false` even when Supabase env vars were absent, causing an unhandled property access instead of the documented configuration error. | Replaced check with `if (!isLiveSupabase \|\| !supabase?.auth)` before invoking `supabase.auth.signInWithOAuth(...)`. | `White-box: services/auth wrappers and urlSecurity edge branches` in `auth-coverage-whitebox.test.js`; `src/services/auth.js` now `100.00%` line coverage (`0` failed). |

---

## 3. White-Box & Unit Test Case Traceability Matrix

> **Note:** Unit/white-box tests run offline in Node `v26` + JSDOM (`register-loader.js`) using synthetic JWTs and injected test doubles (`setSupabaseClientForTesting`, synthetic `fetch`, and mocked Supabase clients). Pass statuses below apply strictly to deterministic white-box/unit verification; live deployed Supabase OAuth exchanges require configured staging credentials and are excluded from offline runs.

| Test ID | Requirement | Tester | Commit | Environment / URL | Input | Steps | Expected Result | Actual Result | Pass / Fail / Blocked | Evidence | Defect and Retest |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **WB-AUTH-01** | Auth hook boundary (`useAuth`) | Shlok Patel | `92aabb8` | Node JSDOM test harness (`local`) | Component calling `useAuth()` outside `AuthProvider` | Render probe component directly without wrapping `<AuthProvider>` | Throws explicit provider boundary error `"useAuth must be used within an AuthProvider"` | Threw exact expected error (`19.95ms`) | **Pass** | `tests/auth-coverage-whitebox.test.js` (`100%` lines in `useAuth.js`) | None |
| **WB-AUTH-02** | Protected route gate (`RequireAuth`) | Shlok Patel | `92aabb8` | Node JSDOM (`AuthContext`) | `status`: `initializing`, `unavailable`, `unauthenticated`, `authenticated`; `logoutNotice` | Cycle all 4 auth states and trigger `"Retry Connection"` + notice dismissal | Spinner on initializing, error+retry on unavailable, `LoginPage` fallback on unauthenticated, child rendered when authenticated | All 4 branches & actions verified (`98.80%` lines in `RequireAuth.jsx`) | **Pass** | `tests/auth-coverage-whitebox.test.js` | None |
| **WB-AUTH-03** | Forgot password & neutral recovery response | Shlok Patel | `92aabb8` | Node JSDOM (`ForgotPasswordPage`) | Blank/invalid email, Supabase unavailable error, valid synthetic email | Submit empty email, trigger client error, submit valid synthetic email | Displays validation error on blank input, neutral confirmation screen without user enumeration on success | Neutral message shown (`If an account exists for ...`) (`98.68%` lines) | **Pass** | `tests/auth-coverage-whitebox.test.js` | None |
| **WB-AUTH-04** | Reset password session & update guard | Shlok Patel | `92aabb8` | Node JSDOM (`ResetPasswordPage`) | Storage error, missing session, short/mismatched passwords, valid `NewStrongPass123!` | Mount with storage failure, no session, weak password, then valid recovery session | Surfaces recovery unavailable link when no recovery session; validates mismatch; completes password update | All recovery guards & update paths passed (`96.37%` lines) | **Pass** | `tests/auth-coverage-whitebox.test.js` | None |
| **WB-AUTH-05** | Signup, resend confirmation & OAuth error | Shlok Patel | `92aabb8` | Node JSDOM (`SignupPage`) | Empty fields, short password, already-registered error, valid signup + resend cooldown | Submit invalid inputs, submit valid signup, trigger resend confirmation | Enforces validation; shows check-your-inbox screen and handles resend errors (`96.29%` lines) | Confirmation & error paths passed cleanly | **Pass** | `tests/auth-coverage-whitebox.test.js` | None |
| **WB-AUTH-06** | Login toggle, demo entry & error surfacing | Shlok Patel | `92aabb8` | Node JSDOM (`LoginPage`) | Valid/invalid email+password, `"Show"`/`"Hide"` button, `"Explore in UI Demo Mode"` | Toggle mask button, submit bad credentials, click demo mode callback | Password `type` toggles `password`/`text`; displays error alert; triggers `onDemoMode` (`96.51%` lines) | All branches passed | **Pass** | `tests/auth-coverage-whitebox.test.js`, `tests/auth.test.js` | None |
| **WB-AUTH-07** | PKCE callback, StrictMode double-mount & offline lock | Shlok Patel | `92aabb8` | Node JSDOM (`AuthCallbackPage`, `callbackCoordinator`) | `?code=pkce_once` under `React.StrictMode`; provider `?error=access_denied`; offline locked client | Mount callback twice under StrictMode with single-use code; test error query params and PKCE offline client | Code exchanged **at most once** per code; error alert displays reason cleanly; no network calls (`98.65%` coordinator) | Single exchange enforced; error rendered cleanly | **Pass** | `tests/auth-coverage-whitebox.test.js` | None |
| **WB-AUTH-08** | Session expiry, refresh, account switch & late `/me` / `401` | Shlok Patel | `92aabb8` | Node JSDOM (`AuthContext`, `auth-lifecycle`) | Delayed `/api/me` resolving after `signOut()`, stale `401` carrying Account A token while Account B active, `USER_UPDATED`, token refresh | Trigger `signOut` before `/me` settles; fire stale Account A `401` during Account B session | Stale `/me` cannot re-authenticate signed-out session; old token `401` ignored for Account B; same-user refresh retains verification | All race & lifecycle guards passed (`90.99%` lines in `AuthContext.jsx`) | **Pass** | `tests/auth-lifecycle.test.js`, `tests/auth-coverage-whitebox.test.js` | None |
| **WB-AUTH-09** | Client URL security, Supabase config & API `401`/`Retry-After` | Shlok Patel | `92aabb8` | Node JSDOM + subprocess ESM (`supabase.js`, `api.js`, `auth.js`, `urlSecurity.js`) | `https://`, `//evil.test`, `\bad`, HTTP/numeric `Retry-After: 17`, unconfigured OAuth call | Validate redirect targets via `urlSecurity`, test unconfigured `signInWithGoogle`, test `apiRequest` header & `401` handling | Rejects open redirects and external API URLs; preserves numeric/string `Retry-After`; unconfigured `signInWithGoogle` throws explicit config error | `services/auth.js` `100.00%`, `services/api.js` `99.25%`, `urlSecurity.js` `94.78%` | **Pass** | `tests/api.test.js`, `tests/auth-coverage-whitebox.test.js` | **DEF-AUTH-WB-01** fixed & retested |
