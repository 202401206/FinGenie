# FinGenie — Synthetic Fixture Inventory & Expected Outputs

**Author / Steward:** Dhaval Popat  
**Consumers:** Frontend Team (Shlok Patel, Shlok Thakkar, Parth Sanghani, Prithviraj Nalvaya), S Srujan (JMeter Load/Stress), Anshuman (API/Security), Rashi (System/Black-Box/Acceptance), Team Leader (Demo Video)  
**Machine-Readable Manifest:** [../../samples/expected_outputs.json](../../samples/expected_outputs.json)  
**Automated Verification Suite:** [../../backend/tests/integration/test_sample_fixtures_verification.py](../../backend/tests/integration/test_sample_fixtures_verification.py) (`17 passed`)

All files contain **100% synthetic data** with zero personal financial details, tokens, or passwords.

---

## 1. Ready-to-Upload Demo & Tester Samples (`samples/`)

### 1.1 Valid Bank Statements

| Filename | Format & Layout | Scenario & Purpose | Expected Upload HTTP | Parser Key Values & Source Rows | Expected Bank KPIs (`reliability="valid"`) | Expected Projections & Cash Runway |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| `samples/bank_statement_3m_runway.csv` | CSV, Layout 1 (ISO dates, multiline quoted description on row 6) | **Primary Demo & Projection Case**: 3 full months (`2026-01-01..2026-03-31`), net burn `-3,000/mo` | `201` (personal & business) | `currency="INR"`, `opening=18000`, `closing=9000`, `6` txs (rows `6..11`), `sheet_name=null` | `credit=33000`, `debit=42000`, `net=-9000`, `recon=0` | `baseline="2026-03"`; `3m`: `2026-04: 6000.00`, `2026-05: 3000.00`, `2026-06: 0.00`; `6m` adds `2026-07: -3000.00`, `2026-08: -6000.00`, `2026-09: -9000.00`; **Runway:** `3.00 months` (`available`) |
| `samples/bank_statement_3m_runway.xlsx` | Real XLSX (Cover sheet + `"Corporate Checking"` sheet) | **XLSX Parity & Sheet Selection Demo**: Same figures as CSV above + cover sheet ignored | `201` (personal & business) | Same as CSV, `sheet_name="Corporate Checking"`, rows `6..11` | `credit=33000`, `debit=42000`, `net=-9000`, `recon=0` | Same `3m`/`6m` points & `3.00 months` runway; `source_refs[0].sheet_name="Corporate Checking"` |
| `samples/bank_statement_growth_layout_b.csv` | CSV, Layout 2 (`Txn Date`, `Particulars`, `Withdrawal (Dr)`, `Deposit (Cr)`, `Available Balance`, `DD/MM/YYYY`) | **Commercial Layout, Year Rollover, Inactive Month & Growing Flow**: `01/11/2025..31/01/2026`, Dec 2025 has 0 txs | `201` (personal & business) | `currency="USD"`, `opening=50000.00`, `closing=71000.00`, `4` txs (rows `6..9`), `sheet_name=null` | `credit=40000.00`, `debit=19000.00`, `net=21000.00`, `recon=0.00` | `baseline="2026-01"`; `3m`: `2026-02: 78000.00`, `2026-03: 85000.00`, `2026-04: 92000.00`; **Runway:** `status="unavailable"`, `reason="not_depleting"`, `value=null` |
| `samples/bank_statement_growth_layout_b.xlsx` | Real XLSX (`"Commercial Ops"` sheet) | **Layout 2 XLSX Parity** | `201` (personal & business) | Same as CSV, `sheet_name="Commercial Ops"` | `credit=40000.00`, `debit=19000.00`, `net=21000.00`, `recon=0.00` | Same points & `not_depleting` runway |
| `samples/bank_statement_1m_partial_history.csv` | CSV, Layout 1 | **Short / Partial History Gate**: Valid 1-month statement (`2026-01-01..2026-01-31`) | `201` (personal & business) | `currency="INR"`, `opening=10000`, `closing=12500`, `3` txs (rows `6..8`) | `credit=5000`, `debit=2500`, `net=2500`, `recon=0` | **Blocked cleanly:** `ProjectionUnavailable(code="insufficient_history")` -> HTTP `409` |
| `samples/bank_statement_1m_partial_history.xlsx` | Real XLSX (`"Savings Account"` sheet) | **Short History XLSX Gate** | `201` (personal & business) | Same as CSV, `sheet_name="Savings Account"` | `credit=5000`, `debit=2500`, `net=2500`, `recon=0` | **Blocked cleanly:** `insufficient_history` -> HTTP `409` |
| `samples/bank_statement_negative_balance.csv` | CSV, Layout 1 | **Overdraft / Negative Balance Preservation**: `2026-01-01..2026-03-31`, `opening=2000`, `closing=-3000` | `201` (personal & business) | `currency="INR"`, `opening=2000`, `closing=-3000`, `3` txs (rows `6..8`) | `credit=1000`, `debit=6000`, `net=-5000`, `recon=0` | `3m`: `2026-04: -4666.67`, `2026-05: -6333.33`, `2026-06: -8000.00` (negative preserved); **Runway:** `0.00 months` (`available`) |

