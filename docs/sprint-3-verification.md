# Sprint 3 backend verification

## Scope and current result

Checked on 1 December 2026 after release branch merge `e594404`, which includes
Sprint 3 integration `b3020c7` (projection fixes and the reviewed API routes).
This document records S3-S3. S3-S1 introduced the combined workflow tests;
S3-S2 prepared the managed deployment configuration.

| Check | Result |
| --- | --- |
| Full backend suite | 1,722 passed, zero skips |
| Explicit parser and owned-analysis acceptance | Six passed, zero skips |
| PostgreSQL behavior and ownership | All eight SQL suites and catalog security audit passed |
| Python consistency | Ruff lint/format across the backend and `pip check` passed |
| Mounted API prerequisites | All ten passed |
| Workflow syntax | `actionlint` passed |
| Frontend compatibility in this checkout | 45 tests, ESLint and production build passed |
| Real Supabase Auth, database and private Storage | Two-user synthetic checks passed through a local Uvicorn process |

These local results do not substitute for the new commit's GitHub checks.
Live Groq, a deployed Render process and browser acceptance were not tested.
No migration, hosted Auth setting or public endpoint contract changed here.

## Run the offline checks

Install `backend/requirements-dev.txt` into a Python 3.11 environment and use
Node 24 for the SQL harness. From the repository root:

```bash
npm ci --prefix supabase/tests --ignore-scripts
```

From `backend/`, with that Python environment active:

```bash
python scripts/verify_sprint3.py
python scripts/verify_sprint3.py --readiness-only
```

The first command reuses the strict Sprint 2 runner for the full suite,
lint/format, dependency consistency, SQL behavior/security and the two explicit
acceptance modules. It rejects empty, skipped or failed test reports. Child
checks clear live Supabase/Groq configuration and use disposable local SQL.
All backend scripts are now included in local Ruff checks, matching CI.

The second command only inspects mounted prerequisites. It checks the existing
seven Sprint 2 prerequisites plus dashboard GET, chat POST and projections GET.
Each added route must depend on verified authentication and the owned workspace
repository. Route presence alone is not behavioral or hosted evidence.

Either command accepts `--report PATH` for a JSON report. Exit status is `1` for
failed local checks, `2` for missing API prerequisites, and `0` when the requested
scope passes. The report always identifies hosted/live-provider checks as
`not_run` and sets `release_approved` to `false`; this CLI cannot approve a
release. CI already runs the full checks separately, so its final prerequisite
step uses `--readiness-only` to avoid repeating them.

## Combined workflow regressions

`backend/tests/integration/test_sprint3_workflows.py` now has twelve cases using
the actual CSV/XLSX parsers, repositories, migrations and disposable PGlite
PostgreSQL/RLS harness. Auth and Storage HTTP are synthetic; summary/chat use
the real deterministic offline implementations. No hosted credentials are used.

| Sequence | Expected behavior |
| --- | --- |
| Bank/balance uploads in CSV and XLSX | Library, details, transactions, analysis, dashboard and offline answers agree; bank history of one month and balance documents reject projections with the appropriate 409 |
| Complete three-month bank history in both formats | Projection balances are 6,000, 3,000 and zero, runway is three months, and evidence retains the saved document and worksheet |
| EUR preference followed by repeated reads | Source INR/USD values, source bytes and derived results stay unchanged; no implicit conversion |
| Foreign/missing workspaces and deletion | Uniform 404s include projections; AI is not constructed for denied reads; deleted IDs become inaccessible and other-user data survives |
| Failed save/cleanup and repeated recovery | Analysis, dashboard, projections and AI stay `document_not_ready` until the original failed attempt is cleaned |
| Missing currency metadata | Upload remains available; analysis/dashboard expose insufficient data and AI does not fabricate amounts |

Run the focused module with:

```bash
python -m pytest tests/integration/test_sprint3_workflows.py -q --strict-markers
```

