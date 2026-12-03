# Local testing review

Reviewed against S Srujan's assignment in FinGenie-Team-Work-Allocation.pdf. Application source remains `e08b026b961f5fbd5129f3909cf62f65e7a33990` with local testing additions. Nothing was committed, pushed or sent to teammates during this review.

## Improvements made

The local performance runner now stops escalation when normal load fails, when a stress gate is exceeded, or when rate limiting appears. HTTP 429 counts remain separate from unexpected errors. Error percentages use unrounded counts for the stop decision.

The runner saves its results after each phase and retains failure details if JMeter fails. It attempts reduced-load recovery even when the first health probe fails, then checks health again after recovery. Failed recovery produces a failed campaign result and a nonzero exit code. It rejects result directories containing old evidence, preventing accidental appending to earlier JTL files. Empty request logs now produce a clear error.

Sixteen deterministic tests exercise these policies, including timeouts, health failures, HTTP 200 responses with failed assertions, rate limits and the exact 1% gate boundary. These tests simulate runner outcomes. They do not make live Groq calls or claim new performance measurements.

## Verified results

- Full local backend suite: **2,170 passed**, one existing Starlette/httpx deprecation warning. Evidence: `backend-tests.txt` and `backend-junit.xml`.
- Runner policy tests: **16 passed**, included in the full count.
- Changed Python files pass Ruff lint and formatting checks. Git whitespace checks pass.
- Recomputed all seven paced phases and all five burst phases from raw JTL files. Every saved metric matched.
- Checked the mutation outcomes against the recorded source hashes. Initial campaign remains 15/16 killed and the boundary retest 16/16.
- Confirmed historical JUnit counts of 2,123, 2,154 and 2,222 for their respective source/test combinations. These are separate runs and must not be added together.
- Every file in the original submission hash manifest matches. The original ZIP passes its integrity check with 1,587 entries.

The audit is reproducible with `python audit_evidence.py` from this directory. It expects the existing local workspace layout. See `evidence-audit.json` for the individual checks.

## Which version to use

The corrected runner is in `work/assignment/repo/backend/performance/run_campaign.py` under the workspace root. Its tests are in `backend/tests/performance/test_campaign.py`. Copies accompany this review. The original PDFs and ZIP are preserved as the evidence snapshot of the runs they describe. Their older runner is historical; use the corrected local runner for future campaigns. No new JMeter campaign was executed in this review.

For future reproduction of the original 2,123-test result, copy both test files from the original package's `unit/` directory into `backend/tests/ai/`, as well as the mutation boundary regression. The original README only explicitly lists the mutation regression. Later coverage and runner tests increase the test count and should be identified separately.

The combined-PR compatibility patch remains in `../combined-pr-check/`. It was tested against a combined tree and is not applied to this older main checkout. Do not describe that combined-tree result as a test of the pinned main snapshot.

## Remaining assignment limits

The PDFs accurately describe local candidate results. They are not final deployed release evidence. A confirmed release SHA and staging URL, an agreed stress limit, real-browser results and the other owners' security/reliability evidence remain pending. Live provider timing and cold-start behavior were not measured here. The short read-only performance campaign does not establish capacity for upload, chat or summary workloads, or sustained operation.

The 100% mutation score applies only to the 16 selected faults. The 31-case coverage follow-up reaches 370/370 statements and 199/200 branches across three selected files, not whole-project coverage. Prepared coverage and handoff materials have not been sent to Prince or the team.
