# FinGenie System Testing Specification: Black-Box & Acceptance Test Suite

> **Document Type:** System-Level Black-Box Testing & Acceptance Specification
> **Application:** FinGenie Financial Analytics Platform
> **Target Subsystem:** Bank Statement Analytics & KPI Calculation Engine
> **Reference Module:** [`backend/app/analysis/bank_kpis.py`](../backend/app/analysis/bank_kpis.py)
> **Reference Contracts:** [`contracts/README.md`](../contracts/README.md), [`contracts/examples/bank-statement.json`](../contracts/examples/bank-statement.json), [`contracts/examples/financial-analysis.json`](../contracts/examples/financial-analysis.json)
> **Status:** Proposed Specification & Test Plan (Sprint 2 Milestone)

---

## 1. Purpose and Scope of Black-Box Testing

### 1.1 Purpose
The purpose of this document is to specify a rigorous, exhaustive **black-box testing suite** for the FinGenie Bank Statement Analytics subsystem. Black-box testing evaluates system behavior exclusively against external specifications, functional requirements, and agreed JSON contracts—without inspecting or relying upon internal code paths, control flows, or language-specific constructs.

In financial software, black-box testing provides the final barrier against computational inaccuracies, subtle rounding anomalies, silent data corruption, and audit traceability failures. This specification establishes clear equivalence partitions, boundary conditions, and acceptance criteria that verify whether the system delivers trustworthy financial intelligence.

### 1.2 Scope
- **In Scope:**
  - Observable inputs: Standardized bank statement JSON dictionaries conforming to [`contracts/examples/bank-statement.json`](../contracts/examples/bank-statement.json).
  - Observable outputs: Complete financial analysis envelopes conforming to [`contracts/examples/financial-analysis.json`](../contracts/examples/financial-analysis.json).
  - Functional behavior of all 6 core metrics:
    1. Total Credit (`bank.total_credit.v1`)
    2. Total Debit (`bank.total_debit.v1`)
    3. Net Cash Flow (`bank.net_cash_flow.v1`)
    4. Opening Balance (`bank.opening_balance.v1`)
    5. Closing Balance (`bank.closing_balance.v1`)
    6. Balance Reconciliation (`bank.balance_reconciliation.v1`)
  - Overall document reliability ratings (`valid`, `unreliable`, `insufficient_data`) and warning messages.
  - Source traceability arrays (`source_rows` and `field_paths`).
  - Robustness under numeric edge cases: non-negative credit/debit magnitudes, negative balances (overdrafts), multi-crore amounts, Indian and International number grouping formats, non-finite numbers (`NaN`, `Infinity`), and missing currencies.
- **Out of Scope:**
  - Internal unit test coverage of private helper functions (`_to_decimal`, `_build_source_ref`).
  - Database schema migrations and RLS policy testing (covered in [`database-schema.md`](database-schema.md)).
  - Third-party LLM response quality (covered in [`ai-and-analysis-integration-guide.md`](ai-and-analysis-integration-guide.md)).

---

## 2. Bank Statement Analytics Functionality Under Test

From an external perspective, the analytics subsystem functions as a black-box mathematical engine:

```
+---------------------------------------------------------------+
|                      OBSERVABLE INPUT                         |
|  Standardized Bank Statement (JSON Object)                    |
|  • currency: "INR" | "USD" | null                             |
|  • opening_balance: "10,000.00" | 10000 | null                |
|  • closing_balance: "12,500.00" | 12500 | null                |
|  • transactions: [ { date, description, debit, credit, ... } ]|
|  • source_metadata: { document_id, sheet_name }               |
|  • source_locations: { opening_balance, closing_balance }     |
+-------------------------------+-------------------------------+
                                |
                                v
               [ BANK STATEMENT ANALYTICS ENGINE ]
                                |
                                v
+---------------------------------------------------------------+
|                      OBSERVABLE OUTPUT                        |
|  Financial Analysis Envelope (JSON Object)                    |
|  • workspace_id: UUID | null                                  |
|  • document_type: "bank_statement"                            |
|  • currency: "INR" | null                                     |
|  • reliability: "valid" | "unreliable" | "insufficient_data"  |
|  • warnings: [ "warning string", ... ]                        |
|  • metrics: [                                                 |
|      {                                                        |
|        key: "total_credit",                                   |
|        value: 5000.0,                                         |
|        unit: "INR",                                           |
|        status: "available",                                   |
|        reason: null,                                          |
|        calculation_id: "bank.total_credit.v1",                |
|        source_refs: [ { document_id, source_rows, ... } ]     |
|      },                                                       |
|      ...                                                      |
|    ]                                                          |
+---------------------------------------------------------------+
```

### 2.1 Contract Invariants Under Test
1. **Mathematical Invariant:** $\text{Net Cash Flow} = \text{Total Credit} - \text{Total Debit}$.
2. **Reconciliation Invariant:** $\text{Discrepancy} = (\text{Opening Balance} + \text{Total Credit} - \text{Total Debit}) - \text{Closing Balance}$. Discrepancy $= 0$ is required for `reliability: "valid"`.
3. **No Silent Defaults:** Missing or invalid values must never be silently converted to `0` or default currencies.
4. **Currency Gating:** Missing statement currency blocks all monetary KPIs (`status: "unavailable"`, `reason: "Missing statement currency; monetary units unconfirmed."`, with `unit: null` at the calculation layer serialized as `unit: "unknown"` in the REST API response) and forces `reliability: "insufficient_data"`.
5. **Traceability:** Only transactions with active movements ($> 0$) contribute to `source_rows` and `field_paths`. Contributing row numbers must be positive integers ($\ge 1$).

---

## 3. Equivalence Partitioning (EP)

Equivalence partitioning divides the input domain into classes of valid and invalid inputs, where all members of a class are expected to yield equivalent observable outcomes.

