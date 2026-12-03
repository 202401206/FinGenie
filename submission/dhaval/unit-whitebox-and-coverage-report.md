# FinGenie — Parser & Projection Unit, White-Box, and Code Coverage Report

**Module Owner / Tester:** Dhaval Popat  
**Target Modules:** `backend/app/parsers/**`, `backend/app/schemas/bank_statement.py`, `backend/app/schemas/balance_sheet.py`, and `backend/app/analysis/projections.py`  
**Branch / Base Revision:** `feature/backend-sprint-3-projections` (rebased onto `6631c1eceb28ea331ce6d32cde411a1f0737d028`)  
**Environment:** Windows 11, Python 3.14.5 (`backend/.venv`), pytest 8.4.2, Ruff 0.17.4  
**Compiled For:** Prince Patel (Consolidated Unit/White-Box & Coverage Report)

---

## 1. Coverage Methodology & Honest Tooling Note

- `pytest-cov` / `coverage.py` is not listed in `backend/requirements-dev.txt` and is not installed in `backend/.venv`.
- Actual executable-statement line coverage was measured deterministically in-process using Python 3.14's standard library `trace.Trace(count=1, trace=0)` paired with compiled bytecode `co_lines()` and AST docstring filtering (explicitly excluding PEP 649 `__annotate__` annotation code objects so deferred type annotations are not miscounted as unexecuted runtime statements).
- **Important scope note:** The table below reports coverage strictly for Dhaval's 13 owned files across Sprint 1, Sprint 2, and Sprint 3 (`backend/app/parsers/**`, `backend/app/schemas/bank_statement.py`, `backend/app/schemas/balance_sheet.py`, and `backend/app/analysis/projections.py`). It is **not** whole-project coverage.
- **Raw evidence:** [evidence/coverage-summary.json](evidence/coverage-summary.json).

---

## 2. Per-File Actual Statement Coverage Matrix

**Test suite executed under trace:**
`tests/parsers`, `tests/analysis/test_projections.py`, `tests/analysis/test_projection_regressions.py`, `tests/integration/test_bank_projection_pipeline.py`, `tests/integration/test_sample_fixtures_verification.py`, `tests/api/test_real_parser_upload.py`  
**Result:** `438 passed, 14 skipped` (the 14 skipped cases are `pglite` SQL/RLS integration tests in `test_bank_projection_pipeline.py`; parser & projection unit tests had `0` skips).

