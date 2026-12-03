# FinGenie: Unimplemented & Deferred Requirements Analysis

**Course / Context:** IT314 — Software Engineering (Group 18)  
**Track:** AI + Analysis Track  
**Contributors:** Aarushi Shah (Balance Sheet Analytics), Prince Patel (AI Conversational Assistant), Rashi Patel (Bank Analytics), Srujan (Numeric Verification Guard)  
**Target Milestone:** v1.0 Architectural Baseline & v2.0 Future Roadmap  
**Document Status:** Approved Analytical Baseline  
**Related Requirements:** FR-02, FR-03, FR-04, FR-11, FR-12, FR-13, FR-20, FR-23, FR-26; NFR-01, NFR-04, NFR-08, NFR-11, NFR-13, NFR-19  

---

## 1. Executive Summary & Problem Formulation

In modern software engineering, one of the most critical determinants of system quality and architectural integrity is the disciplined management of project scope. Requirements engineering is not merely an exercise in accumulating stakeholder desires; it is fundamentally a systematic process of trade-off evaluation, feasibility analysis, risk mitigation, and boundary enforcement. 

During the requirements elicitation and exploratory planning phase for **FinGenie**—informed by an 80-respondent empirical survey across retail consumers and commercial accounting stakeholders alongside engineering trade-off evaluations—several high-interest, ambitious capabilities were proposed and analyzed:
1. **Multi-Year Predictive Financial Forecasting** (long-term machine-learning-driven balance and revenue projections),
2. **Automated Tax Optimization & Statutory Filing Advisory** (algorithmic tax minimization under Indian Direct and Indirect tax regimes),
3. **Optical Character Recognition (OCR) & Scanned Image/PDF Processing** (ingesting mobile camera photographs and scanned paper statements), and
4. **Autonomous Account Aggregator (AA) & Open Banking Live Sync** (real-time programmatic API bank scraping).

While these capabilities represent compelling product concepts, the AI + Analysis engineering team conducted rigorous domain analysis and formal software trade-off studies. The analysis revealed that incorporating these capabilities into the **v1.0 Minimum Viable Product (MVP)** would violate core software engineering principles, compromise mathematical accuracy, introduce severe statutory and legal liabilities, degrade system performance, and shatter FinGenie's foundational architectural promise: **100% deterministic arithmetic grounded in verifiable 1-based source-row provenance**.

Consequently, these features were deliberately **scoped out and deferred to v2.0**. This document provides an exhaustive, academic analysis of the engineering, mathematical, legal, and operational reasons governing their deferral, establishes the formal boundary conditions required for their future realization, and presents a structured conceptual framework for viva evaluation.

---

## 2. Empirical Grounding & Stakeholder Context

The prioritization decisions in FinGenie are directly grounded in empirical findings gathered from the 80-respondent financial document analysis survey.

### 2.1 The Stakeholder Demographics
- **The Retail Majority (86.3% / 69 Respondents):** Comprising salaried employees (60.0%), students (23.8%), and general consumers (2.5%). Their primary needs are simple monthly cash-flow clarity, expense categorization, tracking UPI transactions, and avoiding financial stress.
- **The Commercial Minority (13.8% / 11 Respondents):** Comprising small business owners (5.0%), accounting and finance professionals (5.0%), and freelancers (3.8%). They require liquidity indicators (Current Ratio, Working Capital), double-entry balance sheet reconciliation, and operational burn tracking.

### 2.2 Survey Divergence & The High-Demand Paradox
When surveyed on prospective features, **85.0% of respondents (68 of 80)** expressed strong interest in future balance estimates and forecasting:
- **30 of 80 respondents (37.5%)** marked future balance estimates as **"Must have"**, and
- **38 of 80 respondents (47.5%)** marked them as **"Nice to have"**.

Regarding document ingestion, the survey evaluated user preferences for statement formats generally—highlighting a preference for PDF uploads alongside spreadsheets (reflecting the widespread availability of digitally generated e-statements from net-banking portals). Crucially, this survey question evaluated document uploads generally and **did not establish demand for scanned physical PDFs, camera photographs, or OCR processing specifically**. Similarly, automated tax advice was explored during initial concept brainstorming and elicitation discussions rather than validated as an empirical survey finding.

However, cross-tabulation against non-functional priorities revealed profound operational and architectural constraints:
- **86.3% of users exhibited deep privacy apprehension** regarding uploading raw statements to external servers or cloud AI models (15.0% outright refused uploads, 11.3% were hesitant, and 60.0% demanded strict, verified privacy protections).
- **48.75% (39 of 80 respondents) were willing to wait at most 15 seconds for processing** (**21 of 80 / 26.25%** willing to wait under 5 seconds, and **18 of 80 / 22.50%** willing to wait up to 15 seconds).
- **Commercial accounting workflows inherently demand absolute mathematical precision**, as commercial users and accountants cannot tolerate unverified figures that violate statutory double-entry reconciliation or tax audit standards.