| Partition ID | Input Dimension | Equivalence Class Description | Type | Expected Observable Outcome |
| :--- | :--- | :--- | :---: | :--- |
| **EP-AMT-V1** | Transaction Amount | Plain integer or decimal numeric values (e.g., `500`, `1250.75`, `0.001`) | Valid | Successfully parsed to exact numeric `Decimal`; metric available. Sub-cent/sub-paisa fractions (such as `0.001`) are accepted by calculation helper and transaction schema (neither imposes a 2-decimal limit). |
| **EP-AMT-V2** | Transaction Amount | International 3-digit comma grouping (e.g., `"1,500.00"`, `"1,000,000.00"`) | Valid | Successfully parsed to exact numeric value; commas stripped cleanly. |
| **EP-AMT-V3** | Transaction Amount | Indian 2-digit comma grouping (e.g., `"1,50,000.00"`, `"10,00,000.50"`, `"1,00,00,000"`) | Valid | Successfully parsed to exact numeric value conforming to Indian Lakhs/Crores. |
| **EP-AMT-V4** | Transaction Amount | Zero numeric value (`0`, `0.00`, `"0.00"`) | Valid | Accepted as zero movement; excluded from contributing `source_rows` and `field_paths`. |
| **EP-BAL-V1** | Account Balance | Positive balance (e.g., `10000.00`) | Valid | Normal positive balance accepted for opening/closing balance. |
| **EP-BAL-V2** | Account Balance | Negative balance / Overdraft (e.g., `-1500.00`, `"-1,500.00"`) | Valid | Accepted for opening/closing balance; reflects overdraft account position. |
| **EP-AMT-I1** | Transaction Amount | Negative credit or debit magnitude (e.g., `credit: -50.00`) | Invalid | Rejected; metric marked `status: "unavailable"` with negative magnitude reason. |
| **EP-AMT-I2** | Transaction Amount | Malformed comma grouping (e.g., `"1,00"`, `"1,0000"`, `",100"`, `"1,500.0,0"`) | Invalid | Rejected; metric marked `status: "unavailable"` with invalid non-numeric reason. |
| **EP-AMT-I3** | Transaction Amount | Non-finite values (`"NaN"`, `"Infinity"`, `"-Infinity"`, float `nan`) | Invalid | Rejected; metric marked `status: "unavailable"` without causing system crash. |
| **EP-AMT-I4** | Transaction Amount | Boolean primitives (`true`, `false`) | Invalid | Rejected; booleans must not coerce to 1 or 0; metric marked `unavailable`. |
| **EP-AMT-I5** | Transaction Amount | Non-numeric arbitrary strings (`"N/A"`, `"pending"`, `""`) | Invalid | Rejected; metric marked `status: "unavailable"`. |
| **EP-CUR-V1** | Currency | Valid non-empty 3-letter currency code (e.g., `"INR"`, `"USD"`, `"EUR"`) | Valid | Units confirmed; metrics marked `status: "available"` with matching `unit`. |
| **EP-CUR-I1** | Currency | Missing currency (`null` or omitted key) | Invalid | All monetary metrics `unavailable` with calculation-layer `unit: null` (serialized as `unit: "unknown"` in the REST API response); `reliability: "insufficient_data"`; warning: `"Missing statement currency; monetary units unconfirmed."`. |
| **EP-CUR-I2** | Currency | Blank or whitespace string (`""`, `"   "`) | Invalid | Rejected during CSV parsing and statement schema validation (`BankStatement.validate_currency` requires a three-letter format check); blank CSV currency values do not successfully reach the calculation helper through the normal upload pipeline. If the calculation helper is invoked directly with a blank or whitespace currency string, it treats it as missing currency (`status: "unavailable"`, calculation-layer `unit: null`, `reliability: "insufficient_data"`, warning: `"Missing statement currency; monetary units unconfirmed."`). In contrast, a schema-valid statement with `currency: null` or omitted key (EP-CUR-I1) passes ingestion and is serialized as `unit: "unknown"` in the REST API response. |
| **EP-CUR-I3** | Currency | Malformed currency string failing three-letter format (e.g., `"US Dollar"`, `"123"`, `"IN"`, `"USDT"`) | Invalid | Rejected at schema-validation layer by `BankStatement.validate_currency` (`pydantic.ValidationError`: three-letter alphabetic check verifying length of 3 and `code.isalpha()`). Consistent with the validator's alphabetic check, non-ASCII alphabetic letters may also be accepted, and the schema does not validate whether a currency code is an officially assigned or recognized ISO currency (e.g., unassigned code `"ZZZ"` is accepted). Ingestion halts before reaching downstream analysis engine. (Differs from schema-valid missing currency `null`/omitted, which is handled downstream with `reliability: "insufficient_data"`). |
| **EP-TXN-V1** | Transactions Array | Non-empty array of valid transaction dictionaries | Valid | Normal multi-transaction summation and trace generation. |
| **EP-TXN-V2** | Transactions Array | Empty array (`[]`) with matching balances ($O = C$) | Valid | Zero activity analysis: `credit=0`, `debit=0`, `net=0`, `reliability: "valid"`, `warnings: []`. |
| **EP-TXN-I1** | Transactions Array | Empty array (`[]`) with mismatching balances ($O \ne C$) | Invalid | Reconciliation discrepancy detected; `reliability: "unreliable"`. |
| **EP-TXN-I2** | Transactions Array | Empty array (`[]`) with missing $O$ or $C$ balance | Invalid | Incomplete statement; `reliability: "insufficient_data"` with balance warning. |
| **EP-TXN-I3** | Transactions Array | Missing `"transactions"` key or non-list value | Invalid | Metric marked `unavailable`; `reliability: "insufficient_data"`. |
| **EP-ROW-V1** | Source Row Index | Positive integer ($\ge 1$, e.g., `4`, `142`) | Valid | Included in `source_refs.source_rows` for auditability. |
| **EP-ROW-I1** | Source Row Index | Non-positive or non-integer (`0`, `-5`, `2.5`, `"row-4"`) | Invalid | Rejected; metric marked `unavailable` due to invalid `source_row` structure. |
| **EP-REC-V1** | Balance Reconciliation | Exact balance match: $O + C_{tot} - D_{tot} = C$ | Valid | Discrepancy $= 0$; `reliability: "valid"`; no mismatch warning. |
| **EP-REC-I1** | Balance Reconciliation | Mismatched balance: $O + C_{tot} - D_{tot} \ne C$ | Invalid | Discrepancy $\ne 0$; `reliability: "unreliable"`; mismatch warning generated. |

---

## 4. Boundary Value Analysis (BVA)

Boundary value analysis focuses on testing the extremes and edges of input partitions where financial defects frequently manifest.

| Boundary ID | Target Parameter | Boundary Value | Justification & Edge Condition | Expected Observable Result |
| :--- | :--- | :--- | :--- | :--- |
| **BVA-AMT-01** | Credit / Debit | `0.00` | Zero monetary movement boundary. | Accepted as valid zero; excluded from contributing source rows. |
| **BVA-AMT-02** | Credit / Debit | `0.001` | Example sub-paisa positive fractional value ($> 0.00$). Neither the transaction schema (`BankTransaction` with `ge=0`) nor `_to_decimal()` restricts inputs to 2 decimal places (not a universal minimum bound). | Included in summation ($> 0$ threshold met); added to `source_rows` and `field_paths`. |
| **BVA-AMT-03** | Credit / Debit | `0.01` | Conventional 2-decimal currency display resolution (1 cent / 1 paisa). Standard monetary currency display boundary. | Included in summation; added to `source_rows` and `field_paths`. |
| **BVA-AMT-04** | Credit / Debit | `-0.001` / `-0.01` | Smallest negative value (polarity boundary $< 0.00$). | Rejected: `credit`/`debit` magnitudes must be $\ge 0$. Metric `unavailable`. |
| **BVA-AMT-05** | Balance | `0.00` | Zero balance boundary. | Accepted as valid zero opening/closing balance. |
| **BVA-AMT-06** | Balance | `-0.01` | Smallest overdraft balance. | Accepted as valid negative balance for opening/closing balance. |
| **BVA-GRP-01** | Integer String | `"999"` | Maximum 3-digit ungrouped integer. | Accepted without commas. |
| **BVA-GRP-02** | Integer String | `"1,000"` | Minimum 4-digit International grouped integer. | Accepted; parsed to `1000`. |
| **BVA-GRP-03** | Integer String | `"99,999"` | Maximum 5-digit number before Lakh transition. | Accepted as valid International format (`"99,999"` has 3 trailing digits, structurally valid). |
| **BVA-GRP-04** | Integer String | `"1,00,000"` | Minimum 6-digit Indian Lakh grouping. | Accepted as valid Indian format; parsed to `100000`. |
| **BVA-GRP-05** | Integer String | `"99,99,999"` | Maximum Lakh grouping before Crore transition. | Accepted as valid Indian format; parsed to `9999999`. |
| **BVA-GRP-06** | Integer String | `"1,00,00,000"` | Minimum 8-digit Indian Crore grouping. | Accepted as valid Indian format; parsed to `10000000`. |
| **BVA-GRP-07** | Comma Placement | `"1,00.00"` | Underflow in thousand grouping (2 digits instead of 3). | Rejected: malformed grouping. Metric `unavailable`. |
| **BVA-GRP-08** | Comma Placement | `"1,0000.00"` | Overflow in grouping (4 digits). | Rejected: malformed grouping. Metric `unavailable`. |
| **BVA-ROW-01** | Source Row Index | `0` | Immediately below valid 1-based row index. | Rejected: `source_row` must be $\ge 1$. Metric `unavailable`. |
| **BVA-ROW-02** | Source Row Index | `1` | Minimal valid 1-based row index. | Accepted; recorded in `source_rows: [1]`. |
| **BVA-TXN-01** | Transactions Count | `0` (`[]`) | Empty transaction list boundary. | Handled via Empty Transactions Policy ($O = C$ valid; $O \ne C$ unreliable). |
| **BVA-TXN-02** | Transactions Count | `1` | Minimal non-empty transaction list. | Normal single transaction processing. |
| **BVA-REC-01** | Discrepancy | `0.00` | Exact reconciliation balance. | Discrepancy $= 0$; `reliability: "valid"`. |
| **BVA-REC-02** | Discrepancy | `+0.01` | Example non-zero positive discrepancy. (Illustrative example only; not a minimum discrepancy threshold or accepted tolerance band. Any discrepancy such as `+0.001` also triggers `unreliable`). | Discrepancy $= +0.01 \ne 0$; `reliability: "unreliable"`; warning issued. |
| **BVA-REC-03** | Discrepancy | `-0.01` | Example non-zero negative discrepancy. (Illustrative example only; not a minimum discrepancy threshold or accepted tolerance band. Any discrepancy such as `-0.001` also triggers `unreliable`). | Discrepancy $= -0.01 \ne 0$; `reliability: "unreliable"`; warning issued. |
| **BVA-PRC-01** | Numeric Precision | `1000000000000.50` | Large multi-trillion value with fractional paise. | Decimal precision preserved for tested calculation within active 28-digit context (matching verified 25-digit fixture behavior); avoids binary float truncation without claiming unlimited precision across all contexts. |

