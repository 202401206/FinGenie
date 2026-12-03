# Anshuman: API acceptance and evidence package

Prepared from main base `01348d72584e7aad98e7eb0913ca48ba7a193b89` plus the
tested, uncommitted changes on `test/anshuman-api-acceptance`. The exact run
and source fingerprint are in [results](evidence/results.json) and the
[source manifest](evidence/source-manifest.json). No application code was changed.

## Results and files

- [PDF report](api-integration-security-results.pdf) and
  [editable Markdown](api-integration-security-results.md).
- [API matrix](api-test-matrix.csv): 12 local groups mapped to Rashi's case IDs,
  with requirements, inputs, steps, expected/actual result, status and evidence.
  Groups overlap; their selected-test counts are not a second total.
- [Defect/retest register](defects-and-retests.csv): coverage closure, evidence
  integrity, one known documentation wording issue and four external blockers.
- [Per-file API/service coverage](evidence/api-service-coverage.csv),
  [scope summary](evidence/coverage-summary.json),
  [full app text](evidence/backend-coverage.txt),
  [JSON](evidence/coverage.json) and [XML](evidence/coverage.xml).
- [Baseline report](evidence/baseline-coverage.txt) and
  [baseline summary](evidence/baseline-summary.json).
- [Default-suite JUnit](evidence/backend.xml),
  [explicit acceptance JUnit](evidence/parser-owned-acceptance.xml) and
  [full verification transcript](evidence/verification.log).
- [Srujan's setup](srujan-test-setup.md), [fixture inventory](fixture-inventory.json),
  [XLSX checks](evidence/fixture-checks.json), [request collection](requests/synthetic-setup.postman_collection.json)
  and [EMPTY private environment template](requests/private-template.postman_environment.json).

Observed: **2,167 default backend cases + six explicit acceptance cases passed,
zero failures/skips**. Eight SQL suites, catalog security, Ruff, dependencies and
ten API prerequisites passed. There are 48 added tests, including seven tests
which stop the evidence builder falsely passing missing/skipped/failed cases.

Scope `app/api/` + `app/services/`: **1,131/1,131 statements and 272/272 branches,
both 100%**. Clean-baseline coverage was 97.4359% statements / 91.9118% branches.
This includes labeled dependency-fault tests for defensive guards normally
preempted by library checks. Whole-backend combined coverage is **90.2887%**
(92.3376% statements / 85.1903% branches); no frontend coverage is claimed.
Prince must rerun the aggregate on the final merged release commit.

## Reproduce

From the repository root, with Node/npm installed:

```powershell
npm ci --prefix supabase/tests --ignore-scripts
```

From `backend/`, using the project environment:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe scripts/verify_api_acceptance.py
```

The runner reuses strict `verify_sprint3.py` and enables whole-app branch coverage.
It clears live Supabase/Groq/Gemini values in child processes. The tests use
synthetic HTTP transports and disposable SQL; it makes no hosted test requests.
It performs read-only Git inspection and no Git writes. Generated reports state
the actual base SHA, dirty-tree state, timestamp and source hashes.

The full app JSON/CSV are the portable per-file mappings. Machine-specific
paths/hostnames are redacted in exported logs/XML. The original coverage database
and scratch reports stay ignored under `test-results/anshuman/`.
A later rerun overwrites the raw evidence and matrix; refresh the narrative/PDF
against the new result before publishing it. Do not relabel this run as a
different merged/deployed commit. Existing fixture input files remain unchanged
from the base commit; exported workbooks have their own SHA-256 inventory.

## Handoffs and pending work

- Prince: per-file API/service data, source/test fingerprint and merged test changes.
- Rashi: local API groups/results plus explicit blocked hosted acceptance.
- Srujan: local security/recovery results and synthetic setup; he owns JMeter
  load/stress and mutation campaigns.
- Shreyav: deployed release SHA/URL, private empty disposable accounts, approved
  environment/limits and release acceptance/sign-off.

The user explicitly confirmed hosted setup is not ready. Hosted two-user checks,
browser acceptance, live providers and load/stress are **BLOCKED / NOT RUN**.
No passwords/tokens are included and no real accounts/workspaces were created.
Do not execute the external collection until its environment and scope are
approved. Keep populated environments private and never use deletion on a
shared testing account.