The existing projection pipeline, calculator, API and recovery test modules
provide additional detailed coverage. Ten runner regressions separately check
missing routes/dependencies, exit statuses and reports that cannot claim hosted
or release success.

## Hosted acceptance performed

The 1 December run used the FinGenie development project with its eight existing
migrations and two explicitly authorized, initially empty disposable accounts.
Application requests used ordinary password sign-in, verified caller JWTs and
the project's public key. Ownership and existing RLS remained active. A separate
read-only operator query confirmed the final cleanup counts.

The API was a real loopback Uvicorn process connected to hosted Auth, database
and private Storage. Groq was explicitly unconfigured. Thus this is hosted
service integration evidence, not evidence of a public deployment or live AI.

Thirteen recorded check groups covered:

- Both confirmed users authenticate; tokenless identity is denied.
- Bank CSV and XLSX upload/read/dashboard/ledger/offline-answer/forecast flows
  retain source evidence. The default forecast is 6,000/3,000/zero; a six-month
  horizon reaches -9,000 and retains negative values.
- Balance Layout A CSV and Layout B XLSX expose the correct scaled INR/USD
  values and reject transaction/projection requests as unsupported.
- Foreign and missing derived reads give equivalent 404s; private source
  downloads are denied to the other user.
- Display preferences do not convert source currency or alter forecasts.
- Bank and balance finalization really commit, then a controlled transport fault
  hides the successful response. After an actual API process restart, repeated
  recovery preserves the original workspace/document IDs and source hashes.
  Balance receipts retain `transaction_count=0`.
- Unfinished bank and balance uploads withhold derived reads. An injected
  Storage cleanup failure stays pending; repeated recovery later cleans only
  the unfinished upload and returns no completed receipt.
- Short/partial history, missing currency and unresolved numeric rows block
  forecasts with the appropriate readiness errors. Unreliable balances withhold
  chat without hiding the uploaded document.
- Eleven summary/chat requests in one quota window admit exactly ten and reject
  one with 429 and a positive `Retry-After`. The quota is shared between the two
  actions. This verifies the configured single-process limiter, not a durable
  or distributed quota; process restart resets it.
- Explicit financial-data deletion is idempotent, revokes old workspace reads,
  preserves the other user's files and both Auth accounts, and allows fresh
  login. Original preferences were restored. Final counts: two Auth accounts,
  zero test workspaces, zero attempts and zero private source objects.

The normal upload/read/deletion requests used the running API. Fault injection
used the real hosted services with only the specified transport response or
cleanup failure overridden. Unknown or conflicting results must remain pending
for review; a timeout never justifies blanket cleanup or a replacement upload.
Detailed scripts, synthetic IDs/hashes and operator evidence remain ignored in
`local-only/Sprint 3/`; no passwords or tokens belong in tracked reports.

## Repeat on the deployed host before release

Follow [backend deployment](backend-deployment.md) and record the deployed SHA,
origin, Python version and health/CORS results. Run synthetic two-user checks
against that API URL: upload both formats/types, verify views/evidence/forecasts,
deny foreign/missing reads, recover pending original IDs after restart and
confirm scoped deletion. Use only explicitly designated test accounts; inspect
them first and stop if they contain existing data. Keep credentials local.
Use isolated fault injection for failure paths; do not disrupt a shared service.

Test Groq separately with authorized server credentials and synthetic documents.
Record live success, evidence validation and safe provider failures separately
from offline fallback. Finish browser acceptance and frontend contract review
against the intended release commit.

Two known findings remain outside this backend test change: Supabase reports
[leaked password protection disabled](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection),
and the frontend lockfile audit reported the critical
[cross-spawn Windows command-injection advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m).
Passing tests/build do not clear those findings. The existing TestClient
deprecation and Vite large-chunk warnings also remain.

This branch has the merged backend dependencies, but the latest frontend `main`
was not incorporated for browser acceptance. Recheck the final combined release
commit and its own CI before merging. S3-S4 supplies the final frontend/release
handoff and tracks any outstanding deployment/provider decisions.
