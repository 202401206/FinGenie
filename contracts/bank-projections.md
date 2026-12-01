# Bank Statement Balance Projections & Cash Runway Contract

Specification for FinGenie Sprint 3 deterministic bank statement projections and cash runway analysis. This document defines the pure calculation module interface, full-calendar-month eligibility rules, arithmetic and rounding formulas, net-burn runway logic, canonical source evidence, and limitations.

---

## 1. Internal Interface & Architecture

The projection calculator is implemented as a pure Python module owned by Dhaval:
- **Module:** `backend/app/analysis/projections.py`
- **Primary Function:** `build_bank_projections(statement_data: dict[str, Any], months: int = 3) -> dict[str, Any]`
- **Dependency Invariant:** Pure calculation only — zero database, HTTP, FastAPI, Supabase, environment-secret, or LLM dependencies.
- **Data Invariant:** Pure functions do not mutate `statement_data`. Stored money amounts and eligibility checks remain exact `Decimal` / integer numbers.

### Function Signature

```python
from app.analysis.projections import ProjectionUnavailable, build_bank_projections

result = build_bank_projections(statement_data, months=3)
```

- `statement_data`: Validated bank statement dictionary obtained from `ParsedBankStatement.model_dump(mode="python")`. Contains exact `Decimal`/`int` amounts, `date` objects, and source metadata.
- `months`: Integer forecast horizon between `1` and `6` (default: `3`). Non-integer types (including `bool`) or values outside `[1, 6]` raise `ValueError`.

### Return Dictionary Specification

| Field | Type | Description |
| :--- | :--- | :--- |
| `currency` | `str` | Declared 3-letter statement currency code (e.g. `"INR"`). |
| `method` | `str` | Fixed identifier: `"monthly_average_net_flow"`. |
| `calculation_id` | `str` | Canonical calculation identifier: `"bank.balance_projection.v1"`. |
| `history_months` | `int` | Number of complete historical calendar months used (`3`). |
| `history_start` | `datetime.date` | Start date of the 3-month calculation window (1st day of month). |
| `history_end` | `datetime.date` | End date of the 3-month calculation window (last day of month). |
| `baseline_month` | `str` | `YYYY-MM` of the statement ending month. |
| `points` | `list[dict]` | Forecast points: `{"month": "YYYY-MM", "expected_balance": Decimal}`. |
| `runway` | `dict` | Cash runway envelope (see Section 4). |
| `assumptions` | `list[str]` | Plain statements of calculation assumptions and limitations. |
| `source_refs` | `list[dict]` | Traceability references (`document_id`, `sheet_name`, `source_rows`, `field_paths`). |

### Domain Exception: `ProjectionUnavailable`

When projections cannot be prepared or calculated, `ProjectionUnavailable` is raised:

```python
class ProjectionUnavailable(Exception):
    code: str      # Stable machine-readable code
    message: str   # Safe predefined message without raw user or provider content
```

- **`code="insufficient_history"`** (mapped to HTTP 409):
  - Declared statement period is missing or partial.
  - Coverage is fewer than three complete calendar months.
- **`code="projection_not_ready"`** (mapped to HTTP 409):
  - Missing or blank currency code.
  - Missing opening or closing balance.
  - Transactions dated outside declared period boundaries.
  - Inconsistent running balances or duplicate source rows.
  - Statement reconciliation failure (`opening + credit - debit != closing`).
  - Floating point numbers, booleans, or non-finite values at the calculation boundary.

---

## 2. Eligibility & History Validation Rules

1. **Single Bank Statement:** Projections apply strictly to one owned, parsed bank statement (CSV or XLSX). Balance sheets and multi-file workspaces remain unsupported.
2. **Full Calendar Month Boundaries:**
   - `period_start` must be the first day of a month (`period_start.day == 1`).
   - `period_end` must be the last calendar day of a month (`period_end.day == calendar.monthrange(year, month)[1]`).
   - Partial boundary months (e.g., starting mid-month or ending before the calendar month completes) are rejected with `insufficient_history` rather than guessing coverage.