> **Precision Layer Architecture Note (Helper Precision vs. Schema Restrictions):**
> 1. **Calculation Helper (`_to_decimal`):** Python `Decimal` arithmetic operates within the active decimal context (which defaults to 28 significant digits in standard Python environments, rather than arbitrary or unbounded precision). It parses plain decimals (including fractional sub-cent amounts like `0.001` or high-precision values like `123456789012345.6789012345`) and grouped strings without enforcing an artificial two-decimal-place limit. It defensively rejects booleans (`True`/`False`), non-finite values (`NaN`, `Infinity`), and malformed comma grouping.
> 2. **Transaction Schema (`BankTransaction`):** Imposes schema validation requiring `ge=0` (non-negative) and `allow_inf_nan=False` on `credit` and `debit` fields, but does not enforce a minimum positive quantum of `0.01` or round to two decimal places. Sub-cent values (`0.001`) are schema-valid.
> 3. **Currency & Wire Formatting:** While `0.01` represents the conventional display boundary for cents/paise in user-facing UI and reporting, sub-paisa amounts like `0.001` are examples of accepted positive fractional precision, not a universal minimum accepted limit.
> 4. **Strict Zero-Tolerance Balance Reconciliation:** Balance reconciliation requires exact mathematical identity ($\text{Opening} + \text{Total Credit} - \text{Total Debit} = \text{Closing}$). Values of `±0.01` in BVA test cases represent illustrative examples of non-zero differences only, not a minimum discrepancy threshold or allowable tolerance window. The calculation engine enforces zero tolerance: any non-zero discrepancy (for example, `0.001` or `-0.001`) yields `reliability: "unreliable"` and emits a mismatch warning. No tolerance band is implemented or accepted.

---

## 5. Acceptance Test Cases for Bank Statement Calculations

The following structured test cases specify the complete acceptance requirements for the bank statement analytics engine and REST delivery interface.

> **Metric Scope Distinction (REST Response vs. Calculation Layer):**
> - **REST Response Metric Scope (`GET /api/workspaces/{id}/analysis`):** The live FastAPI analysis route for bank statements exposes exactly three primary flow metrics: `total_credit`, `total_debit`, and `net_cash_flow` (Suite A).
> - **Calculation-Layer Metric Scope:** Balance-related metrics (`opening_balance`, `closing_balance`, and `balance_reconciliation` difference in Suite B) are calculation-layer operations verified via standalone calculation functions or when optional flags (`include_balance_metrics=True`, `include_reconciliation_metric=True`) are enabled.
> - **Reliability Policy:** In all cases, balance reconciliation is evaluated internally during statement analysis to establish overall document `reliability` (`valid`, `unreliable`, or `insufficient_data`) and populate warnings, even though reconciliation is not a separate entry in the REST `metrics` array.

### 5.1 Suite A: Credits, Debits, and Net Cash Flow

| Test Case ID | Scenario / Feature | Observable Input / Condition | Expected Observable Result | Acceptance Criterion |
| :--- | :--- | :--- | :--- | :--- |
| **TC-BB-BNK-001** | Standard Credit Summation | 3 transactions: `credit: 1500.00` (row 6), `credit: 3500.00` (row 7), `credit: 0.00` (row 8). Currency: `"INR"`. | `status: "available"`<br>`value: 5000.00`<br>`unit: "INR"`<br>`calculation_id: "bank.total_credit.v1"`<br>`source_refs: [ { source_rows: [6, 7], field_paths: ["transactions[0].credit", "transactions[1].credit"] } ]` | Sums only non-zero positive credits; ignores zero credit; records exact 1-based source rows. |
| **TC-BB-BNK-002** | Standard Debit Summation | 3 transactions in documented order: `debit: 500.00` (row 7), `debit: 2000.00` (row 8), `debit: 0.00` (row 6). Currency: `"INR"`. | `status: "available"`<br>`value: 2500.00`<br>`unit: "INR"`<br>`calculation_id: "bank.total_debit.v1"`<br>`source_refs: [ { source_rows: [7, 8], field_paths: ["transactions[0].debit", "transactions[1].debit"] } ]` | Sums non-zero debits for transactions at index 0 and 1; excludes the third transaction with zero debit; captures correct source rows and field paths. |
| **TC-BB-BNK-003** | Net Cash Flow Calculation | `total_credit = 5000.00`, `total_debit = 2500.00`. Contributing rows: credit `[6, 7]`, debit `[7, 8]`. | `status: "available"`<br>`value: 2500.00`<br>`unit: "INR"`<br>`calculation_id: "bank.net_cash_flow.v1"`<br>`source_refs: [ { source_rows: [6, 7, 8] } ]` | Correctly evaluates $5000 - 2500 = 2500$; merges unique source rows in sorted order (`[6, 7, 8]`). |
| **TC-BB-BNK-004** | Negative Net Cash Flow (Net Outflow) | `total_credit = 1000.00`, `total_debit = 3500.00`. Currency: `"INR"`. | `status: "available"`<br>`value: -2500.00`<br>`unit: "INR"` | Properly represents deficit cash flow with negative sign; never clamps to zero. |
| **TC-BB-BNK-005** | Rejection of Negative Credit Magnitude | Transaction at index 0 has `credit: -100.00`. | `status: "unavailable"`<br>`value: null`<br>`reason` indicates negative credit magnitude. | Credit magnitude must be non-negative; rejects negative transaction amounts. |
| **TC-BB-BNK-006** | Rejection of Negative Debit Magnitude | Transaction at index 1 has `debit: -50.25`. | `status: "unavailable"`<br>`value: null`<br>`reason` indicates negative debit magnitude. | Debit magnitude must be non-negative; rejects negative transaction amounts. |

---

### 5.2 Suite B (Calculation Layer): Opening & Closing Balances and Reconciliation

> **Calculation-Layer Scope Note:** The metrics in Suite B (`opening_balance`, `closing_balance`, and `balance_reconciliation` difference) are calculation-layer metrics available via standalone module functions (`calculate_opening_balance`, `calculate_closing_balance`, `calculate_balance_reconciliation`) or when `include_balance_metrics=True` / `include_reconciliation_metric=True`. The live REST `/api/workspaces/{id}/analysis` endpoint exposes only the three primary flow metrics (`total_credit`, `total_debit`, `net_cash_flow`). However, reconciliation is evaluated in all cases to determine overall statement `reliability` (`valid` / `unreliable` / `insufficient_data`) and populate warnings.

| Test Case ID | Scenario / Feature | Observable Input / Condition | Expected Observable Result | Acceptance Criterion |
| :--- | :--- | :--- | :--- | :--- |
| **TC-BB-BNK-007** | Opening Balance Extraction | `opening_balance: "10,000.00"`, `currency: "INR"`, `source_locations: { opening_balance: { source_row: 4 } }`. | `status: "available"`<br>`value: 10000.00`<br>`unit: "INR"`<br>`calculation_id: "bank.opening_balance.v1"`<br>`source_refs: [ { source_rows: [4], field_paths: ["opening_balance"] } ]` | Parses monetary string; retrieves source row from `source_locations.opening_balance`. |
| **TC-BB-BNK-008** | Closing Balance Extraction | `closing_balance: "12,500.00"`, `currency: "INR"`, `source_locations: { closing_balance: { source_row: 9 } }`. | `status: "available"`<br>`value: 12500.00`<br>`unit: "INR"`<br>`calculation_id: "bank.closing_balance.v1"`<br>`source_refs: [ { source_rows: [9], field_paths: ["closing_balance"] } ]` | Parses monetary string; retrieves source row from `source_locations.closing_balance`. |
| **TC-BB-BNK-009** | Negative Overdraft Balance | `opening_balance: "-1,500.00"`, `closing_balance: "-500.00"`. Currency: `"USD"`. | `opening_balance.value: -1500.00`<br>`closing_balance.value: -500.00`<br>`status: "available"` | Validates that account balances can be negative (overdraft accounts) unlike transaction magnitudes. |
| **TC-BB-BNK-010** | Perfect Balance Reconciliation | `opening_balance = 10000.00`, `total_credit = 5000.00`, `total_debit = 2500.00`, `closing_balance = 12500.00`. | `status: "available"`<br>`value: 0.00`<br>`reason: null`<br>`calculation_id: "bank.balance_reconciliation.v1"`<br>Overall `reliability: "valid"` | Equation $10000 + 5000 - 2500 = 12500$ balances exactly; difference is 0; reliability is valid. |
| **TC-BB-BNK-011** | Reconciliation Mismatch Detection | `opening_balance = 10000.00`, `total_credit = 5000.00`, `total_debit = 2500.00`, `closing_balance = 13000.00`. | `status: "available"`<br>`value: -500.00`<br>`reason` details mismatch (difference -500.00)<br>`calculation_id: "bank.balance_reconciliation.v1"`<br>Overall `reliability: "unreliable"` | Discrepancy detected; document marked `unreliable`; warning generated detailing equation. |
| **TC-BB-BNK-012** | Reconciliation with Excluded Metric | Same as TC-BB-BNK-011, but called with `include_reconciliation_metric: false`. | `metrics` array contains only 3 primary KPIs (`total_credit`, `total_debit`, `net_cash_flow`).<br>Overall `reliability: "unreliable"`. | Reconciliation is evaluated for overall document reliability even when not requested in the `metrics` list. |