### 1.2 Valid Balance Sheets (Business Users Only; Personal Upload Rejected with HTTP `422` `unsupported_document_type`)

| Filename | Format & Layout | Scenario & Purpose | Expected Upload HTTP | Parser Key Values | Expected Balance Sheet Analysis (`reliability="valid"`) |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `samples/balance_sheet_layout_a_lakhs.csv` | CSV, Layout A | **Unit Scaling Demo (`Lakhs = 100000`)**: Cash `120`, Receivables `80`, PPE `300`, Payables `100`, LT Debt `150`, Share Cap `200`, Retained `50` | `201` (`business`), `422` (`personal`) | `currency="INR"`, `unit_scale=100000`, `assets=500`, `liabilities=250`, `equity=250`, `sheet_name=null` | `working_capital = 10000000` INR (`(200-100)*100000`), `balance_difference = 0`, `current_ratio = 2.00` (unscaled) |
| `samples/balance_sheet_layout_a_lakhs.xlsx` | Real XLSX (`"Balance Sheet"` sheet) | **Layout A XLSX Parity** | `201` (`business`), `422` (`personal`) | Same as CSV, `sheet_name="Balance Sheet"` | Same: `working_capital = 10000000`, `balance_difference = 0`, `current_ratio = 2.00` |
| `samples/balance_sheet_layout_b_comparative.csv` | CSV, Layout B (`Note No`, `2026-03-31`, `2025-03-31`) | **Comparative Multi-Year & Millions Scale (`USD`)**: Prior year `2025-03-31` captured in `unmapped` (`10` `prior_period_value` items) | `201` (`business`), `422` (`personal`) | `currency="USD"`, `unit_scale=1000000`, `assets=2000`, `liabilities=1000`, `equity=1000` | `working_capital = 400000000` USD, `balance_difference = 0`, `current_ratio = 2.00` |
| `samples/balance_sheet_layout_b_comparative.xlsx` | Real XLSX (`"Financial Position"` sheet) | **Layout B XLSX Parity** | `201` (`business`), `422` (`personal`) | Same as CSV, `sheet_name="Financial Position"` | Same: `working_capital = 400000000`, `balance_difference = 0`, `current_ratio = 2.00` |
| `samples/balance_sheet_zero_liabilities_deficit.csv` | CSV, Layout A (`Thousands = 1000`) | **Zero Liabilities & Negative Retained Earnings**: `Payables=0`, `Retained Earnings=-25` | `201` (`business`), `422` (`personal`) | `currency="INR"`, `unit_scale=1000`, `assets=75`, `liabilities=0`, `equity=75`, `retained_earnings=-25` | `working_capital = 75000` INR, `balance_difference = 0`, `current_ratio.status = "unavailable"` (safe zero division) |

### 1.3 Invalid / Negative Inputs (Rejected Pre-Write with Zero DB/Storage Side Effects)

| Filename | Format | Fault Injected | Expected Parser Exception | Expected Upload HTTP |
| :--- | :--- | :--- | :--- | :---: |
| `samples/invalid_unsupported_headers.csv` | CSV | Unsupported columns (`Account,Notes,Amount`) | `UnsupportedFormatError` | `422` (`statement_parse_failed`) |
| `samples/invalid_bad_date_and_numbers.csv` | CSV | Invalid calendar date (`31-99-2026`) alongside numeric financial cells | `InvalidStatementError` | `422` (`statement_parse_failed`) |
| `samples/invalid_formula_cell.xlsx` | XLSX | Excel formula `=SUM(100,200)` in `Credit` cell | `InvalidStatementError` | `422` (`statement_parse_failed`) |
| `samples/invalid_ambiguous_worksheets.xlsx` | XLSX | Two worksheets (`Checking`, `Savings`) both matching bank headers | `AmbiguousWorksheetError` | `422` (`statement_parse_failed`) |

---

## 2. Existing Unit/Contract Parser Fixtures (`backend/tests/parsers/fixtures/`)

- `synthetic_bank_statement.csv`: 1-month standard bank statement (`INR`, `10000 -> 12500`, rows `6..8`)
- `synthetic_bank_layout_b.csv`: Commercial Layout B bank statement (`Txn Date`, `DD/MM/YYYY`, `Particulars`, `Withdrawal (Dr)`, `Deposit (Cr)`, `Available Balance`)
- `synthetic_bank_statement_blank_movements.csv`: Blank debit/credit treated as `0`
- `synthetic_bank_statement_multiline.csv`: Quoted multiline description preserving logical `source_row` (`2`, `3`)
- `synthetic_bank_statement_projection_history.csv`: 3-month bank statement (`2026-01-01..2026-03-31`) with inactive Feb 2026 and multiline row 6 (`18000 -> 9000`)
- `synthetic_bank_statement_unsupported_headers.csv`: Unsupported header rejection fixture
- `synthetic_balance_sheet_layout_a.csv` / `.json`: Layout A balance sheet in Lakhs (`working_capital = 7000000`)
- `synthetic_balance_sheet_layout_b.csv` / `.json`: Layout B comparative balance sheet in Millions (`working_capital = 400000000`)
- `balance_sheet_minimal.json`, `bank_statement_minimal.json`, `bank_statement_valid.json`, `bank_statement_invalid_dates.json`: Pydantic schema boundary JSON fixtures