3. **Why Transaction Presence Alone is Insufficient:**
   - Isolated transaction dates do not prove continuous activity or reliable average net flow.
   - Explicit period boundaries certify that the account was active and monitored throughout the entire window.
4. **Three-Month History Selection:**
   - The statement must cover at least 3 consecutive complete calendar months.
   - The calculation window selects the **latest three complete calendar months** ending at `period_end`.
5. **Covered Inactive Months:**
   - A calendar month explicitly covered by the statement that contains zero transactions contributes `0` credit and `0` debit. It does not cause an error.
6. **Chronological Running Balance Consistency:**
   - Running balances are validated across unique daily transitions: `balance - credit + debit == previous_balance`.
   - Broken transitions, ambiguous same-day orderings, or duplicate source rows raise `projection_not_ready`.
7. **Reconciliation Reuse:**
   - Reuses `calculate_balance_reconciliation()` from `app.analysis.bank_kpis`. Unreconciled or unreliable statements are rejected.
8. **Unresolved Transaction Rows:**
   - Rows retained under `insufficient_columns_for_transaction` or `invalid_or_missing_date` prevent complete projection history and raise `projection_not_ready`, following the existing bank dashboard coverage policy.
   - A nonnumeric `note`/`notice` label and nonnumeric value remain supported. Numeric notices and other ambiguous rows are not silently treated as zero activity.
   - Uploads and stored `unmapped` evidence remain intact; the derived projection is withheld rather than deleting unknown content.

---

## 3. Arithmetic, Precision, and Month Labels

### Formula

Over the selected 3-month window:
- $C$ = Total credits in the 3-month window
- $D$ = Total debits in the 3-month window
- Net monthly flow: $N = \frac{C - D}{3}$

For forecast month $k \in \{1..\text{months}\}$:
$$\text{expected\_balance}_k = \frac{\text{closing\_balance} \times 3 + k \times (C - D)}{3}$$

### Direct Computation vs Rounding Drift

- Each forecast point is calculated **directly** using integer multiplication and exact Decimal division.
- We do not repeatedly add a rounded monthly average, avoiding cumulative rounding drift across multi-month forecasts.
- Output balances are rounded to `0.01` base-currency units using `ROUND_HALF_UP` only at the output boundary.
- Both public entry points use an isolated Decimal context sized from the whole/fractional places of all exact input amounts, with carry and working digits. It covers history verification, reconciliation, sums, forecasts and runway; large amounts and small cancelling flows are preserved before final rounding.
- The caller's precision, rounding, traps and flags are unchanged on success or failure. Financial output does not depend on a caller's low-precision context.
- **Negative Balances Preserved:** Negative expected balances are preserved as negative numbers and are never clamped to zero.

### Month Labels

Points represent consecutive calendar months following the statement baseline month:
- Computed via calendar arithmetic: `(year * 12 + month - 1 + k)`.
- Handles year rollovers smoothly (e.g. November 2025 statement produces `2025-12`, `2026-01`, `2026-02`).

---

## 4. Cash Runway Specification

Cash runway measures remaining operational life based on **net cash burn**, not gross spending.

### Calculation Cases

```python
net_flow = C - D  # Net cash flow over 3 months
```

1. **Non-Positive Closing Balance ($\text{closing\_balance} \le 0$):**
   - Runway is exhausted immediately.
   - `status = "available"`, `value = Decimal("0.00")`, `reason = None`.
2. **Positive Closing Balance with Flat or Growing Cash Flow ($\text{closing\_balance} > 0$ and $\text{net\_flow} \ge 0$):**
   - The account is cash-flow positive or break-even; it is not depleting.
   - `status = "unavailable"`, `value = None`, `reason = "not_depleting"`.
   - Infinite runway or arbitrary numbers are never returned.