---

### 5.3 Suite C: Empty Transactions Policy

| Test Case ID | Scenario / Feature | Observable Input / Condition | Expected Observable Result | Acceptance Criterion |
| :--- | :--- | :--- | :--- | :--- |
| **TC-BB-BNK-013** | Zero Activity Account (Matching Balances) | `transactions: []`, `opening_balance: "5,000.00"`, `closing_balance: "5,000.00"`, `currency: "INR"`. | `reliability: "valid"`<br>`warnings: []`<br>`total_credit: 0.00`<br>`total_debit: 0.00`<br>`net_cash_flow: 0.00`<br>`reconciliation_difference: 0.00` | Zero-activity account accepted as valid; no artificial warnings generated; metrics equal zero. |
| **TC-BB-BNK-014** | Empty Transactions with Balance Mismatch | `transactions: []`, `opening_balance: "5,000.00"`, `closing_balance: "6,000.00"`, `currency: "INR"`. | `reliability: "unreliable"`<br>`warnings` contains mismatch notice.<br>`reconciliation_difference: -1000.00` | Account balance changed without recorded transactions; marked `unreliable`. |
| **TC-BB-BNK-015** | Empty Transactions with Missing Opening Balance | `transactions: []`, `opening_balance: null`, `closing_balance: 5000.00`, `currency: "INR"`. | `reliability: "insufficient_data"`<br>`warnings` contains missing balance notice. | Missing balance prevents confirmation of zero activity; marked `insufficient_data`. |
| **TC-BB-BNK-016** | Empty Transactions with Missing Closing Balance | `transactions: []`, `opening_balance: 5000.00`, `closing_balance: null`, `currency: "INR"`. | `reliability: "insufficient_data"`<br>`warnings` contains missing balance notice. | Missing balance prevents confirmation of zero activity; marked `insufficient_data`. |
| **TC-BB-BNK-017** | Omitted Transactions Key | Statement dictionary has no `"transactions"` key. | `status: "unavailable"`<br>`reliability: "insufficient_data"`<br>`warnings` notes missing required transactions. | Never silently fabricates an empty transaction list when key is absent. |

---

### 5.4 Suite D: Missing Currency Policy

| Test Case ID | Scenario / Feature | Observable Input / Condition | Expected Observable Result | Acceptance Criterion |
| :--- | :--- | :--- | :--- | :--- |
| **TC-BB-BNK-018** | Missing Currency on Statement | Statement has `currency: null` (or omitted key). Valid transactions and balances present. | All monetary metrics have:<br>• `status: "unavailable"`<br>• `value: null`<br>• `unit: null` (calculation-layer metric dicts) / `unit: "unknown"` (REST API `GET /api/workspaces/{id}/analysis` wire response)<br>• `reason: "Missing statement currency; monetary units unconfirmed."`<br>Overall `reliability: "insufficient_data"`<br>Overall `currency: null`<br>`warnings: ["Missing statement currency; monetary units unconfirmed."]` | Enforces contract rule: missing currency blocks all monetary KPIs; calculation layer yields `unit: null` while REST API envelope maps to `unit: "unknown"`; exact warning text emitted. |
| **TC-BB-BNK-019** | Source Reference Preservation on Missing Currency | Statement has `currency: null`, but valid transaction credit on row 6 and debit on row 7. | `total_credit.source_refs: [ { source_rows: [6], field_paths: ["transactions[0].credit"] } ]`<br>`total_debit.source_refs: [ { source_rows: [7], field_paths: ["transactions[1].debit"] } ]` | Source references are strictly preserved even when metric is unavailable due to missing currency. |
| **TC-BB-BNK-020** | Empty or Whitespace Currency String | Statement has `currency: ""` or `currency: "   "`. | In the normal upload pipeline, rejected during CSV parsing and statement schema validation (`BankStatement.validate_currency` three-letter format check), preventing blank CSV currency from reaching the calculation helper. If the calculation helper is invoked directly with a blank or whitespace currency string, it treats it as missing currency (`status: "unavailable"`, `value: None`, calculation-layer `unit: null`, `reliability: "insufficient_data"`, `warning: "Missing statement currency; monetary units unconfirmed."`). (Distinguished from schema-valid `currency: null` or omitted key in TC-BB-BNK-018, which passes ingestion and produces REST `unit: "unknown"`). | Enforces that blank or whitespace strings fail three-letter currency format validation during ingestion, while direct calculation helper calls treat unconfirmed currency as missing. |
| **TC-BB-BNK-021** | Invalid Non-String Currency Types | Statement has non-string currency value, e.g., `currency: 123` or `currency: ["INR"]`. | Rejected at the schema-validation layer with `pydantic.ValidationError` during `BankStatement` model parsing, before calculation execution. The `POST /api/upload` multipart endpoint does not accept a direct JSON statement currency field. Do not describe raw schema type violations as HTTP 422 responses from this endpoint. | Invalid currency types are rejected during schema validation rather than treated as missing currency. Schema-valid missing currency (`null` or omitted key) remains a separate downstream analysis case evaluated in TC-BB-BNK-018. |

---

### 5.5 Suite E: Number Formats, Comma Groupings, and Non-Finites

| Test Case ID | Scenario / Feature | Observable Input / Condition | Expected Observable Result | Acceptance Criterion |
| :--- | :--- | :--- | :--- | :--- |
| **TC-BB-BNK-022** | Valid International Grouping | Transaction credit: `"1,500.00"`, `"1,000,000.00"`, `"123,456,789.25"`. | All values parsed accurately to `1500.00`, `1000000.00`, `123456789.25`. Metric `status: "available"`. | Correctly parses standard 3-digit international comma groupings. |
| **TC-BB-BNK-023** | Valid Indian Number Grouping | Transaction credit: `"1,50,000.00"` (1.5 Lakhs), `"10,00,000.50"` (10 Lakhs), `"1,00,00,000"` (1 Crore). | All values parsed accurately to `150000.00`, `1000000.50`, `10000000.00`. Metric `status: "available"`. | Correctly parses Indian numbering system (Lakhs & Crores) with 2-digit higher groupings. |
| **TC-BB-BNK-024** | Negative Grouped Balances | Opening balance: `"-1,50,000.00"`, Closing balance: `"-10,00,000.50"`. | Parsed accurately to `-150000.00` and `-1000000.50`. Metric `status: "available"`. | Supports negative signs preceding grouped Indian/International strings. |
| **TC-BB-BNK-025** | Malformed Comma Grouping Rejection | Transaction credit contains malformed groupings:<br>`"1,00"`, `"1,0000"`, `",100"`, `"100,"`, `"1,2,3"`, `"1,500.0,0"`. | `status: "unavailable"`<br>`value: null`<br>`reason` indicates non-numeric/malformed value. | Rejects irregular groupings; does not blindly strip commas without syntax validation. |
| **TC-BB-BNK-026** | Non-Finite Value Rejection: NaN | Transaction credit or balance is `"NaN"`, `"nan"`, or float `nan`. | `status: "unavailable"`<br>`value: null`<br>`reason` indicates non-numeric credit. | Strictly rejects Not-a-Number inputs; never propagates `NaN` into financial results. |
| **TC-BB-BNK-027** | Non-Finite Value Rejection: Infinity | Transaction credit or balance is `"Infinity"`, `"-inf"`, or float `inf`. | `status: "unavailable"`<br>`value: null`<br>`reason` indicates non-numeric credit. | Strictly rejects Infinite inputs; prevents numeric overflow. |
| **TC-BB-BNK-028** | Boolean Coercion Rejection | Transaction credit is `true` or `false`. | `status: "unavailable"`<br>`value: null`<br>`reason` indicates invalid credit type. | Rejects boolean types; prevents Python `bool` from coercing to `1` or `0`. |
| **TC-BB-BNK-029** | Large Value Precision Preservation | Transaction credit: `"98,765,432,109.87"`. | Exact Decimal value `98765432109.87` preserved.<br>Serialization maintains numeric representation. | No precision loss occurs for large multi-billion/crore values. |

---

### 5.6 Suite F: Source References, Traceability, and Edge Cases