Building features like cloud-based multi-year forecasting or deep-learning OCR in v1.0 would directly collide with users' latency and privacy constraints while risking catastrophic calculation errors. Engineering discipline mandated deferring these high-risk features to protect the core integrity of the platform.

---

## 3. Deep-Dive Analysis of Core Deferred Features

```
+------------------------------------------------------------------------------------------------------+
|                                     FINGENIE SCOPE TAXONOMY                                          |
+------------------------------------------------------+-----------------------------------------------+
|               v1.0 / MAIN BASELINE                   |               v2.0 (DEFERRED SCOPE)           |
|            Deterministic & Auditable                 |            Complex, Statistical, Regulated    |
+------------------------------------------------------+-----------------------------------------------+
| • Structured Ingestion (CSV / XLSX)                  | • Unstructured OCR & Scanned Vision Pipeline  |
| • Exact Arithmetic (Python Decimal, >=28/38-digit)     | • Multi-Year Predictive AI/ML Forecasting     |
| • 1-Based Source-Row Traceability (#row-142)         | • Automated Tax Planning & Statutory Advisory |
| • Decoupled LLM + Number Guard / Claim Guard         | • Cross-Bank Account Aggregator (AA) Sync     |
| • Historical KPIs + Backend Projections & Runway     | • Unsupervised Black-Box Spend Clustering     |
|   (FR-13: Backend on main, 3-Month History Gate)     |                                               |
+------------------------------------------------------+-----------------------------------------------+
```

### 3.1 Deferred Feature 1: Multi-Year Predictive Financial Forecasting

#### 3.1.1 Feature Description
The capability to predict an individual's or enterprise's future account balances, cash positions, revenues, and insolvency dates across multi-year forward horizons (e.g., 1 to 5 years forward) using time-series extrapolation or autoregressive generative AI models.

#### 3.1.2 Engineering & Mathematical Reasons for Deferral

1. **The "Snapshot vs. Flow" Fallacy:**  
   In accounting theory, a balance sheet represents a static, point-in-time snapshot of financial position at a single calendar instant (e.g., midnight on March 31). It contains zero time-series velocity or longitudinal rate-of-change data. Attempting to project multi-year future cash flow or solvency trajectories from an isolated single-period balance sheet is methodologically invalid. Without multi-period operational cash-flow statements or longitudinal transaction logs, any generated curve is a mathematical fiction.

2. **Implemented Backend Short-Term Projections vs. Deferred Multi-Year Forecasting (FR-13):**  
   On `main`, FinGenie's **backend** already implements deterministic short-term bank balance projections (1–6 months via monthly average net cash flow) and cash runway under functional requirement **FR-13** (`backend/app/analysis/projections.py`, `backend/app/api/routes/projections.py`, and `backend/app/ai/tools.py`; frontend dashboard integration remains pending on `main`). These deterministic short-term outputs are strictly gated by historical data eligibility rather than running on arbitrary partial uploads:
   - **Three Consecutive Complete Calendar Months:** The declared statement period must begin on the 1st of a calendar month, end on the last day of a calendar month, and span **at least three consecutive complete calendar months** (using the last three complete calendar months as the baseline window, with valid balance reconciliation and complete history). Crucially, **an explicitly covered calendar month with no transactions still counts** toward the three-month window and contributes zero net cash flow.
   - **Cash Runway Edge Cases:** When the closing balance is **non-positive ($\le 0$)**, cash runway is **zero (`0.00` months)**. When the closing balance is **positive ($> 0$)** and cash flow is **flat or growing** (non-negative net cash flow over the 3-month window), cash runway is reported as **unavailable** (`not_depleting`) rather than extrapolated into a misleading number.  
   *Note on Enterprise Comparative Modeling:* The alternative approach of evaluating **two audited fiscal years** applies specifically to comparative enterprise balance-sheet analysis. This option is listed separately as a future proposal for corporate trend forecasting rather than as part of the core FR-13 baseline.  
   For single-month bank statements (~30 days), short-term projections are gated off (`insufficient_history`), and **multi-year predictive forecasting (1–5 years)** remains **deferred to v2.0**. Attempting multi-year statistical or ML forecasting on 30 days—or even 3 months—of data violates statistical sampling criteria, resulting in severe overfitting where a one-off festival purchase or annual insurance premium is mistakenly modeled as a recurring monthly expenditure.

3. **Compounding Forecast Uncertainty & Non-Linear Shocks:**  
   Financial markets, business revenues, and personal cash flows are subject to non-stationary stochastic processes. Multi-year forecasting requires modeling complex exogenous variables:
   - Macroeconomic fluctuations (RBI repo rate revisions, retail inflation spikes),
   - Statutory policy changes (Union Budget income tax slab restructuring),
   - Business cycle disruptions (supply chain chokepoints, customer counterparty default).  
   Without an extensive multi-variable econometric engine, naive statistical or machine-learning extrapolations compound estimation error and widen prediction intervals rapidly over multi-year horizons. Presenting long-range projections to non-finance users creates a dangerous illusion of precision (false solvency confidence).