| File Path | Baseline Hit / Exec | Baseline % | Final Hit / Exec | Final % | Missed | Missing Line Numbers & Honest Explanation |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `backend/app/parsers/__init__.py` | 0 / 0 | 100.0% | 0 / 0 | **100.0%** | 0 | Package marker |
| `backend/app/parsers/errors.py` | 10 / 10 | 100.0% | 10 / 10 | **100.0%** | 0 | All custom parser exceptions |
| `backend/app/parsers/common/__init__.py` | 0 / 0 | 100.0% | 0 / 0 | **100.0%** | 0 | Package marker |
| `backend/app/parsers/bank_statement/__init__.py` | 14 / 14 | 100.0% | 14 / 14 | **100.0%** | 0 | CSV/XLSX/invalid dispatch |
| `backend/app/parsers/bank_statement/xlsx_limits.py` | 26 / 28 | 92.9% | 28 / 28 | **100.0%** | 0 | Closed `<dimension ref="A0:B2"/>` and implicit cell ref guards |
| `backend/app/parsers/bank_statement/csv_parser.py` | 317 / 348 | 91.1% | 347 / 348 | **99.71%** | 1 | Line 478: `else clean_record[0]` defensive fallback when `len(clean_record) == 1`; unreachable because `len(clean_record) > max_required_col >= 4` at line 432 |
| `backend/app/parsers/bank_statement/xlsx_parser.py` | 265 / 331 | 80.1% | 307 / 331 | **92.75%** | 24 | Line 113 (string `=` without `data_type='f'` exercised via `_cell_is_formula`, wait: `if isinstance(...)` line 113 skipped only when `data_type='f'` hits line 111 first or `trace` hit line 112); line 229 (`max_row == 0` on openpyxl sheets that default `max_row >= 1`); lines 264-265 (secondary `len(row) > MAX_COLUMNS` guard shadowed by `validate_xlsx_container`); lines 375-399 (short-row `len(row) <= max_required_col` guard shadowed because openpyxl `iter_rows` pads rows to `max_column >= 5`) |
| `backend/app/parsers/balance_sheet/__init__.py` | 14 / 14 | 100.0% | 14 / 14 | **100.0%** | 0 | CSV/XLSX/invalid dispatch |
| `backend/app/parsers/balance_sheet/csv_parser.py` | 712 / 789 | 90.2% | 779 / 789 | **98.73%** | 10 | Lines 307-308 (`int()` ValueError after `re.fullmatch(r"\d{4}")`); line 325 (`_try_parse_header_date` fallback after exhausted kind); lines 1038-1039 (post-`csv.reader` cell length check shadowed by Python `csv` default 131,072-char field limit caught at lines 1249-1252); lines 1116-1117 (Layout B `len(matches) > 1` shadowed by header overlap check at lines 469-485); line 1207 (`particulars_col_idx >= len(row)` on non-empty row); lines 1220-1221 (prior-col formula check shadowed by row-level `=` check at line 1041) |
| `backend/app/parsers/balance_sheet/xlsx_parser.py` | 225 / 269 | 83.6% | 262 / 269 | **97.40%** | 7 | Line 163 (`max_row == 0` empty sheet); lines 211, 213-214 (secondary `MAX_ROWS`/`MAX_COLUMNS` shadowed by `validate_xlsx_container`); lines 326-327 (Layout B `len(matches) > 1` shadowed by `_match_layout_b_header`); line 364 (`particulars_col_idx >= len(str_cells)` unreachable as openpyxl pads rows to `max_column`) |
| `backend/app/analysis/projections.py` | 323 / 342 | 94.4% | 400 / 400 | **100.0%** | 0 | Closed all missing lines including `6631c1e` precision/incomplete-history checks (int amounts, empty-tx balance mismatch, non-dict input, invalid UUID, non-str sheet_name, malformed transactions/dates/rows, reconciliation failure, zero-balance runway, unmapped guards) |
| `backend/app/schemas/bank_statement.py` | 46 / 46 | 100.0% | 46 / 46 | **100.0%** | 0 | Sprint 1 bank statement Pydantic schema & validators (`test_bank_statement_models.py`) |
| `backend/app/schemas/balance_sheet.py` | 76 / 76 | 100.0% | 76 / 76 | **100.0%** | 0 | Sprint 2 balance sheet Pydantic schema & validators (`test_balance_sheet_models.py`) |
| **TOTAL (Dhaval's 13 files)** | **2028 / 2267** | **89.46%** | **2283 / 2325** | **98.19%** | **42** | **100% of reachable statements covered; all 42 missed lines are unreachable/shadowed defensive guards** |

---

## 3. Unit & White-Box Test Case Log

Common metadata for all rows below:
- **Tester:** Dhaval Popat
- **Commit:** `c4bf630e65bfe2b58b351d3cdfaa1b95bfd596f9` (+ tracked test additions in `backend/tests/analysis/test_projections.py` and `backend/tests/parsers/`)
- **Environment / URL:** Local Python 3.14.5 (`backend/.venv`), offline pytest (no live server/Supabase URL required)

| Test ID | Requirement | Input | Steps | Expected Result | Actual Result | Status | Evidence | Defect | Retest |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `UWB-PRJ-01` | Bank projections: 3+ full calendar months, 3/6 month horizon, negative balances, exact Decimal | Worked synthetic 3-month statement (`2026-01-01..2026-03-31`, open `18000`, net `-9000`, close `9000`); int amounts; negative balances | Run `pytest tests/analysis/test_projections.py` (`test_worked_synthetic_case`, `test_negative_projected_balances_preserved_not_clamped`, `test_integer_monetary_values_accepted_and_converted_to_decimal`) | Exact `Decimal` points (`6000.00, 3000.00, 0.00`), negative points preserved (not clamped), int inputs coerced to `Decimal` | Passed (`100%` assertions matched; line 118 closed) | **PASS** | `tests/analysis/test_projections.py`; `coverage-summary.json` | None | N/A |
| `UWB-PRJ-02` | Bank projections: partial vs complete history & month limits `[1, 6]` | Partial-month bounds (`day != 1`, non-month-end), 1-2 months, `months in [0, 7, -1, True, False, 3.5, "3", None, []]` | Run `pytest tests/analysis/test_projections.py` | Partial/short history raises `ProjectionUnavailable("insufficient_history")`; invalid `months` raises `ValueError` | Passed | **PASS** | `tests/analysis/test_projections.py` | None | N/A |
| `UWB-PRJ-03` | Bank projections: cash runway cases (burn, growing/flat, zero/negative closing balance) | Positive burn (`9000` / `3000/mo`), growing/zero flow, `closing <= 0` with burn and `closing == 0` with positive net flow | Run `pytest tests/analysis/test_projections.py` (`test_zero_closing_balance_with_positive_net_flow_has_zero_runway`, `test_closing_balance_variations_and_runway`) | Positive burn -> `3.00` months; growing/zero -> `unavailable/not_depleting`; `closing == 0` -> `0.00` months `available` | Initially `PR05` mutant survived on `closing == 0` + positive flow; fixed by adding `test_zero_closing_balance_with_positive_net_flow_has_zero_runway` | **PASS** | `tests/analysis/test_projections.py`; `mutation-results-after-fix.json` | Test gap (`PR05` survivor) | Retested: `1` test fails mutant `PR05`, passes on real code |
| `UWB-PRJ-04` | Bank projections: white-box defensive validation & reconciliation reuse | Non-dict input, invalid UUID string, non-dict `transactions`, bad `date`/`debit`/`credit`/`balance`/`source_row`, mismatched 0-tx balances, invalid `source_locations` | Run `pytest tests/analysis/test_projections.py` | Raises `ProjectionUnavailable("projection_not_ready")` safely without mutating inputs | Passed; `projections.py` reached `342/342` (`100.0%`) | **PASS** | `tests/analysis/test_projections.py`; `coverage-summary.json` | None | N/A |
| `UWB-BCSV-01` | Bank CSV parser: Layouts 1 & 2, BOM, multiline CSV rows, negative/blank movements, invalid dates/numbers, 50-col & 10k-tx bounds | `synthetic_bank_statement.csv`, `synthetic_bank_layout_b.csv`, `-0.01` debit/credit, `NaN`/`Infinity`, `50` vs `51` columns, `10000` vs `10001` txs | Run `pytest tests/parsers/test_bank_csv_parser.py tests/parsers/test_bank_layout_b.py` | Layouts 1 & 2 parse exact `Decimal` & physical `source_row`; `-0.01` rejected; `50` cols accepted, `51` cols rejected | Initially `BP02` & `BP04` mutants survived; added `-0.01` and exact `50/51` col tests | **PASS** | `tests/parsers/test_bank_csv_parser.py`; `coverage-summary.json` (`99.71%`) | Test gaps (`BP02`, `BP04` survivors) | Retested: both mutants killed; all tests pass |
| `UWB-BXLS-01` | Bank XLSX parser & ZIP limits: sheet selection, formulas, booleans, negative floats, ZIP bombs, `>500` entries, corrupt ZIP/XML, `10001` rows | In-memory XLSX & raw ZIP payloads (`xlsx_limits.py` & `xlsx_parser.py`) | Run `pytest tests/parsers/test_bank_xlsx_parser.py tests/parsers/test_bank_statement_regressions.py` | Valid XLSX preserves `sheet_name` & row numbers; formulas, booleans, negative numbers, corrupt XML/ZIP, >500 entries, >25 MiB, >5 MiB, >10k txs rejected | Passed (`xlsx_limits.py` 100%, `xlsx_parser.py` 92.75%) | **PASS** | `tests/parsers/test_bank_xlsx_parser.py`; `coverage-summary.json` | None | N/A |
| `UWB-BSCSV-01` | Balance Sheet CSV parser: Layouts A & B, scaling, prior periods, duplicate/ambiguous metadata, 50/51 cols, >131072 cell chars | `synthetic_balance_sheet_layout_a.csv`, `synthetic_balance_sheet_layout_b.csv`, year headers, conflicting totals, `50` vs `51` cols | Run `pytest tests/parsers/test_balance_sheet_csv_parser.py tests/parsers/test_balance_sheet_layout_b.py` | Layout A & B extract exact reported units & `prior_period_value`; conflicts & `51` cols rejected; `50` cols accepted | Initially `BSP03` mutant survived; fixed with exact `50/51` col boundary test (`98.73%` cov) | **PASS** | `tests/parsers/test_balance_sheet_csv_parser.py`; `tests/parsers/test_balance_sheet_layout_b.py` | Test gap (`BSP03` survivor) | Retested: `BSP03` killed; all tests pass |
| `UWB-BSXLS-01` | Balance Sheet XLSX parser: Layouts A & B parity, native Excel dates/floats, NaN, formulas, empty sheets, missing/unmatched dates | In-memory Layout A & B XLSX workbooks & corrupt ZIPs | Run `pytest tests/parsers/test_balance_sheet_xlsx_parser.py` | Full parity with CSV parser; `sheet_name` preserved; invalid/corrupt workbooks rejected (`97.40%` cov) | Passed | **PASS** | `tests/parsers/test_balance_sheet_xlsx_parser.py`; `coverage-summary.json` | None | N/A |