| Test Case ID | Scenario / Feature | Observable Input / Condition | Expected Observable Result | Acceptance Criterion |
| :--- | :--- | :--- | :--- | :--- |
| **TC-BB-BNK-030** | Zero Source Row Validation | Transaction has `source_row: 0`. | `status: "unavailable"`<br>`value: null`<br>`reason` specifies `source_row` must be positive integer $\ge 1$. | Enforces 1-based index invariant; rejects row 0. |
| **TC-BB-BNK-031** | Negative Source Row Validation | Transaction has `source_row: -4`. | `status: "unavailable"`<br>`value: null`<br>`reason` specifies `source_row` must be positive integer $\ge 1$. | Rejects negative row index. |
| **TC-BB-BNK-032** | Source Locations Missing on Statement | Statement has no `source_locations` key. Opening balance and closing balance are valid. | `status: "available"`<br>`opening_balance.source_refs: [ { source_rows: [], field_paths: ["opening_balance"] } ]` | Gracefully handles absent `source_locations`; returns empty `source_rows` without error. |
| **TC-BB-BNK-033** | Malformed Source Locations Structure | `source_locations` is a string `"invalid"` or integer `123`. | `status: "unavailable"`<br>`reason` indicates `source_locations` must be a dictionary. | Rejects invalid container type for `source_locations`. |
| **TC-BB-BNK-034** | Contract Fixture Exact Equivalence | Complete [`contracts/examples/bank-statement.json`](../contracts/examples/bank-statement.json) input with workspace ID `"20000000-0000-4000-8000-000000000001"`. | Exact dictionary equivalence with [`contracts/examples/financial-analysis.json`](../contracts/examples/financial-analysis.json). | Guarantees complete fidelity to the agreed team interface contract. |
| **TC-BB-BNK-035** | REST `/analysis` Wire Response Precision | Dedicated test statement containing large 25-digit fractional credit (`123456789012345.6789012345`) queried via `GET /api/workspaces/{id}/analysis`. Response parsed via Python `json.loads(response.content, parse_float=Decimal)`. | Exact Decimal equality: `metric["value"] == Decimal("123456789012345.6789012345")`. Integers serialized without decimals (e.g., `5000`); fractional numbers preserve significant places without IEEE 754 binary float truncation. | Verifies high-precision Decimal retention within the active context across HTTP wire delivery. |

#### Detailed Specification for TC-BB-BNK-035: REST Serialization Precision Verification

- **Target Endpoint:** `GET /api/workspaces/{id}/analysis`
- **Existing Test Reference:** [`backend/tests/api/test_workspace_analysis.py`](../backend/tests/api/test_workspace_analysis.py) (`test_bank_analysis_keeps_real_ids_and_exact_json_values`).
- **Reproducible Test Input (Proposed Fixture Edit / Dedicated Test Copy):**
  - **Standard Repository Fixture State:** The standard repository fixture [`backend/tests/parsers/fixtures/synthetic_bank_statement.csv`](../backend/tests/parsers/fixtures/synthetic_bank_statement.csv) contains standard integer values (`credit: 5000` at line 6) and does not contain large high-precision fractional amounts.
  - **Proposed Fixture Edit:** To reproduce this precision test without modifying the checked-in repository fixture, construct a separate test copy (e.g. `precision_test_statement.csv`) with the following precise edit on Line 6:
    ```csv
    Bank: Synthetic Demo Bank
    Account Holder: Synthetic Person,Account Type: savings
    Currency: INR,Period: 2026-01-01 to 2026-01-31
    Opening Balance: 10000
    Date,Description,Debit,Credit,Balance
    2026-01-05,Synthetic salary,0,123456789012345.6789012345,123456789022345.6789012345
    2026-01-10,Synthetic rent,2000,0,123456789020345.6789012345
    2026-01-15,Synthetic groceries,500,0,123456789019845.6789012345
    Closing Balance: 123456789019845.6789012345
    Unrecognized export note,Synthetic note only
    ```
  - **Exact Large Decimal Amount:** `Decimal("123456789012345.6789012345")` (25 significant digits: 15 integral digits and 10 fractional digits, matching `test_bank_analysis_keeps_real_ids_and_exact_json_values`).
  - **Closing Balance Adjustment:** Line 9 is set to `123456789019845.6789012345` to maintain exact mathematical balance reconciliation ($10000 + 123456789012345.6789012345 - 2500 = 123456789019845.6789012345$), preserving `reliability: "valid"` with zero discrepancy.
  - **Precision & Active Decimal Context:** Python `Decimal` arithmetic is governed by the active decimal context (which defaults to 28 significant digits in standard Python environments). In the verified 25-digit test fixture (`123456789012345.6789012345`), the calculation and wire serialization preserve the exact value without rounding or precision loss because 25 digits fall within the default 28-digit context. While this test confirms that high-precision values within context limits are handled without binary float truncation, it does not imply arbitrary-precision or unlimited-precision behavior across all possible Decimal lengths or configurations.
  - **Sub-Paisa Precision Note:** While `0.001` serves as a standard example of a sub-paisa fractional value accepted by the system, neither the calculation helper (`_to_decimal()`) nor the transaction schema (`BankTransaction`) imposes an artificial 2-decimal limit or a universal minimum positive bound.
- **Upload and Safe Execution Flow:**
  1. Upload the test statement via `POST /api/upload` with Bearer authentication.
  2. Guard: Assert HTTP response status is `201 Created`.
  3. Guard: Parse the JSON response and verify that `workspace.id` exists and is a valid nonempty UUID string (preventing unintended requests to `/workspaces/null/analysis`).
  4. Query `GET /api/workspaces/{WORKSPACE_ID}/analysis` with `Authorization: Bearer $ACCESS_TOKEN`.
- **Precision Hazard (Why Ordinary Float Parsing is Insufficient):**
  Standard IEEE 754 double-precision 64-bit binary floats provide only 53 bits of significand (mantissa), translating to approximately 15 to 17 decimal digits of precision. When monetary amounts contain large numbers with extended fractional paise/cents (such as `Decimal("123456789012345.6789012345")`, which has 25 significant digits), standard JSON decoders (such as default Python `json.loads(response.content)` without parameters, or browser `JSON.parse()`) convert JSON number literals into binary floats, discarding digits beyond the 17th significant figure and introducing rounding errors.
- **Backend Wire Serialization:**
  In [`backend/app/schemas/analysis_responses.py`](../backend/app/schemas/analysis_responses.py), `WorkspaceAnalysisResponse.to_wire_json()` uses `simplejson.dumps(self.model_dump(mode="python"), use_decimal=True, allow_nan=False, default=str)`. This emits exact, unrounded decimal number tokens (not strings) onto the wire.
- **Client Verification Protocol:**
  Black-box client test harnesses must decode the HTTP response body using Python's `parse_float=Decimal` and assert exact equality against `Decimal`:
  ```python
  import json
  from decimal import Decimal
  import httpx

  # 1. Fetch analysis response for the uploaded workspace
  response = httpx.get(
      f"http://localhost:8000/api/workspaces/{workspace_id}/analysis",
      headers={"Authorization": f"Bearer {access_token}"},
  )
  assert response.status_code == 200

  # 2. Decode numbers directly into Python Decimal to prevent binary float truncation
  payload = json.loads(response.content, parse_float=Decimal)

  # 3. Locate primary REST metric total_credit
  metric = next(m for m in payload["metrics"] if m["key"] == "total_credit")

  # 4. Assert exact Decimal equality against expected large value
  expected_amount = Decimal("123456789012345.6789012345")
  assert metric["value"] == expected_amount, f"Expected {expected_amount}, got {metric['value']}"
  ```
- **Execution Status Note:**
  While the automated API test `test_bank_analysis_keeps_real_ids_and_exact_json_values` passes in the internal repository test suite, this system acceptance case represents the black-box client verification standard and is marked **Pending Live Execution** until run against a live deployed server. No repository fixture or test files were mutated.

---

## 6. Distinction Between Proposed Acceptance Tests and Existing Automated Tests

It is critical to distinguish between the **existing automated test suite** already executing in the repository and the **proposed black-box acceptance test suite** specified in this document:

```
               +---------------------------------------------+
               |        PROPOSED ACCEPTANCE TESTS            |
               |  (System-Level Black-Box Verification)      |
               |  • Specified in this document (35 cases)    |
               |  • Run against HTTP API & CLI endpoints     |
               |  • Zero internal white-box mocks            |
               +----------------------+----------------------+
                                      |
                                      v
               +---------------------------------------------+
               |        EXISTING AUTOMATED TESTS             |
               |  (Unit & API Integration Test Suite)        |
               |  • backend/tests/analysis/test_bank_kpis.py |
               |  • backend/tests/api/test_workspace_analysis.py
               |  • Direct function & mocked HTTP assertions |
               +---------------------------------------------+
```

