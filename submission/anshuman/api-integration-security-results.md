# API integration, security and coverage results

## 1. Scope, baseline and observed results

Tester: Anshuman Bhagat. Local API/service integration, security, recovery and coverage evidence for the updated team allocation. This is input to the system, unit/coverage and non-functional compilers; it is not a deployed release acceptance approval.

Run: 03 December 2026, 12:43 IST. Actual environment: Python 3.14.7 on Windows. API: FastAPI TestClient/ASGI. SQL/RLS: real disposable PGlite. Supabase Auth/Storage transport: synthetic. Providers: mocked or deterministic offline fallback.

Base commit: 01348d72584e7aad98e7eb0913ca48ba7a193b89. Branch: test/anshuman-api-acceptance. The tested working tree includes uncommitted new tests/tooling. It is not identical to the clean base commit or an approved deployed release.

Source fingerprint: 3c549f2d5d3af45788f00671ce05f1f3f0c7abda6984b7c08aed41b552e9a42e. evidence/source-manifest.json lists the hashed Python source/tests/scripts, requirements, case definitions and migrations. Existing unchanged fixture data comes from the base commit; exported fixture hashes are in fixture-inventory.json.

| Check | Observed result |
| --- | --- |
| Default backend suite | 2,167 PASS; 0 failed; 0 skipped |
| Explicit parser/owned-analysis acceptance | 6 PASS; 0 failed; 0 skipped |
| Total executed test cases | 2173 PASS; 48 added since the clean baseline |
| Mapped local acceptance groups | 12 PASS; groups may share test cases and must not be summed as a separate test total |
| SQL and security | Eight SQL behavioral suites and catalog security audit passed |
| Quality/dependencies | Ruff lint/format, pip check and ten mounted API prerequisites passed |
| Hosted/live/performance | BLOCKED; no hosted requests, live AI or load/stress experiments executed |

The existing Starlette TestClient/httpx deprecation warning remains. The local verification process exits successfully; release_approved remains false. No production API/service source was changed to obtain coverage.

## 2. Statement and branch coverage

Scope: app/api/ and app/services/ only. Before: 1102/1131 statements (97.4359%), 250/272 branches (91.9118%). After: 1131/1131 statements and 272/272 branches, both 100%.

Whole backend app, separately: 6640/7191 statements (92.3376%), 2462/2890 branches (85.1903%). Combined coverage: 90.2887%. This is not 100% whole-project coverage and includes no frontend coverage.

The full app report contains 93 files, 83 with executable statements. Percentages are weighted from covered/total statements and branches, not averaged across files. Empty modules do not inflate the aggregate.

| API/service module | Statements | Branches | Before* |
| --- | --- | --- | --- |
| app/api/rate_limits.py | 28/28 | 4/4 | 100.00% |
| app/api/router.py | 23/23 | 0/0 | 100.00% |
| app/api/routes/ai.py | 57/57 | 10/10 | 98.51% |
| app/api/routes/auth.py | 8/8 | 0/0 | 100.00% |
| app/api/routes/dashboard.py | 15/15 | 0/0 | 100.00% |
| app/api/routes/health.py | 6/6 | 0/0 | 100.00% |
| app/api/routes/projections.py | 25/25 | 2/2 | 100.00% |
| app/api/routes/settings.py | 50/50 | 0/0 | 98.00% |
| app/api/routes/upload.py | 54/54 | 14/14 | 95.59% |
| app/api/routes/upload_attempts.py | 65/65 | 4/4 | 97.10% |
| app/api/routes/workspaces.py | 40/40 | 4/4 | 95.45% |
| app/api/workspace_dependencies.py | 28/28 | 0/0 | 100.00% |
| app/services/recovery_models.py | 20/20 | 6/6 | 100.00% |
| app/services/source_dependencies.py | 31/31 | 0/0 | 90.32% |
| app/services/source_errors.py | 10/10 | 0/0 | 100.00% |
| app/services/source_models.py | 61/61 | 18/18 | 97.47% |
| app/services/source_storage.py | 72/72 | 34/34 | 99.06% |
| app/services/upload.py | 146/146 | 36/36 | 97.25% |
| app/services/upload_attempt_models.py | 30/30 | 10/10 | 85.00% |
| app/services/upload_attempts.py | 45/45 | 6/6 | 90.20% |
| app/services/upload_recovery.py | 33/33 | 4/4 | 100.00% |
| app/services/upload_validation.py | 202/202 | 88/88 | 94.48% |
| app/services/workspace_analysis.py | 34/34 | 20/20 | 100.00% |
| app/services/workspace_dashboard.py | 32/32 | 6/6 | 94.74% |
| app/services/workspace_projections.py | 16/16 | 6/6 | 90.91% |