3. **Positive Closing Balance with Net Burn ($\text{closing\_balance} > 0$ and $\text{net\_flow} < 0$):**
   - Monthly net burn is $B = \frac{-(C - D)}{3} > 0$.
   - Exact runway:
     $$\text{runway} = \frac{\text{closing\_balance}}{B} = \frac{\text{closing\_balance} \times 3}{-(C - D)}$$
   - Rounded to 2 decimal places with `ROUND_HALF_UP`.
   - `status = "available"`, `value = rounded_runway`, `reason = None`.

### Runway Envelope Schema

```json
{
  "value": 3.00,
  "unit": "months",
  "status": "available",
  "reason": null,
  "calculation_id": "bank.cash_runway.v1",
  "source_refs": [...]
}
```

---

## 5. Worked Synthetic Example

The following standard reference case is verified by automated unit tests:

| Month | Credits ($C$) | Debits ($D$) | Net ($C - D$) |
| :--- | :--- | :--- | :--- |
| **2026-01** | 10,000 | 13,000 | -3,000 |
| **2026-02** | 12,000 | 15,000 | -3,000 |
| **2026-03** | 11,000 | 14,000 | -3,000 |
| **Total** | **33,000** | **42,000** | **-9,000** |

- **Opening Balance (2026-01-01):** 18,000
- **Closing Balance (2026-03-31):** 9,000
- **Reconciliation:** $18,000 + 33,000 - 42,000 = 9,000$ (discrepancy = 0)
- **Average Monthly Net Flow:** $\frac{-9,000}{3} = -3,000$

### Results (months = 3)

- **Baseline Month:** `2026-03`
- **Projection Points:**
  - `2026-04`: $9,000 + 1 \times (-3,000) = 6,000.00$
  - `2026-05`: $9,000 + 2 \times (-3,000) = 3,000.00$
  - `2026-06`: $9,000 + 3 \times (-3,000) = 0.00$
- **Cash Runway:** $\frac{9,000}{3,000} = 3.00$ months (`available`)

---

## 6. Source Evidence & Traceability

Every projection response carries canonical `source_refs`:
- `document_id`: UUID string of the parsed document.
- `sheet_name`: `None` for CSV uploads; worksheet title string (e.g. `"Corporate Checking"`) for XLSX uploads.
- `source_rows`: Sorted, deduplicated list of 1-based original CSV logical records or XLSX worksheet rows, including preamble and header:
  - Closing balance source row (from `source_locations.closing_balance`).
  - Period start / end metadata rows (if declared in preambles).
  - Original source rows for all transactions contributing to the 3-month window. A multiline quoted CSV record counts once, rather than once per physical text line; XLSX uses physical worksheet rows.
- `field_paths`: Canonical path references:
  - `["period_start", "period_end", "closing_balance"]`
  - Contributing transaction paths: `f"transactions[{original_index}].credit"`, `f"transactions[{original_index}].debit"`.

---

## 7. Assumptions and Limitations

1. **Unchanged Net Cash Flow:** Projections assume net cash flow remains equal to the historical 3-month average.
2. **Three-Month Window Only:** Projections are strictly anchored to the latest 3 complete calendar months.
3. **No External Adjustments:** No predictions for seasonality, macroeconomics, interest, inflation, or foreign exchange.
4. **Deterministic Estimates:** Projections are mathematical calculations and do not constitute professional financial advice or guaranteed future balances.
5. **Unsupported Scope (V1):**
   - Single balance sheet forecasts (balance sheets remain unsupported).
   - Multi-file statement merging.
   - Statements with partial boundary months or fewer than 3 complete calendar months.

---

## 8. Verification & Review State

- **Unit Test Suite:** `backend/tests/analysis/test_projections.py` (76 passing tests).
- **Integration Pipeline Suite:** `backend/tests/integration/test_bank_projection_pipeline.py` (real CSV & XLSX parsers, multiline records, save boundary, reader).
- **Linter & Formatter:** Zero errors via `ruff check .` and `ruff format --check .`.
- **Review Status:** Published for AI + Analysis (calculator review) and Frontend (units & assumptions review) under PR with base `feature/backend-sprint-3`.