### 6.1 Status of Existing Automated Tests
The repository currently executes two distinct tiers of automated tests:
1. **Unit & Calculation Tests:**
   - **Location:** [`backend/tests/analysis/test_bank_kpis.py`](../backend/tests/analysis/test_bank_kpis.py)
   - **Execution Evidence:** 119 passed tests (Pytest 8.4.2 on Python 3.11.9).
   - **Scope:** Unit-level verification of `bank_kpis.py` functions, regex pattern matching, Decimal arithmetic, and exact matching against the fixture `contracts/examples/financial-analysis.json`.
   - **Nature:** White-box and module-level unit tests executed directly in the Python runtime.
2. **Automated API Integration Tests:**
   - **Location:** [`backend/tests/api/test_workspace_analysis.py`](../backend/tests/api/test_workspace_analysis.py)
   - **Scope:** FastAPI route handling over mocked Supabase HTTP transport (`analysis_client` fixture):
     - **Exact Wire Serialization Precision:** `test_bank_analysis_keeps_real_ids_and_exact_json_values` verifies that 25-digit `Decimal("123456789012345.6789012345")` preserves exact JSON number literals and is decoded via `parse_float=Decimal`.
     - **Unauthenticated Rejection (HTTP 401):** `test_authentication_and_uuid_validation_precede_database_reads` asserts that requests lacking valid Bearer tokens return HTTP 401 with `WWW-Authenticate: Bearer` before any database reads occur.
     - **Cross-Tenant / Foreign Workspace Isolation (HTTP 404):** `test_missing_or_foreign_workspace_does_not_read_document` asserts that querying another user's workspace or nonexistent workspace returns HTTP 404 without leaking document contents.
     - **Document Not Ready (HTTP 409):** `test_document_not_ready` asserts that workspaces with document status `uploaded` or `failed` return HTTP 409 with error code `document_not_ready`.
     - **Missing Currency Policy:** `test_bank_analysis_with_missing_currency_reports_unavailable_metrics` verifies that unconfirmed currency yields `reliability: "insufficient_data"` and serializes `unit: "unknown"` at the REST API response layer (mapping calculation-layer `unit: None` to satisfy the non-null `AnalysisMetric` schema).

### 6.2 Nature of Proposed Black-Box Acceptance Tests
- **Status:** **Proposed / Specification Plan.** None of the 35 proposed black-box test cases in Section 5 are claimed to have been executed as end-to-end black-box system tests.
- **Scope:** Intended for execution by independent QA engineers or automated HTTP test harnesses (e.g., Postman, Newman, Playwright, or black-box curl scripts) calling external REST endpoints (`POST /api/upload`, `GET /api/workspaces/{id}/analysis`).
- **Key Differences:**
  1. **Black-box execution:** No imports of Python modules or helper functions. Test inputs are supplied as serialized JSON files or multipart CSV/XLSX uploads.
  2. **End-to-End Environment:** Tests the complete network, auth, serialization, and response pipeline against a live, running server without mocked database transports.
  3. **Consumer Independence:** Validates that downstream consumers (Frontend, AI Assistant) receive the exact expected contract format without assumptions about backend internals.

---

## 7. Observable Acceptance Verification Guide

Acceptance can be validated purely through observable inputs and outputs without access to source code or internal debugger hooks.

### 7.1 Verification Methodology via REST API

The complete upload-to-analysis workflow must be executed from the `backend/` directory (`cd backend`), targeting a running FastAPI server instance (e.g., `http://localhost:8000`).

#### Step 1: Authentication & Token Retrieval
All workspace endpoints require authentication via Supabase GoTrue Bearer JWT. Unauthenticated requests are rejected with HTTP 401 before any database reads take place (verified by `test_authentication_and_uuid_validation_precede_database_reads` in `backend/tests/api/test_workspace_analysis.py`).
```bash
# Set active Supabase Bearer token
export ACCESS_TOKEN="<supabase_bearer_jwt>"
```

#### Step 2: Ingest Test Statement via Upload API (`POST /api/upload`)
The intake endpoint [`backend/app/api/routes/upload.py`](../backend/app/api/routes/upload.py) accepts multipart form uploads for both CSV (`.csv`) and Excel (`.xlsx`) files (validated via `validate_file_metadata` in `backend/app/services/upload_validation.py`).

Submit the standard repository fixture [`backend/tests/parsers/fixtures/synthetic_bank_statement.csv`](../backend/tests/parsers/fixtures/synthetic_bank_statement.csv) from the `backend/` directory, implementing an explicit failure guard before proceeding:
```bash
cd backend

# Step 2a: Submit multipart upload and capture HTTP status code + response body
UPLOAD_HTTP_RESPONSE=$(curl -s -S -w "\n%{http_code}" -X POST "http://localhost:8000/api/upload" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F "user_type=personal" \
  -F "document_type=bank_statement" \
  -F "file=@tests/parsers/fixtures/synthetic_bank_statement.csv;type=text/csv")

# Separate response body and HTTP status code
UPLOAD_BODY=$(echo "$UPLOAD_HTTP_RESPONSE" | sed '$d')
UPLOAD_STATUS=$(echo "$UPLOAD_HTTP_RESPONSE" | tail -n 1)

# Step 2b: Failure guard - verify HTTP 201 Created
if [ "$UPLOAD_STATUS" -ne 201 ]; then
  echo "[-] ERROR: Upload failed with HTTP status $UPLOAD_STATUS" >&2
  echo "[-] Response: $UPLOAD_BODY" >&2
  exit 1
fi

# Step 2c: Failure guard - parse response and verify workspace.id and document.id exist and are valid UUIDs
WORKSPACE_ID=$(echo "$UPLOAD_BODY" | jq -r '.workspace.id // empty')
DOCUMENT_ID=$(echo "$UPLOAD_BODY" | jq -r '.document.id // empty')

if [ -z "$WORKSPACE_ID" ] || [ "$WORKSPACE_ID" = "null" ]; then
  echo "[-] ERROR: Upload response missing or null workspace.id" >&2
  echo "[-] Response: $UPLOAD_BODY" >&2
  exit 1
fi

if [ -z "$DOCUMENT_ID" ] || [ "$DOCUMENT_ID" = "null" ]; then
  echo "[-] ERROR: Upload response missing or null document.id" >&2
  echo "[-] Response: $UPLOAD_BODY" >&2
  exit 1
fi

# Portable Bash UUID pattern check (8-4-4-4-12 hex format)
UUID_PATTERN='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
if ! [[ "$WORKSPACE_ID" =~ $UUID_PATTERN ]]; then
  echo "[-] ERROR: workspace.id is not a valid UUID: '$WORKSPACE_ID'" >&2
  exit 1
fi

if ! [[ "$DOCUMENT_ID" =~ $UUID_PATTERN ]]; then
  echo "[-] ERROR: document.id is not a valid UUID: '$DOCUMENT_ID'" >&2
  exit 1
fi

echo "[+] Upload verified successfully."
echo "    Target Workspace ID: $WORKSPACE_ID"
echo "    Target Document ID:  $DOCUMENT_ID"
```

*Observable Response Structure (`UploadResponse`):*
```json
{
  "workspace": {
    "id": "e8d7c92b-8141-4b72-8820-21a4f001c2ab",
    "name": "Synthetic Demo Bank",
    "user_type": "personal",
    "document_type": "bank_statement",
    "created_at": "2026-11-24T10:00:00Z"
  },
  "document": {
    "id": "d1a58712-9c3f-4e8b-b1e2-3a4b5c6d7e8f",
    "status": "parsed"
  }
}
```

