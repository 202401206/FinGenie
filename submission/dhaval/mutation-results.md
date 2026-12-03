# FinGenie — Dhaval Selected-Mutation Testing Results

**Owner / Tester:** Dhaval Popat  
**Compiled For:** S Srujan (Consolidated Mutation Testing Report)  
**Source Revision:** `c4bf630e65bfe2b58b351d3cdfaa1b95bfd596f9` (+ regression test updates)  
**Environment:** Windows 11, Python 3.14.5 (`PYTHONDONTWRITEBYTECODE=1`, `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1`, disposable temp directory copies)  
**Scope:** 16 explicitly selected first-order mutants across `backend/app/analysis/projections.py` (`PR01..PR08`), `backend/app/parsers/bank_statement/csv_parser.py` (`BP01..BP04`), and `backend/app/parsers/balance_sheet/csv_parser.py` (`BSP01..BSP04`). Executed against `tests/parsers`, `tests/analysis/test_projections.py`, `tests/integration/test_bank_projection_pipeline.py`, and `tests/integration/test_sample_fixtures_verification.py`. No exhaustive mutation claim beyond these 16 selected faults is made.

---

## 1. Summary Table

| Campaign Stage | Baseline Status | Mutants Evaluated | Killed | Survived | Invalid | Timed Out | Mutation Score |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Before fixing survivors** | Passed (`0` failures) | 16 | 12 | 4 (`PR05`, `BP02`, `BP04`, `BSP03`) | 0 | 0 | **75.0%** |
| **After adding 4 boundary tests** | Passed (`0` failures) | 16 | **16** | **0** | 0 | 0 | **100.0%** |

Raw JSON evidence:
- [evidence/mutation-results-before-fix.json](evidence/mutation-results-before-fix.json)
- [evidence/mutation-results-after-fix.json](evidence/mutation-results-after-fix.json)

---

## 2. Mutant-by-Mutant Outcomes (After Fix)

| Mutant ID | Operator | Target File | Original Expression | Mutated Expression | Before Fix | After Fix | Failed Tests (Sample) |
| :--- | :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| `PR01` | ROR | `analysis/projections.py` | `total_full_months < 3` | `total_full_months < 4` | Killed | **Killed (75)** | `test_exactly_three_full_months_is_eligible` |
| `PR02` | ROR | `analysis/projections.py` | `months < 1 or months > 6` | `months < 1 or months > 7` | Killed | **Killed (1)** | `test_invalid_months_parameter_raises_value_error[7]` |
| `PR03` | AOR | `analysis/projections.py` | `window_net_flow = window_credit - window_debit` | `window_net_flow = window_credit + window_debit` | Killed | **Killed (15)** | `test_worked_synthetic_case` |
| `PR04` | AOR | `analysis/projections.py` | `prev_b = tx["balance"] - tx["credit"] + tx["debit"]` | `prev_b = tx["balance"] + tx["credit"] + tx["debit"]` | Killed | **Killed (25)** | `test_exactly_three_full_months_is_eligible` |
| `PR05` | ROR | `analysis/projections.py` | `if closing_balance <= Decimal("0"):` | `if closing_balance < Decimal("0"):` | **Survived** | **Killed (1)** | `test_zero_closing_balance_with_positive_net_flow_has_zero_runway` |
| `PR06` | ROR | `analysis/projections.py` | `if window_net_flow >= Decimal("0"):` | `if window_net_flow > Decimal("0"):` | Killed | **Killed (2)** | `test_zero_net_flow_runway_not_depleting` |
| `PR07` | AOR | `analysis/projections.py` | `exact_runway = (closing_balance * Decimal("3")) / net_burn` | `exact_runway = (closing_balance * Decimal("2")) / net_burn` | Killed | **Killed (7)** | `test_worked_synthetic_case` |
| `PR08` | ROR | `analysis/projections.py` | `if period_start.day != 1:` | `if period_start.day != 2:` | Killed | **Killed (82)** | `test_partial_or_invalid_boundaries_insufficient_history` |
| `BP01` | ROR | `parsers/bank_statement/csv_parser.py` | `if len(transactions) > MAX_TRANSACTION_ROWS:` | `if len(transactions) > MAX_TRANSACTION_ROWS + 1:` | Killed | **Killed (1)** | `test_max_transactions_exceeded` |
| `BP02` | ROR | `parsers/bank_statement/csv_parser.py` | `if not allow_negative and amount < 0:` | `if not allow_negative and amount < -1:` | **Survived** | **Killed (2)** | `test_negative_debit_or_credit_magnitude_rejected[-0.01-debit]` |
| `BP03` | ROR | `parsers/bank_statement/csv_parser.py` | `if not raw_debit and not raw_credit:` | `if not raw_debit and raw_credit:` | Killed | **Killed (6)** | `test_missing_both_movements_raises_invalid_statement` |
| `BP04` | ROR | `parsers/bank_statement/csv_parser.py` | `if len(raw_record) > MAX_COLUMNS:` | `if len(raw_record) > MAX_COLUMNS + 1:` | **Survived** | **Killed (1)** | `test_exact_50_column_boundary_accepted_and_51_rejected` |
| `BSP01` | ROR | `parsers/balance_sheet/csv_parser.py` | `if prev_val != value:` | `if prev_val == value:` | Killed | **Killed (10)** | `test_conflicting_duplicate_total_assets_rejected` |
| `BSP02` | ROR | `parsers/balance_sheet/csv_parser.py` | `if len(matches) == 0:` | `if len(matches) < 0:` | Killed | **Killed (1)** | `test_layout_b_missing_reporting_date_column_rejected` |
| `BSP03` | ROR | `parsers/balance_sheet/csv_parser.py` | `if len(row) > MAX_COLUMNS:` | `if len(row) > MAX_COLUMNS + 1:` | **Survived** | **Killed (1)** | `test_column_limit_exceeded` (`50` vs `51` cols) |
| `BSP04` | ROR | `parsers/balance_sheet/csv_parser.py` | `if not content.strip():` | `if False:` | Killed | **Killed (1)** | `test_empty_content_raises_invalid_statement` |

---

## 3. Defects / Test Gaps Fixed

1. **`PR05` (`closing_balance == 0` with `net_flow >= 0`):** Added `test_zero_closing_balance_with_positive_net_flow_has_zero_runway` in `backend/tests/analysis/test_projections.py` to assert `runway.status == "available"` and `runway.value == Decimal("0.00")` rather than falling into `not_depleting`.
2. **`BP02` (`(-1, 0)` negative fractional debit/credit):** Parameterized `test_negative_debit_or_credit_magnitude_rejected` in `backend/tests/parsers/test_bank_csv_parser.py` with `"-0.01"` in addition to `"-50"`.
3. **`BP04` & `BSP03` (Exact 50/51 column boundary):** Added exact `50`-column acceptance and `51`-column rejection checks to `test_exact_50_column_boundary_accepted_and_51_rejected` (`test_bank_csv_parser.py`) and `test_column_limit_exceeded` (`test_balance_sheet_csv_parser.py`).