4. **Preservation of the Deterministic Decoupled AI Contract:**  
   FinGenie's core architectural principle (**NFR-11**, **NFR-13**) mandates that Generative AI components do not compute financial figures directly; instead, calculations execute deterministically in Python and numeric literals in AI responses are checked against available tool results by the Number Guard (`verify_tool_results_text`, with optional strict metric/document/period verification via `FINGENIE_NUMBER_GUARD_STRICT=true` and `claim_guard.py`). Multi-year neural forecasting models (e.g., LSTM, Transformer-based regressors) function as probabilistic "black boxes" that cannot tie generated figures back to exact line items in source files, violating the platform's auditable provenance standard.

#### 3.1.3 Boundary Conditions for v2.0 Implementation
- **Longitudinal Ingestion Depth:** Ingestion of at least 12 to 24 continuous months of verified transaction data via the Account Aggregator framework or multi-statement history.
- **Comparative Enterprise Balance Sheet Modeling (Future Proposal):** Ingestion and comparative analysis of at least two consecutive audited fiscal years of financial statements to model year-over-year operational trends.
- **Autoregressive Decomposition:** Deconstruction of expenses into strict autoregressive components: fixed baseline commitments (rent, EMIs, insurance) vs. discretionary variable spending.
- **Probabilistic Confidence Envelopes:** Non-deterministic projections presented exclusively as probabilistic confidence envelopes (Conservative $-1\sigma$, Expected, and Optimistic $+1\sigma$ bounds) accompanied by mandatory statutory risk disclaimers.

---

### 3.2 Deferred Feature 2: Automated Tax Optimization & Statutory Advisory

#### 3.2.1 Feature Description
Algorithmic computation of individual or corporate tax liabilities, automated recommendations for tax-saving deductions (across the **Income-tax Act, 2025** effective 1 April 2026 and earlier/transitional tax years governed by the **Income-tax Act, 1961**, such as Section 80C/80D deductions), automated selection between the Old and New Tax Regimes, and calculation of Input Tax Credit (ITC) for Goods and Services Tax (GST).

#### 3.2.2 Engineering, Legal & Operational Reasons for Deferral

1. **Statutory Compliance, Regulatory Boundaries, and Misclassification Risk:**  
   Automated tax optimization and filing recommendations cross multiple Indian statutory boundaries depending on the specific capability:
   - **Investment Advisory:** Recommending specific tax-saving financial instruments or securities (such as ELSS mutual funds) for consideration falls under **Regulation 3 of the SEBI (Investment Advisers) Regulations, 2013**, which prohibits acting as an investment adviser without SEBI registration (with exemptions such as Regulation 4(f) for Chartered Accountants limited to advice *incidental* to their primary practice).
   - **Professional Practice & Return Filing:** Statutory tax-audit attestation and certification (such as tax-audit requirements under the **Income-tax Act, 1961** for earlier/transitional tax years and corresponding provisions under the **Income-tax Act, 2025** effective 1 April 2026) and practice as a Chartered Accountant are restricted to ICAI-registered members under the **Chartered Accountants Act, 1949**, while authorized electronic return filing intermediaries are governed by CBDT's **Electronic Furnishing of Return of Income Scheme, 2007** (E-Return Intermediary framework).
   - **Ineligible Deduction Risk:** Because bank statements alone do not establish whether an expense qualifies for a tax deduction, an automated recommendation that misclassifies a personal or non-deductible transfer as an eligible deduction exposes users to statutory compliance risk, interest, and penalties across applicable tax years.

2. **Severe Information Asymmetry in Bank Narrations:**  
   Bank statements record payment **settlements**, not legal **invoices**. A bank narration typically reads:
   `UPI/23940293021/PAYTMQR/Groceries/0203` or `NEFT-N102930192-SHREE_TRADERS-MUMBAI`  
   This raw transaction string lacks the essential legal and fiscal metadata required for tax determination:
   - Was the ₹25,000 transfer a capital expenditure (capex), an operational business expense (opex), a loan repayment, or a personal gift?
   - What was the applicable GST slab (0%, 5%, 12%, 18%, or 28%)?
   - Did the recipient issue a valid GST tax invoice with an active GSTIN?  
   Attempting to infer tax deductions or compute GST returns from bank transaction strings alone is technically impossible without guessing, directly violating FinGenie's data-integrity mandate (**NFR-23**).