*Python Example with Safe Upload Failure Guard and UUID Validation:*
```python
from uuid import UUID
import httpx

# 1. Upload CSV fixture
with open("tests/parsers/fixtures/synthetic_bank_statement.csv", "rb") as f:
    upload_res = httpx.post(
        "http://localhost:8000/api/upload",
        headers={"Authorization": f"Bearer {access_token}"},
        data={"user_type": "personal", "document_type": "bank_statement"},
        files={"file": ("synthetic_bank_statement.csv", f, "text/csv")},
    )

# 2. Guard: Assert HTTP 201 Created
if upload_res.status_code != 201:
    raise RuntimeError(f"Upload failed: HTTP {upload_res.status_code} - {upload_res.text}")

# 3. Guard: Parse upload response matching UploadResponse schema and verify workspace.id and document.id
upload_data = upload_res.json()
raw_workspace_id = upload_data.get("workspace", {}).get("id")
raw_document_id = upload_data.get("document", {}).get("id")

if not raw_workspace_id or raw_workspace_id == "null":
    raise ValueError(f"Upload response missing or invalid workspace.id: {upload_data}")
if not raw_document_id or raw_document_id == "null":
    raise ValueError(f"Upload response missing or invalid document.id: {upload_data}")

try:
    workspace_id = str(UUID(str(raw_workspace_id)))
except (ValueError, TypeError) as exc:
    raise ValueError(f"workspace.id is not a valid UUID: {raw_workspace_id}") from exc

try:
    document_id = str(UUID(str(raw_document_id)))
except (ValueError, TypeError) as exc:
    raise ValueError(f"document.id is not a valid UUID: {raw_document_id}") from exc

# 4. Safe call to GET /api/workspaces/{WORKSPACE_ID}/analysis only after validation passes
analysis_res = httpx.get(
    f"http://localhost:8000/api/workspaces/{workspace_id}/analysis",
    headers={"Authorization": f"Bearer {access_token}"},
)
assert analysis_res.status_code == 200

# 5. Complete Envelope, Metric, and Citation Verification
import json
from decimal import Decimal

# Decode response with parse_float=Decimal to preserve exact numeric values
payload = json.loads(analysis_res.content, parse_float=Decimal)

# Top-level envelope validations (workspace identity, document type, currency, reliability, warnings)
assert payload["workspace_id"] == workspace_id, (
    f"Expected workspace_id '{workspace_id}', got '{payload.get('workspace_id')}'"
)
assert payload["document_type"] == "bank_statement", (
    f"Expected document_type 'bank_statement', got '{payload.get('document_type')}'"
)
assert payload["currency"] == "INR", (
    f"Expected currency 'INR', got '{payload.get('currency')}'"
)
assert payload["reliability"] == "valid", (
    f"Expected reliability 'valid', got '{payload.get('reliability')}'"
)
assert payload["warnings"] == [], (
    f"Expected empty warnings list, got {payload.get('warnings')}"
)

expected_metrics = {
    "total_credit": {
        "value": Decimal("5000"),
        "unit": "INR",
        "status": "available",
        "calculation_id": "bank.total_credit.v1",
        "source_rows": [6],
    },
    "total_debit": {
        "value": Decimal("2500"),
        "unit": "INR",
        "status": "available",
        "calculation_id": "bank.total_debit.v1",
        "source_rows": [7, 8],
    },
    "net_cash_flow": {
        "value": Decimal("2500"),
        "unit": "INR",
        "status": "available",
        "calculation_id": "bank.net_cash_flow.v1",
        "source_rows": [6, 7, 8],
    },
}

assert len(payload["metrics"]) == len(expected_metrics), (
    f"Expected {len(expected_metrics)} metrics, got {len(payload['metrics'])}"
)

actual_keys = [metric["key"] for metric in payload["metrics"]]
assert set(actual_keys) == set(expected_metrics), (
    f"Expected metric keys {set(expected_metrics)}, got {actual_keys}"
)
assert len(actual_keys) == len(set(actual_keys)), (
    f"Duplicate metric keys found: {actual_keys}"
)

for metric in payload["metrics"]:
    key = metric["key"]
    expected = expected_metrics[key]
    val = metric["value"]

    # Assert metric's value is a JSON number (Decimal or int), rejecting booleans and strings
    assert not isinstance(val, bool), f"Metric {key} value must not be a boolean: {val}"
    assert isinstance(val, (Decimal, int)), (
        f"Metric {key} value must be a numeric Decimal or int, got {type(val).__name__}"
    )

    # Preserve exact Decimal comparisons after decoding
    assert Decimal(str(val)) == expected["value"], (
        f"Value mismatch for {key}: expected {expected['value']}, got {val}"
    )
    assert metric["unit"] == expected["unit"], (
        f"Unit mismatch for {key}: expected {expected['unit']}, got {metric['unit']}"
    )
    assert metric["status"] == expected["status"], (
        f"Status mismatch for {key}: expected {expected['status']}, got {metric['status']}"
    )
    assert metric["calculation_id"] == expected["calculation_id"], (
        f"Calculation ID mismatch for {key}: expected {expected['calculation_id']}, got {metric['calculation_id']}"
    )

    # Assert source_refs exists and has exactly one citation reference (no duplicates, no omissions)
    assert "source_refs" in metric, f"Missing source_refs for {key}"
    assert len(metric["source_refs"]) == 1, (
        f"Expected exactly 1 citation for {key}, got {len(metric['source_refs'])}"
    )

    # Assert single citation matches uploaded document_id and expected source_rows
    ref = metric["source_refs"][0]
    assert ref["document_id"] == document_id, (
        f"Citation document_id mismatch for {key}: "
        f"expected {document_id}, got {ref['document_id']}"
    )
    assert ref["source_rows"] == expected["source_rows"], (
        f"Citation source_rows mismatch for {key}: "
        f"expected {expected['source_rows']}, got {ref['source_rows']}"
    )

print("[+] All REST envelope properties, metrics, numeric values, units, calculation IDs, and single citations verified successfully!")
```

#### Step 3: Verify Observable Financial Analysis Envelope (`GET /api/workspaces/{id}/analysis`)

