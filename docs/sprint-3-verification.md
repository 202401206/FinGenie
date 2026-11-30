# Sprint 3 backend verification

## S3-S1: combined workspace regression coverage

Added on 30 November 2026 on `feature/backend-sprint-3-release`, starting from
merged Sprint 2 `main` at `e3188b5`. This first slice can run before the new
projection calculator and endpoint are integrated.

`backend/tests/integration/test_sprint3_workflows.py` checks complete sequences
through existing mounted endpoints rather than implementing another route or
replacing the owned reader. It uses the real CSV/XLSX parsers, repositories,
migrations and disposable PGlite PostgreSQL/RLS harness. Auth and Storage HTTP
are synthetic. Summary and chat use explicitly unconfigured providers and their
real deterministic offline implementations. No hosted credentials or LLM calls
are required.

The ten cases cover:

| Sequence | Cases | Expected behavior |
| --- | ---: | --- |
| Upload to library/details/transactions/analysis/dashboard/summary/chat | 4 | Bank and balance documents, CSV/Layout A and XLSX/Layout B, consistent values and document evidence |
| Preference change followed by the same workspace views | Included above | EUR display preference does not convert source amounts or change INR/USD calculations and prose |
| Two users, foreign/missing reads, deletion and a fresh upload | 2 | Uniform workspace 404s; deleted data becomes inaccessible across all views; the other user's data remains; an old deletion key cannot remove new data |
| Failed save/cleanup followed by repeated recovery | 2 | Derived views stay `document_not_ready`; AI is not invoked; cleanup removes the original failed attempt's source and workspace |
| Missing currency metadata | 2 | Analysis/dashboard report insufficient data while summary and chat return `analysis_not_ready` without invoking AI |

Additional assertions check that read/AI actions leave financial rows and source
bytes unchanged, that bank transactions agree with reported net cash flow, that
balance transactions remain unsupported, and that source references identify the
saved document. Metadata gaps remain valid uploads rather than fabricated zeros.

The fixture clears only its disposable database between cases and restores app
dependency/provider overrides afterward. It does not truncate a hosted project.
The existing rate limiter remains active with its normal settings.

## Run the checks

Install the existing backend development requirements in its Python environment.
From the repository root, ensure the pinned SQL test dependencies are installed:

```bash
npm ci --prefix supabase/tests --ignore-scripts
```

From `backend/`, with that Python environment active:

```bash
python -m pytest tests/integration/test_sprint3_workflows.py -q --strict-markers
python scripts/verify_sprint2.py
```

The existing strict verifier runs the full default backend suite, Ruff,
dependency consistency, all eight SQL suites, the catalog audit and both
explicit parser/owned-analysis acceptance modules. It rejects skipped/empty/
failed reports. It clears live Supabase/Groq settings for child checks.
The new workflow module is discovered by the normal suite and existing CI;
no workflow change or separate service is needed to run it.

On 30 November 2026, this checkout passed 1,435 default backend tests plus six
explicit acceptance tests, with zero skips. All eight SQL suites, the catalog
audit, Ruff lint/format, dependency consistency and seven existing API
prerequisites passed. The focused workflow module passed all ten cases. One
existing Starlette TestClient deprecation warning remains. These are local
results; the new commit must pass its own GitHub workflow after push.

## Integration and release boundaries

These are local component integration tests, not browser, deployed-process,
hosted Auth/Storage or live Groq acceptance evidence. The earlier
[Sprint 2 hosted results](sprint-2-verification.md) have their own scope and date.

Anshuman's Sprint 3 chat-validation changes and Dhaval's calculator were not in
this checkout when this slice was prepared. Run these regressions again after
their reviewed PRs reach `feature/backend-sprint-3`.

Final Sprint 3 verification must add real upload/read/projection coverage once
the calculator and mounted endpoint are available. It must check history
eligibility, exact forecast/runway values, owner/foreign access and deletion.
There is no placeholder projection route, fake calculator or skipped projection
test in S3-S1. The remaining deployment configuration, hosted two-user tests,
provider verification and frontend/release handoff stay in the later milestones.

Each new push/PR needs its own green GitHub checks and normal review. Personal
results, credentials and viva notes stay in ignored `local-only/Sprint 3/`.