3. **High Policy Volatility and Statutory Transitions:**  
   The Indian taxation framework is subject to high statutory volatility. Following the transition from the **Income-tax Act, 1961** (which still governs earlier tax years under transitional provisions) to the **Income-tax Act, 2025** effective **1 April 2026**, alongside the co-existence of Old and New Tax Regime structures (with itemized exemptions vs. concessional slabs and marginal relief rules for applicable tax years), an optimization engine would require maintaining a constantly shifting multi-year statutory rule engine. Hardcoding such tax logic in v1.0 would incur immense architectural coupling and maintenance overhead (**NFR-19**).

4. **Clear Requirement Demarcation in Project Baseline:**  
   Functional requirement **FR-20** explicitly establishes an immutable boundary:
   > *"The system shall display a disclaimer that AI-generated insights are informational and not investment or financial advice."*  
   Automated tax planning inherently violates this boundary. In v1.0, FinGenie positions itself strictly as an **analytical ledger and financial health diagnostic tool**, explicitly disclaiming tax advisory status.

#### 3.2.3 Boundary Conditions for v2.0 Implementation
- Direct integration with the Government of India's **GSTN (Goods and Services Tax Network)** and Income Tax e-filing APIs to ingest official XML/JSON tax forms and verified 2A/2B reconciliations.
- Implementation of a "Human-in-the-Loop" (HITL) Chartered Accountant review workflow, where FinGenie prepares pre-computed ledger aggregates, but final tax filing and deduction claims require explicit review and digital sign-off by a certified tax professional.

---

### 3.3 Deferred Feature 3: Optical Character Recognition (OCR) & Scanned Document Parsing

#### 3.3.1 Feature Description
The automated ingestion, computer vision extraction, and tabular digitization of physical paper bank statements, printed passbooks, and photograph scans (JPEG, PNG, scanned raster PDFs) into structured transaction records.

#### 3.3.2 Engineering, Security & Algorithmic Reasons for Deferral

1. **Arithmetic Cascades and Why Reconciliation Alone Cannot Catch All OCR Errors:**  
   In general computer vision and document digitization tasks, occasional character-level OCR errors are often tolerable; in financial accounting, **even a single misread character can cause severe monetary errors**.  
   Consider the following failure modes:
   - A stray speck of dust or poor scan contrast causes OCR to misread an `'8'` as a `'0'`, turning a `₹80,000.00` debit into `₹00,000.00`.
   - A faintly printed decimal point is missed, converting `₹1,500.50` into `₹1,50,050.00`.
   - Parenthetical debit notations `(₹4,500.00)` are parsed as positive credits due to missed brackets.  
   In many cases, single-sided digit or sign errors break the fundamental bank balance reconciliation equation:
   $$\text{Opening Balance} + \sum \text{Credits} - \sum \text{Debits} = \text{Closing Balance}$$
   When this equation fails, the platform cannot tell whether the statement was tampered with, corrupted, or misparsed (**NFR-09**). Crucially, however, **passing aggregate reconciliation does not guarantee row-level accuracy**: reconciliation can still pass if a credit and a debit are both overstated (or understated) by the same amount, or if offsetting errors cancel out across rows. Because balance reconciliation cannot detect compensating credit/debit overstatements or mislabeled transactions, **source-level review** against the original statement remains essential.

