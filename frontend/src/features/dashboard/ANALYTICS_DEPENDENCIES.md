# Dashboard Analytics Dependencies & Status Specification

**Document Owner:** Person 3 (Dashboards, Charts and Transaction Exploration)  
**Target Milestone:** Sprint 2 / Sprint 3  
**Status Date:** November 29, 2026  
**Status:** `Stage A verified; awaiting Person 4 integration`

---

## 1. Supported & Implemented Analytics

The following endpoints and metrics are fully supported, verified, and rendered deterministically:

| Document Type      | Endpoint                            | Supported Metric Keys                                                              | Unit                    | Status           |
| :----------------- | :---------------------------------- | :--------------------------------------------------------------------------------- | :---------------------- | :--------------- |
| **Bank Statement** | `GET /workspaces/{id}/analysis`     | `total_credit`, `total_debit`, `net_cash_flow`                                     | Base Currency (or null) | Stage A Verified |
| **Bank Statement** | `GET /workspaces/{id}/transactions` | Paginated transactions (`debit`, `credit`, `balance`, `source_row`, `document_id`) | Base Currency (or null) | Stage A Verified |
| **Balance Sheet**  | `GET /workspaces/{id}/analysis`     | `working_capital`, `balance_difference`, `current_ratio`                           | Base Currency / Ratio   | Stage A Verified |

---

## 2. Person 4 AI Summary Integration Contract (Stage B)

In accordance with single-writer boundaries, Person 3 provides the dashboard mount container (`FinancialSummaryMount.jsx`), but does NOT fabricate AI summary text, mock completion claims, or call assistant APIs directly.

### Integration Contract:

- **Expected Export:** `FinancialSummary` from `features/assistant/components/FinancialSummary.jsx` (or agreed path).
- **Accepted Props:** `{ workspaceId, onError }`.
- **Generation Lifecycle:**
  - Zero requests on initial dashboard load or tab mount.
  - Generation occurs strictly upon explicit user click.
  - Stale responses are dropped on workspace switch or user logout.
  - Pending deletion suspends AI generation and clears previous summary text.
- **Error Handling:** Isolated within the summary panel; network/rate-limit/validation failures do not crash deterministic KPI cards or the transaction ledger.

---

## 3. Pending Backend Analytics & Architecture Dependencies

In accordance with Person 3 architectural requirements, the frontend **does not fabricate** client-side calculations or mock time-series for unsupported analytics. The following capabilities are pending backend implementation:

### 3.1 Category Spending Classifications

- **Current State:** Backend parsers extract description strings (e.g. `UPI/Swiggy`, `TCS Salary`), but do not yet expose standardized category taxonomy.
- **Backend Requirement:** An endpoint or enrichment in `GET /workspaces/{id}/analysis` returning `categories: [{ id, name, total_debit, percentage }]`.
- **Frontend Readiness:** `DashboardPage` avoids inventing synthetic pie charts; category metrics will render once backend taxonomy endpoints are mounted.

### 3.2 Projections & Cash Flow Forecasts

- **Current State:** `GET /workspaces/{id}/projections` is proposed in architecture docs but has no mounted route in the FastAPI backend router (`app/api/router.py`).
- **Backend Requirement:** Deterministic projection engine requiring minimum 3 months of historical statements, returning projected monthly points, method, and confidence intervals.
- **Frontend Policy:** Strict refusal to invent client-side projections. No forecast is rendered until the backend route is published and peer-reviewed.

### 3.3 Opening / Closing Balances & Variance Flags

- **Current State:** Backend analysis functions exist in `bank_kpis.py`, but are optional in public analysis response envelopes.
- **Frontend Handling:** `MetricCard` gracefully displays these cards if returned in `metrics[]` without crashing on unknown keys.
