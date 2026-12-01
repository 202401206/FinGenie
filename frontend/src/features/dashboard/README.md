# Person 3: Dashboards, Charts and Transaction Exploration

## Current Status

**Status:** `Stage A verified; awaiting Person 4 integration`  
**Current Milestone Scope:** Stage A repairs complete. Deterministic dashboard, KPI metric cards, balance sheet vs. bank view routing, server-paginated bank transaction exploration, multi-currency formatting, and evidence query routing are fully verified. Person 4 AI summary and conversational chat route are explicitly deferred until Person 4 supplies the reviewed `<FinancialSummary />` component.

---

## Module Overview

This directory implements the Person 3 frontend ownership for **FinGenie**, delivering:

- `/workspaces/:workspaceId/dashboard` route component (`DashboardPage.jsx`).
- Dynamic support for both **Bank Statements** (`BankDashboardView.jsx`) and **Balance Sheets** (`BalanceSheetDashboardView.jsx`).
- Deterministic analysis metrics without client-side financial recalculations or double unit scaling.
- Server-paginated transaction exploration with row-level provenance (`TransactionExplorer.jsx`).
- Verified metric visualizations and evidence query routing (`?documentId=...&sourceRow=...`).
- Mount point for Person 4 AI executive summary (`FinancialSummaryMount.jsx`), displaying honest unavailable state during Stage A.
- Offline development and test fixtures (`src/mocks/dashboard/`).

---

## Architecture Boundaries & Single-Writer Rules

- **Owned Files:** `src/features/dashboard/`, `src/mocks/dashboard/`, and `tests/dashboard_*.test.js`.
- **Backend API Contract:**
  - `GET /workspaces/{id}/analysis` -> Fetches verified Python calculation results.
  - `GET /workspaces/{id}/transactions` -> Bank statements only (returns 409 for balance sheets).
- **Teammate Integration:**
  - Integrates with Person 1's shared workspace context and route registration (`App.jsx`).
  - Honors Person 1's `useFinancialData()`: `deletionPending` suspends financial displays and mutations.
  - Integrates with Person 2's shared auth and API client.
  - Connects to Person 4's upcoming `<FinancialSummary workspaceId={workspaceId} onError={...} />` component.

---

## Stage A Deliverables & Stage B Dependency Contract

### Stage A Verified Deliverables

1. **Truthful Fallback Behavior:** No synthetic data or default fixtures in production path. Empty workspace returns `<DashboardEmptyState />`.
2. **Strict Financial Semantics:**
   - Source currency is authoritative; null/undefined currency is preserved without defaulting to INR.
   - Explicit zero values (`0`) render as `₹0.00` or `0.00`, strictly distinct from missing data (`—`).
   - Valid negative cash flows and balances preserve the negative sign (`-`).
   - Ratios are formatted as unitless decimal multipliers (e.g. `2.15`), isolated from currency axes.
   - Public balance sheet metrics use backend base currency directly with no client-side double unit scaling.
3. **Lifecycle & Cancellation:**
   - Analysis hook manages and aborts `AbortController` fetch requests on unmount or context switch.
   - Stale responses from previous workspaces/accounts are discarded.
   - Sensitive financial data from prior workspaces is cleared immediately when starting a new fetch.
   - Transaction detail drawer selection is automatically reset when switching pages or workspaces.
4. **Evidence Provenance Validation:**
   - Validates that `sourceRow` is a safe positive integer (`Number.isSafeInteger(row) && row > 0`).
   - Matches both `document_id` and `source_row` for transaction highlighting.
   - Truthfully reports if a row is outside the currently loaded page instead of miscalculating offsets.
5. **Mounted Route Integration:**
   - Minimal integration patch in `App.jsx` connects `<DashboardPage />` under `case 'dashboard'`.

### Stage B Pending Dependency Contract (Person 4)

- **Component Export:** Person 4 to supply named export `FinancialSummary` (proposed path: `features/assistant/components/FinancialSummary.jsx`).
- **Props Accepted:** `{ workspaceId, onError }`.
- **Generation Control:** Explicit user trigger owned by Person 4; no automatic requests on dashboard mount or context switch.
- **Chat Destination:** Route `/workspaces/:workspaceId/chat`, preserving active workspace context.