2. **Destruction of 100% Deterministic Source-Row Provenance:**  
   FinGenie's core differentiator and architectural integrity pillar is strict, 1-based source traceability (**FR-09**). In a digital CSV or XLSX file, row 142 is unambiguously line 142. If a user clicks on an anomalous debit card charge on the dashboard, the transaction detail drawer cites:
   $$\text{Document: } \texttt{HDFC\_Oct2026.csv} \quad\mid\quad \text{Source Row: } \texttt{\#row-142}$$
   In scanned, multi-page, skewed raster documents, bounding boxes from computer vision models do not cleanly map to discrete, verifiable spreadsheet rows. Generating synthetic row numbers for OCR extracts compromises the auditability and evidentiary value of the analysis.

3. **Credential Vulnerability & Cryptographic Obstacles of Encrypted PDFs:**  
   The overwhelming majority of Indian commercial banks (SBI, HDFC, ICICI, Axis) protect electronic statement PDFs with proprietary encryption passwords (typically combinations of the customer's uppercase PAN and Date of Birth in DDMMYYYY format).  
   Ingesting encrypted PDFs requires FinGenie to collect, decrypt, and manage user financial passwords. This introduces severe security vulnerabilities, expands the attack surface, and risks violating **NFR-04** (passwords must not be stored in plaintext) and **NFR-08** (confidentiality and data protection).

4. **Computational Latency and Infrastructure Overhead:**  
   Deep-learning OCR and document intelligence pipelines (e.g., Donut, LayoutLMv3, AWS Textract) introduce multi-page vision inference latency and recurring cloud compute costs. This directly threatens non-functional requirement **NFR-01**, which mandates that standard system actions respond within 3 seconds, and **NFR-02** regarding lean, horizontally scalable processing, especially given that **48.75% (39 of 80)** surveyed users were willing to wait at most 15 seconds.

5. **Pragmatic MVP Alternative (The Clean Net-Banking CSV Workaround):**  
   Every major Indian bank (State Bank of India, HDFC, ICICI, Axis, Kotak, PNB, Bank of Baroda) provides a built-in feature to export transaction history directly as a native CSV or Excel (.xlsx) file. In v1.0, FinGenie provides users with interactive, visual in-app net-banking download guides. By guiding users to download structured CSV/XLSX exports, FinGenie eliminates OCR transcription errors at zero OCR infrastructure cost while preserving exact source-row traceability for review.

#### 3.3.3 Boundary Conditions for v2.0 Implementation
- Implementation of a client-side (WebAssembly / browser-based) PDF text-layer extractor for digitally generated PDFs (non-scanned), bypassing server-side decryption and credential transmission.
- Introduction of an **Interactive Human-in-the-Loop Verification Interface (FR-24 Expansion)**: While manual editing of parsed records is prioritized in Core MVP for spreadsheet transactions, extending this to computer-vision OCR requires visual bounding-box comparison overlays in v2.0, requiring the user to confirm or edit detected column mappings and table boundaries before committing records to the verified database.

---

## 4. Secondary Deferred Features & Architectural Scoping

In addition to the three primary deferred capabilities, the engineering team scoped out several secondary features during Sprint 1 and Sprint 2 planning:

| Feature / Requirement ID | Proposed Capability | Engineering Reason for Deferral | Target Milestone |
| :--- | :--- | :--- | :--- |
| **FR-26: Cross-Bank Multi-File Statement Consolidation** | Merging statements from 3+ distinct banks into a single unified financial ledger. | **Contra-Entry Disambiguation:** Inter-account transfers (e.g., transferring ₹50,000 from SBI to HDFC) appear as a ₹50,000 debit in SBI and ₹50,000 credit in HDFC. Without complex cross-statement heuristic matching, naive aggregation counts ₹50,000 in fake revenue and ₹50,000 in fake spending. | **v2.0 (Phase 2)** |
| **Account Aggregator (AA) Real-Time API Sync** | Automated, live bank synchronization via the RBI-licensed Account Aggregator network. | **Regulatory Gateway Hurdles:** Implementing AA requires official certification as a Financial Information User (FIU), substantial recurring licensing costs, and complex OTP-based recurring consent management architectures. | **v2.5 / Commercial** |
| **FR-23: Automated PDF Report Generation** | Server-side PDF export of dashboards and visual financial summaries. | **Prioritizing Deterministic Data Layer:** Relegated to a "stretch" requirement to focus 100% of team engineering capacity on the core calculations, Number Guard safety validation, and API contracts. Users can utilize browser native print-to-PDF (`Ctrl+P`) in v1.0. | **v1.5** |
| **Unsupervised Machine Learning for Spending Categories** | Autonomous K-Means / DBSCAN clustering of transaction descriptions. | **Black-Box Unpredictability:** Unsupervised clustering produces non-deterministic, opaque category tags that cannot be reviewed or audited. In contrast, the team's trade-off document explicitly prioritized deterministic alternatives in the Core MVP: rule-based spend categorization (**FR-25**) and manual UI row & metadata correction (**FR-24**). | **v2.0** |

---

## 5. Formal Prioritization Framework (MoSCoW Matrix)

To establish an authoritative, academically defensible boundary for FinGenie, the team evaluated all functional requirements using the **MoSCoW Prioritization Framework** crossed with technical risk analysis and the team's formal trade-off document:

```
+----------------------------------------------------------------------------------------------------+
|                                    MoSCoW PRIORITIZATION MATRIX                                    |
+-------------------+----------------------------------------------------+---------------------------+
| Priority Tier     | Requirements Included                             | Engineering Justification |
+-------------------+----------------------------------------------------+---------------------------+
| MUST HAVE (M)     | • FR-01: Secure Supabase Auth & Session Handling   | Core platform viability,  |
| (Core MVP &       | • FR-02, 03, 04: Structured CSV/XLSX Ingestion     | mathematical integrity,   |
|  Main Baseline)   | • FR-06, 07, 08: Indian Formats (Lakh/Crore, UPI)  | auditable provenance, and |
|                   | • FR-09: 1-Based Source-Row Traceability           | Number Guard checks on    |
|                   | • FR-10, 11, 12: Deterministic KPI Engine          | tool-backed AI amounts.   |
|                   | • FR-13: Deterministic Short-Term Projections &    | FR-13 projections/runway  |
|                   |   Cash Runway (Backend implemented on main; gated  | are implemented in the    |
|                   |   to 3 consecutive complete calendar months)       | backend on main; FR-24    |
|                   | • FR-17, 18, 19, 20: Grounded AI & Number Guard    | and FR-25 are prioritized |
|                   | • FR-24: Manual UI Row & Metadata Correction       | in Core MVP per trade-off |
|                   | • FR-25: Rule-Based Spend Categorization           | document.                 |
+-------------------+----------------------------------------------------+---------------------------+
| SHOULD HAVE (S)   | • FR-21: Multi-Workspace History Management        | Essential for user        |
|                   | • FR-22: Permanent 1-Click Data Purge / Privacy    | retention, auditability,  |
|                   |                                                    | and privacy control.      |
+-------------------+----------------------------------------------------+---------------------------+
| COULD HAVE (C)    | • FR-23: PDF Report Export Engine                  | Stretch usability items.  |
|                   | • Client-side digital PDF text extractor           |                           |
+-------------------+----------------------------------------------------+---------------------------+
| WON'T HAVE (W)    | • Multi-Year Predictive AI/ML Forecasting          | Explicitly excluded to    |
| (Deferred to v2.0)| • Automated Tax Optimization & Statutory Advice    | avoid legal liability,    |
|                   | • Computer Vision OCR for Scanned Paper Statements | high compute costs, and   |
|                   | • Real-Time Account Aggregator Scraping            | epistemic errors.         |
+-------------------+----------------------------------------------------+---------------------------+
```

### 5.1 Implementation Status of Core MVP Requirements (FR-24 & FR-25)

In accordance with the team's formal trade-off document, **FR-24** and **FR-25** are classified as **Core MVP** functional requirements rather than optional stretch goals. Because they provide the critical deterministic bridge between raw ingestion and user trust, their architectural priority is distinguished from their engineering delivery status:

| Requirement ID & Title | Trade-Off Priority | Implementation Status | Shipped Capabilities vs. Active Scope |
| :--- | :--- | :--- | :--- |
| **FR-24: Manual UI Row & Metadata Correction** | **Core MVP (Must Have)** | **Partially Implemented (Audit Drawer Shipped)** | **Shipped:** The read-only audit inspection foundation is live via the Transaction Detail Drawer (`frontend/src/features/transactions/TransactionDetailDrawer.jsx`), displaying 1-based source-row attribution (`Row #{transaction.source_row}`), raw narration, closing balance, and source file origin.<br>**Remaining Scope:** Interactive inline UI fields and backend update endpoints allowing users to directly edit or override misclassified amounts, dates, or narrations in the ledger remain planned (the drawer's Sprint 2 AI query button also remains disabled on `main`). |
| **FR-25: Rule-Based Spend Categorization** | **Core MVP (Must Have)** | **Implemented (Backend) / Partial (UI Editing)** | **Shipped on `main`:** Deterministic rule-based debit spending category classification across 7 fixed categories (`backend/app/analysis/spending_category_analyzer.py`, wired into `backend/app/ai/tools.py`) using multi-word merchant overrides, longest-phrase matching, and fixed category priority, alongside a 10-category `debit_categories` dashboard taxonomy (`backend/app/analysis/dashboard_metrics.py`) covering `cash_withdrawal` and `transfers` (`neft`/`imps`/`rtgs`, while `UPI` alone stays in `other`).<br>**Remaining Scope:** Dedicated settlement-channel tagging across all rows and user-editable custom category tag mappings/overrides in the frontend transaction ledger view. |

---

## 6. Phased Implementation Roadmap

FinGenie adopts a staged architectural progression, ensuring that each release builds upon a mathematically verified foundation:

### Phase 1: Core MVP & `main` Backend Baseline (Sprint 1, 2 & 3)
- **Ingestion:** Native Indian CSV and XLSX bank statements and balance sheets.
- **Arithmetic Engine:** 100% deterministic Python `Decimal` calculations (default 28-digit `Decimal` precision in KPI/category analyzers and dynamic `>=38`-digit working precision via `localcontext` in `projections.py`, `dashboard_metrics.py`, and `workspace_dashboard.py`, with no floating-point arithmetic).
- **Deterministic Short-Term Projections & Cash Runway (FR-13 — Backend Implemented):** Deterministic 1–6 month bank balance projections and cash runway are implemented on `main` (`backend/app/analysis/projections.py`, `backend/app/api/routes/projections.py`, `backend/app/ai/tools.py`), gated to statements covering at least **three consecutive complete calendar months** (where a covered month with no transactions still counts); runway is **zero** when the closing balance is non-positive and **unavailable** (`not_depleting`) for a positive closing balance with flat or growing cash flow. Frontend UI integration of `/projections` remains pending on `main`.
- **Traceability:** Full source attribution mapping calculated metrics to 1-based source spreadsheet rows (`source_rows=[142]`).
- **AI Safety:** Decoupled architecture with deterministic Python calculations and post-generation verification via the **Numeric Verification Guard** (`verify_tool_results_text`), which checks that digit-based amounts and explicit currency/percent units in AI responses match available tool results (noting that in default free-text mode a verified amount can still be assigned to the wrong metric label in prose, whereas opt-in strict mode `FINGENIE_NUMBER_GUARD_STRICT=true` via `backend/app/ai/claim_guard.py` and `analysis_evidence` mode additionally verifies metric, document, and reporting period bindings).
- **Data Security & Privacy (Shipped):** Authenticated workspace isolation with Supabase Row-Level Security (RLS), secure JWT validation, and 1-click permanent workspace data deletion (**FR-22**).
- **Deterministic Categorization & Audit (FR-24, FR-25):** Read-only transaction inspection drawer (`TransactionDetailDrawer.jsx`) and deterministic backend rule-based spending categorization (`spending_category_analyzer.py` and `dashboard_metrics.py`) are shipped on `main`; interactive UI row editing, custom category overrides, and frontend projections rendering remain planned.
- **Balance Sheet KPIs & Final Verification Evidence:** Deterministic Balance Sheet KPI calculations (`backend/app/analysis/balance_sheet_kpis.py` — Working Capital, Current Ratio, Balance Reconciliation Difference, with `Decimal` arithmetic, non-finite rejection, positive `unit_scale > 0` validation, and 1-based `source_rows` provenance) are verified by **17 passing tests** in `backend/tests/analysis/test_balance_sheet_kpis.py` at **100% statement (185/185) and 100% branch (78/78) coverage** (see [`backend/app/analysis/README-balance-sheet-analytics.md`](../backend/app/analysis/README-balance-sheet-analytics.md), [`submission/aarushi/README.md`](../submission/aarushi/README.md), and [`submission/aarushi/white-box-branch-matrix.md`](../submission/aarushi/white-box-branch-matrix.md); cross-system design and black-box acceptance deliverables are cataloged in [`docs/qa-and-design/README.md`](qa-and-design/README.md)).

### Phase 1.5: Analytical Stabilization & Usability (Post-MVP Interim Release)
- **Digital PDF Text Extraction:** Client-side, in-browser text parsing for digitally generated PDF bank statements (excluding scanned images), with no password storage.
- **Clean PDF Dashboard Reports (FR-23):** Print-ready vector PDF report exports containing KPI cards, charts, and audit provenance tables.
- **Ephemeral In-Memory Sessions (Proposed Roadmap):** Optional ephemeral session analysis mode enabling privacy-conscious users to execute financial diagnostics in memory without persisting statements or parsed records to database storage.
- **Client-Side PII Masking (Proposed Roadmap):** Browser-based pre-filtering and masking of sensitive identifiers (PAN, account numbers, personal names) before sending narration snippets to external AI API endpoints.

### Phase 2.0: Commercial Expansion & Intelligent Ingestion (v2.0 Milestone)
- **Multi-Year Predictive Financial Forecasting:** Long-term (1–5 year) autoregressive and probabilistic projections with confidence envelopes, contingent on 12–24 months of longitudinal history.
- **Comparative Enterprise Forecasting (Future Proposal):** Multi-period comparative balance sheet modeling requiring two consecutive audited fiscal years of financial statements.
- **Human-in-the-Loop OCR Engine:** Optical character recognition for scanned statements paired with an interactive bounding-box correction UI.
- **Cross-Bank Reconciliation (FR-26):** Algorithmic contra-entry matching to deduplicate inter-account funds transfers across multi-statement uploads.
- **Tax Preparation Export Module:** Pre-computed expense classification reports formatted for Tally, Zoho Books, and CA tax-audit review (strictly disclaiming autonomous advisory).
- **Account Aggregator Sandbox Integration:** Pilot consent-based automated bank statement fetching under the RBI NBFC-AA architecture.

---

## 7. Viva & Academic Defense Guide: Key Conceptual Takeaways

For academic examinations, project vivas, and faculty evaluations, examiners frequently test whether students understand the boundaries of their system and why certain complex features were omitted. Below is a structured conceptual guide for defending these engineering decisions without needing architectural diagrams:

### Question 1: "Why did your team not implement AI-driven multi-year financial forecasting?"
* **Core Architectural Defense:**  
  *"First, it helps to separate what is implemented from what is deferred: FinGenie's backend on `main` **already implements deterministic short-term bank projections (1–6 months) and cash runway** under **FR-13** (`backend/app/analysis/projections.py` and `/api/workspaces/{id}/projections`), whereas **AI-driven multi-year predictive forecasting** is deferred to v2.0.*  
  *For our implemented short-term projections, the eligibility rule is **three consecutive complete calendar months**—and **a covered month with no transactions still counts** toward that period with zero net cash flow. For cash runway, **runway is zero when the closing balance is non-positive**, and **for a positive balance with flat or growing cash flow, runway is unavailable** rather than producing a misleading number.*  
  *Multi-year predictive forecasting, by contrast, was deliberately deferred because of the **'Snapshot vs. Flow' accounting fallacy** on static balance sheets, severe statistical overfitting if extrapolated from short or single-month (~30-day) statements, and rapidly widening uncertainty from unmodeled exogenous shocks. The option to evaluate two audited fiscal years applies to comparative enterprise balance-sheet analysis and is cataloged separately as a future proposal. Meanwhile, our **Numeric Verification Guard** (`verify_tool_results_text`) verifies that numeric literals and explicit units in AI responses match available deterministic tool results—though in default free-text mode a valid amount from tool results can still be assigned to the wrong metric in prose (opt-in strict mode via `claim_guard.py` binds values to metrics, documents, and reporting periods), so keeping long-range probabilistic ML models out of scope preserves auditable, deterministic outputs."*

### Question 2: "Why does FinGenie not calculate tax savings or recommend tax deductions?"
* **Core Architectural Defense:**  
  *"There are two definitive software engineering and legal barriers: **Information Asymmetry in Bank Narrations** and **Statutory Compliance Boundaries**.*  
  *Most fundamentally, **bank statements alone don't establish whether an expense qualifies for a deduction**. Bank narrations show payment settlement strings (such as UPI IDs or IMPS codes), not underlying legal tax invoices—a statement does not indicate whether a ₹20,000 transfer was a deductible operational business expense, a capital asset, or a personal gift, nor does it contain GSTINs or HSN codes. Without invoices and tax context, computing deductions is pure speculation.*  
  *In addition, tax advisory was only explored during initial brainstorming and crosses clear regulatory boundaries: personalized investment advice falls under **Regulation 3 of the SEBI (Investment Advisers) Regulations, 2013**, Chartered Accountant practice and statutory tax-audit certification are governed by the **Chartered Accountants Act, 1949** and Indian income-tax law (the **Income-tax Act, 2025** effective 1 April 2026, with transitional provisions under the **Income-tax Act, 1961** for earlier tax years), and authorized e-filing intermediaries operate under CBDT's **Electronic Furnishing of Return of Income Scheme, 2007**. FinGenie strictly follows requirement **FR-20**, functioning as an informational financial analysis platform while explicitly disclaiming statutory tax and investment advisory."*

### Question 3: "Why did you restrict uploads to CSV and XLSX instead of allowing scanned PDFs or mobile camera photos via OCR?"
* **Core Architectural Defense:**  
  *"Our stakeholder survey evaluated statement uploads generally (where users frequently interact with digitally generated e-statement PDFs from net banking), but it did not establish demand for physical scanned paper statements or camera photos.*  
  *Technically, even a single misread digit in OCR—such as confusing an '8' for a '0' or dropping a decimal point—can cause severe monetary errors and break our fundamental bank reconciliation equation ($\text{Opening} + \text{Inflows} - \text{Outflows} = \text{Closing}$) or balance sheet equality ($\text{Assets} = \text{Liabilities} + \text{Equity}$). Worse, reconciliation alone is not sufficient proof of correctness: **reconciliation can still pass if a credit and a debit are both overstated by the same amount**, which means **source-level review** remains essential to catch compensating errors.*  
  *Furthermore, OCR destroys our signature guarantee of **1-based source-row provenance (FR-09)**, because bounding boxes in scanned images cannot be reliably mapped to immutable spreadsheet row numbers.*  
  *Finally, almost all Indian bank statement PDFs are password-encrypted with users' personal PAN or Date of Birth. Handling encrypted PDFs would force us to collect and store user credentials, violating our privacy and security constraints (**NFR-04, NFR-08**). We solved this pragmatically by providing net-banking CSV/XLSX export guides, eliminating OCR transcription errors at zero OCR infrastructure cost."*

### Question 4: "What is the primary software engineering lesson your team learned from scoping out these features?"
* **Core Architectural Defense:**  
  *"The primary lesson is that **good software engineering is defined by knowing what to say 'NO' to**. Premature feature expansion (scope creep) without mathematical grounding or regulatory clarity produces brittle, unsafe systems. By establishing strict boundary conditions, MoSCoW prioritization, and deterministic decoupled AI architecture, our team delivered a robust, source-traceable financial analysis platform that users can genuinely trust with their money."*

---

## 8. Conclusion

The exclusion of multi-year forecasting, tax optimization, and paper OCR from FinGenie v1.0 represents a deliberate, principled engineering strategy rather than an omission of capability. By prioritizing **exact arithmetic precision (`Decimal`), absolute source-row auditability (`#row-142`), robust Indian banking compatibility, and deterministic calculation paired with tool-result numeric verification**, FinGenie delivers a production-grade financial analysis system that achieves maximum reliability. The boundary conditions and requirements established in this document provide a clear, unambiguous roadmap for their structured implementation in v2.0.