*Before is combined statement/branch coverage on clean main 01348d7 with SQL dependencies working and no skips. It is not Prince's different PR #7 run. Raw JSON/XML, the per-file CSV and baseline report preserve the actual gaps and counts.

## 3. Requirement-mapped local API results

Requirement/case references align with Rashi's published system-testing matrix on docs/system-design-testing-final. These rows are local API/component evidence. The CSV supplies input, steps, expected/actual results, tester, base commit, source fingerprint, evidence and defect/retest status for every group.

| Case | Requirement | Area / expected outcome | Actual tests | Status |
| --- | --- | --- | --- | --- |
| AN-API-001 | REQ-API-01 | Public health: 200 liveness; no external dependency | 1 selected; 1 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-002 | REQ-AUTH-01 | Verified authentication: 401 Bearer, verified UUID, or safe 503; no raw upstream details | 19 selected; 19 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-003 | REQ-UPL-01 | Upload boundaries: Valid saves only return 201; bad input fails before writes | 33 selected; 33 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-004 | REQ-ISO-01 | Two-user isolation: Foreign/missing IDs are indistinguishable and never invoke AI | 4 selected; 4 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-005 | REQ-PROJ-01 | Bank forecasts: 6000/3000/0; runway 3; six-month negative -9000; safe readiness/query errors | 68 selected; 68 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-006 | REQ-AI-01 | Chat contract and shared quota: Strict 422, verified response/disclaimer; actual Retry-After on application 429 | 72 selected; 72 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-007 | REQ-SET-01 | Preferences and scoped deletion: Preferences/source currency preserved; own old data revoked; other user survives | 36 selected; 36 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-008 | REQ-DASH-01 | Integrated saved workspace views: Consistent saved values/evidence; incomplete metadata withholds AI | 7 selected; 7 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-009 | REQ-GUARD-01 | Provider safety and numeric verification: Safe 429/502/503 without partial text; projections remain available | 8 selected; 8 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-010 | REQ-REC-01 | Interrupted upload and safe cleanup: Pending remains unavailable; original IDs retained; incomplete data cleans safely | 11 selected; 11 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-011 | REQ-REC-02 | Recovery consistency and conflict: No overwrite of verified data; conflict requires review; no leaked private context | 17 selected; 17 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |
| AN-API-012 | REQ-AUTH-02 | Dependency failure boundaries: Safe status/code; no parser/storage writes; no raw diagnostics | 6 selected; 6 passed; 0 failed; 0 skipped; 0 missing selectors | PASS |

The generator fails closed: a failed, errored, skipped or missing selector cannot become PASS. Seven runner tests check evidence classification and weighted coverage. The exact selected node IDs and parameter cases are retained in evidence/results.json and JUnit XML. No manual GUI or deployed outcomes are inferred from pytest.

## 4. Security, recovery and defect/retest interpretation

Identity and ownership: missing/malformed/expired synthetic credentials are denied; only the verified user ID selects data and quota. Foreign and missing workspace/attempt IDs have matching safe failures. Raw private diagnostics are absent from the public error envelope.

Upload boundaries: file type/size, CSV/XLSX structure, multipart field types and early client disconnect are checked. Corrupted required XML parts and duplicate worksheet coordinates cannot bypass bounds. Parsing/reservation/storage do not proceed after rejected input or access.

Provider boundary: controlled timeout, provider 429/500/503 and numeric verification failure return safe errors without partial unverified answers. Owned deterministic projections remain available during an AI failure. No live-provider success is claimed.

Recovery: lost upload/settlement responses retain original attempt/workspace/document IDs; pending documents withhold derived views; completed data and source bytes are protected; conflicts require review. Repeated cleanup/deletion preserves other-user data, Auth accounts and preferences in the disposable SQL harness.

White-box fault injection is explicit: three cases simulate an inconsistent multipart parser; one reader deliberately violates read(size); one archive adapter deliberately underreports expansion. Normal library checks reject/limit these conditions earlier. These tests exercise defense-in-depth guards and are not described as normal uploaded-file or hosted experiments.

| Record | Observed / retest | State |
| --- | --- | --- |
| COV-001 | 29 statements and 22 API/service branches missing before; new tests cover all scoped statements/branches without removing guards | CLOSED |
| EVD-001 | Report classification, missing selectors and weighted totals verified by seven tests | PASS |
| DOC-001 | Previously known calculator-contract physical-line wording differs from the parser's logical CSV-record convention; current API/release handoffs describe actual semantics | OWNER REVIEW |
| Product defects | No production defect was demonstrated in this local campaign. Initial new-test setup mistakes were corrected before final verification. | NONE OBSERVED |

The open documentation wording does not change saved source references. Its calculator owner should reconcile the shared contract. Do not call blocked infrastructure checks product defects, or infer that passing tests prove absence of all security issues. See defects-and-retests.csv for records and evidence.

## 5. Synthetic fixtures and Srujan handoff