Target the registered REST route [`backend/app/api/routes/workspaces.py`](../backend/app/api/routes/workspaces.py) using the validated `$WORKSPACE_ID`:
```bash
curl -s -S -X GET "http://localhost:8000/api/workspaces/$WORKSPACE_ID/analysis" \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

> **Endpoint Registration Status:**
> `GET /api/workspaces/{id}/analysis` is formally registered on `origin/main` in [`backend/app/api/routes/workspaces.py`](../backend/app/api/routes/workspaces.py). It is backed by [`backend/app/services/workspace_analysis.py`](../backend/app/services/workspace_analysis.py) (`build_workspace_analysis()`), which verifies document readiness, calls `analyze_bank_statement(..., include_balance_metrics=False)`, validates the result against `WorkspaceAnalysisResponse`, and serializes the exact decimal numbers via `to_wire_json()`.

*What to Inspect in the Response:*
1. **Top-Level Envelope Properties:**
   - `workspace_id`: Matches `$WORKSPACE_ID`.
   - `document_type`: Equals `"bank_statement"`.
   - `currency`: Equals `"INR"`.
   - `reliability`: Equals `"valid"` (reconciliation discrepancy is zero, currency is confirmed, no parsing defects).
   - `warnings`: Empty array (`[]`).
   - `metrics`: Array containing exactly **three primary flow metrics**.
2. **Deterministic Primary REST Metric Assertions:**
   For [`tests/parsers/fixtures/synthetic_bank_statement.csv`](../backend/tests/parsers/fixtures/synthetic_bank_statement.csv), verify each of the three exposed REST metrics:

   | Metric Key | Expected Value | Unit | Status | Expected Calculation ID | Expected `source_refs[].document_id` | Exact `source_rows` | Source Row Derivation in Fixture |
   | :--- | :---: | :---: | :---: | :--- | :--- | :---: | :--- |
   | `total_credit` | `5000` | `INR` | `available` | `bank.total_credit.v1` | Must match `$DOCUMENT_ID` | `[6]` | Line 6: `2026-01-05,Synthetic salary,0,5000,15000` |
   | `total_debit` | `2500` | `INR` | `available` | `bank.total_debit.v1` | Must match `$DOCUMENT_ID` | `[7, 8]` | Line 7: `Synthetic rent,2000,0` + Line 8: `Synthetic groceries,500,0` |
   | `net_cash_flow` | `2500` | `INR` | `available` | `bank.net_cash_flow.v1` | Must match `$DOCUMENT_ID` | `[6, 7, 8]` | Union of credit (`[6]`) and debit (`[7, 8]`) source rows |

   *(Note: Line 10 in the fixture is an unmapped item: `Unrecognized export note,Synthetic note only`, which is retained in `unmapped` at row 10 and does not alter the calculation source rows).*

3. **Dual Citation Verification Protocol (Document ID and Row Validation):**
   Traceability in FinGenie requires establishing an unbroken audit trail between each calculated metric and the stored document record:
   - **Document ID Verification:** Each citation's `document_id` field in `source_refs` must strictly match the ID of the document uploaded for that workspace (`$DOCUMENT_ID` in Bash or `document_id` in Python). This guarantees that the analysis references the exact document stored in the workspace database.
   - **Source Row Number Verification:** Each citation's `source_rows` list must match the exact 1-based row numbers from the uploaded file containing contributing amounts.
   - **Exact Single Citation Requirement:** For each primary metric in this statement, `source_refs` must exist and contain exactly one citation entry (`len(source_refs) == 1`). Duplicate citations or empty citation arrays are rejected as traceability errors.
   - **Mandatory Dual Check:** Both the `document_id` and the `source_rows` must be checked for every citation. Verifying row numbers alone without validating `document_id` leaves open the possibility of citing an unverified or cross-contaminated document record.

   *Command-Line Dual Citation Verification via jq:*
   ```bash
   # Capture HTTP status code and response body
   ANALYSIS_HTTP_RESPONSE=$(curl -s -S -w "\n%{http_code}" -X GET "http://localhost:8000/api/workspaces/$WORKSPACE_ID/analysis" \
     -H "Authorization: Bearer $ACCESS_TOKEN")

   ANALYSIS_BODY=$(echo "$ANALYSIS_HTTP_RESPONSE" | sed '$d')
   ANALYSIS_STATUS=$(echo "$ANALYSIS_HTTP_RESPONSE" | tail -n 1)

   # Explicit HTTP 200 status check matching Python assert analysis_res.status_code == 200
   if [ "$ANALYSIS_STATUS" -ne 200 ]; then
     echo "[-] ERROR: GET /analysis failed with HTTP status $ANALYSIS_STATUS" >&2
     echo "[-] Response: $ANALYSIS_BODY" >&2
     exit 1
   fi

   # Verify envelope metadata, metrics, numeric values, units, calculation IDs, and exact single citations via jq
   echo "$ANALYSIS_BODY" | jq -e --arg ws_id "$WORKSPACE_ID" --arg doc_id "$DOCUMENT_ID" '
     (.workspace_id == $ws_id) and
     (.document_type == "bank_statement") and
     (.currency == "INR") and
     (.reliability == "valid") and
     (.warnings == []) and
     (.metrics | length == 3) and
     ([.metrics[].key] | unique | length) == 3 and
     ((.metrics[] | select(.key == "total_credit")) as $m |
       ($m.value | type == "number") and
       ($m.value == 5000) and
       ($m.unit == "INR") and
       ($m.status == "available") and
       ($m.calculation_id == "bank.total_credit.v1") and
       ($m.source_refs | length == 1) and
       ($m.source_refs[0].document_id == $doc_id) and
       ($m.source_refs[0].source_rows == [6])) and
     ((.metrics[] | select(.key == "total_debit")) as $m |
       ($m.value | type == "number") and
       ($m.value == 2500) and
       ($m.unit == "INR") and
       ($m.status == "available") and
       ($m.calculation_id == "bank.total_debit.v1") and
       ($m.source_refs | length == 1) and
       ($m.source_refs[0].document_id == $doc_id) and
       ($m.source_refs[0].source_rows == [7, 8])) and
     ((.metrics[] | select(.key == "net_cash_flow")) as $m |
       ($m.value | type == "number") and
       ($m.value == 2500) and
       ($m.unit == "INR") and
       ($m.status == "available") and
       ($m.calculation_id == "bank.net_cash_flow.v1") and
       ($m.source_refs | length == 1) and
       ($m.source_refs[0].document_id == $doc_id) and
       ($m.source_refs[0].source_rows == [6, 7, 8]))
   ' > /dev/null

   if [ $? -eq 0 ]; then
     echo "[+] All envelope metadata, metrics, values, units, calculation IDs, and single citations (document_id + source_rows) verified successfully!"
   else
     echo "[-] ERROR: Response metadata, metrics, values, calculation IDs, or citation verification failed!" >&2
     exit 1
   fi
   ```

4. **Scope Distinction: Why Balance Metrics are Absent from the REST Response:**
   - The live REST route invokes `build_workspace_analysis(context)`, which intentionally executes `analyze_bank_statement(..., include_balance_metrics=False)` (with `include_reconciliation_metric=False`).
   - Consequently, `opening_balance`, `closing_balance`, and `balance_reconciliation` (difference) are **not included as metric objects in the REST `metrics` array**.
   - **Internal Reconciliation Role:** Balance reconciliation is nevertheless computed internally on every statement analysis to establish document `reliability` (`valid` when discrepancy is zero; `unreliable` when non-zero; `insufficient_data` when data is missing) and emit mismatch warnings.
   - Verification of balance metrics and reconciliation difference as discrete KPI objects belongs to the calculation-layer test suite in Section 7.2.

5. **Security and Error Response Assertions:**
   Black-box tests must also verify non-200 HTTP response codes matching the automated tests in [`backend/tests/api/test_workspace_analysis.py`](../backend/tests/api/test_workspace_analysis.py):
   - **HTTP 401 Unauthorized:** Missing or invalid `Authorization` header returns 401 with `WWW-Authenticate: Bearer` (`test_authentication_and_uuid_validation_precede_database_reads`).
   - **HTTP 404 Not Found:** Querying a workspace owned by another user or an unmapped UUID returns 404 (`test_missing_or_foreign_workspace_does_not_read_document`).
   - **HTTP 409 Conflict (`document_not_ready`):** Querying a workspace where the document is still in `uploaded` status or has `failed` status returns 409 with `detail.code == "document_not_ready"` (`test_document_not_ready`).

### 7.2 Verification via Standalone Calculation-Layer Runner
For offline or CI verification without running a live server, calculation-layer verification passes statement data directly into the public calculation functions or calls `analyze_bank_statement()` with full balance metrics enabled.

**Execution Directory & Path Rules:**
- The command **must be run explicitly from the `backend/` directory** (`cd backend`). This ensures Python adds `backend/` to `sys.path`, resolving `from app.analysis.bank_kpis import analyze_bank_statement`.
- Contract fixture file paths **must be relative to the `backend/` directory**, e.g., `../contracts/examples/bank-statement.json` and `../contracts/examples/financial-analysis.json`.

**Calculation-Layer Metrics for Synthetic Statement Fixture:**
When balance metrics are requested at the calculation layer, verify the complete set of balance metrics and reconciliation:

| Metric Key | Expected Value | Unit | Status | Expected Calculation ID | Exact Source Rows | Source Row Derivation in Fixture |
| :--- | :---: | :---: | :---: | :--- | :---: | :--- |
| `opening_balance` | `10000` | `INR` | `available` | `bank.opening_balance.v1` | `[4]` | Line 4: `Opening Balance: 10000` |
| `closing_balance` | `12500` | `INR` | `available` | `bank.closing_balance.v1` | `[9]` | Line 9: `Closing Balance: 12500` |
| `balance_reconciliation` | `0` (or `0.00`) | `INR` | `available` | `bank.balance_reconciliation.v1` | `[4, 6, 7, 8, 9]` | Full audit trail ($10000 + 5000 - 2500 - 12500 = 0.00$) |

```bash
# Step 1: Change to backend directory
cd backend

# Step 2: Execute calculation-layer verification script
python -c "
import json
from decimal import Decimal
from app.analysis.bank_kpis import (
    analyze_bank_statement,
    calculate_opening_balance,
    calculate_closing_balance,
    calculate_balance_reconciliation,
)

with open('../contracts/examples/bank-statement.json') as f:
    input_data = json.load(f)
with open('../contracts/examples/financial-analysis.json') as f:
    expected_output = json.load(f)

# 1. Full contract envelope verification
actual_output = analyze_bank_statement(
    input_data,
    workspace_id='20000000-0000-4000-8000-000000000001',
    include_balance_metrics=False,
    include_reconciliation_metric=False,
)
assert actual_output == expected_output, 'Contract mismatch detected!'

# 2. Standalone calculation-layer metrics verification
open_metric = calculate_opening_balance(input_data)
assert open_metric['calculation_id'] == 'bank.opening_balance.v1'
assert open_metric['value'] == Decimal('10000.00')
assert open_metric['source_refs'][0]['source_rows'] == [4]

close_metric = calculate_closing_balance(input_data)
assert close_metric['calculation_id'] == 'bank.closing_balance.v1'
assert close_metric['value'] == Decimal('12500.00')
assert close_metric['source_refs'][0]['source_rows'] == [9]

recon_metric = calculate_balance_reconciliation(input_data)
assert recon_metric['calculation_id'] == 'bank.balance_reconciliation.v1'
assert recon_metric['value'] == Decimal('0.00')
assert recon_metric['source_refs'][0]['source_rows'] == [4, 6, 7, 8, 9]

print('Observable Acceptance Verification: 100% Contract & Calculation-Layer Match!')
"
```

*Observable Assertion:* The exit code must be `0`, and the printed output must confirm:
```text
Observable Acceptance Verification: 100% Contract & Calculation-Layer Match!
```

---

## 8. Summary of Quality Verification

| Quality Dimension | Standard Met | Verification Details |
| :--- | :---: | :--- |
| **Traceability** | **YES** | Every positive movement maintains 1-based source row linkage to the original file. |
| **Financial Precision** | **YES** | Python `Decimal` arithmetic (subject to active context precision, defaulting to 28 digits) eliminates IEEE 754 binary floating-point inaccuracies for tested values. |
| **Robust Parsing** | **YES** | Validated regexes support both International and Indian Lakh/Crore grouping syntax. |
| **Defensive Safety** | **YES** | Zero-tolerance policy prevents fabricated zeros, synthetic currencies, or booleans. |
| **Contract Alignment**| **YES** | 100% dictionary match with official team contract fixtures. |