Seven synthetic fixture entries are available: five existing CSV files plus two real XLSX variants. Expected values are specified independently; two additional parser/calculator checks verified the exported workbooks. See evidence/fixture-checks.json and fixture-inventory.json for complete paths and SHA-256 hashes.

| Fixture | Type / currency | Expected values |
| --- | --- | --- |
| synthetic_bank_statement.csv | bank_statement / INR | {"net_cash_flow": 2500, "closing_balance": 12500, "projection_error": "insufficient_history"} |
| synthetic_bank_layout_b.csv | bank_statement / USD | {"net_cash_flow": 11000, "closing_balance": 36000, "projection_error": "insufficient_history"} |
| synthetic_bank_statement_projection_history.csv | bank_statement / INR | {"net_cash_flow": -9000, "closing_balance": 9000, "forecast": [6000, 3000, 0], "runway": 3} |
| synthetic_balance_sheet_layout_a.csv | balance_sheet / INR | {"working_capital": 7000000, "current_ratio": 1.875, "projection_error": "unsupported_document_type"} |
| synthetic_balance_sheet_layout_b.csv | balance_sheet / USD | {"working_capital": 400000000, "current_ratio": 2, "projection_error": "unsupported_document_type"} |
| bank-projection-history.xlsx | bank_statement / INR | {"net_cash_flow": -9000, "closing_balance": 9000, "forecast": [6000, 3000, 0], "runway": 3} |
| business-balance-layout-b.xlsx | balance_sheet / USD | {"working_capital": 400000000, "current_ratio": 2, "projection_error": "unsupported_document_type"} |

No hosted accounts or workspaces have been seeded. token-a/token-b and fixed OWNER/OTHER UUIDs are local test doubles, not Supabase/JMeter credentials. The Postman collection and environment template contain no real passwords or tokens. The operator must privately arrange designated empty accounts, choose files and retain returned workspace IDs after approval.

srujan-test-setup.md describes private sign-in, seed-once requests, ownership assertions, expected values, normal read workloads, token refresh and actual rate-limit semantics. The collection excludes AI POSTs and destructive deletion. It is an unexecuted request template, not JMeter results.

Srujan's load/stress work must wait for an approved API URL, exact deployed SHA and agreed limits. Ten virtual users sharing two identities are not ten distinct users; per-user allowances are shared by UUID. Report expected 429s, cold starts and any separately authorized live AI timing distinctly. Never delete a shared tester's dataset.

## 6. Blockers, reproduction and handoff ownership

| ID / check | Owner | Reason |
| --- | --- | --- |
| HOST-001: Deployed two-user API/security/recovery/deletion | Anshuman/leader | User confirmed test API URL, deployed release SHA and private disposable-account setup are not ready. |
| HOST-002: Browser and deployed release acceptance | Frontend/Rashi/leader | No approved deployed release/browser evidence supplied; local API checks do not certify GUI. |
| HOST-003: Live provider verification | AI + Analysis/leader | Live credentials/authorization are outside this offline campaign. |
| PERF-001: JMeter load and stress campaigns | Srujan/leader | User explicitly requires waiting for approved test environment and limits. |

All four external groups remain BLOCKED. The user explicitly confirmed the hosted API and private account setup are not ready, and load/stress should wait for environment/limits. No placeholder URL was probed and no account credentials were collected here.

From backend, install requirements-dev.txt and existing SQL test dependencies, then run: python scripts/verify_api_acceptance.py. The wrapper uses verify_sprint3.py, adds branch coverage across the default and explicit acceptance suites, checks SQL/security/lint/dependencies and writes sanitized evidence. It performs only read-only Git inspection, never a branch/commit/push.

Evidence index: evidence/results.json; evidence/source-manifest.json; evidence/backend.xml; evidence/parser-owned-acceptance.xml; evidence/coverage.json and coverage.xml; evidence/api-service-coverage.csv; evidence/backend-coverage.txt; evidence/verification.log; api-test-matrix.csv; defects-and-retests.csv; fixture-inventory.json; requests/; srujan-test-setup.md.

Prince: take per-file API/service coverage and refresh the aggregate on the final merged release commit. Rashi: take the 12 local requirement-mapped groups plus explicit hosted blockers. Srujan: take security/recovery evidence, synthetic fixtures and authenticated-request setup; execute his own approved campaigns. Shreyav: coordinate deployment, release SHA, disposable accounts, limits and final acceptance sign-off.

The tested tree is currently uncommitted. The base SHA plus the source manifest identifies this run; do not relabel it as a later deployed SHA. After the human review/commit/merge, rerun the final release checks and refresh reports. Keep personal viva notes outside tracked submission evidence.

Acceptance disposition: LOCAL CHECKS PASS; HOSTED/GUI/LIVE-AI/PERFORMANCE NOT RUN; RELEASE NOT APPROVED.
