# FinGenie testing evidence

Prepared by S Srujan for IT314 on 3 December 2026 IST. The application source is pinned to `e08b026b961f5fbd5129f3909cf62f65e7a33990`, a local candidate from `main`. Confirm the final release SHA with the team before treating the evidence as release evidence.

## Reports and raw evidence

- **Mutation testing PDF** covers 16 selected single-expression faults. `evidence/mutation/initial.json` and `regression.json` retain the baseline, outcomes, source hashes, and failed test names. The runner came from PR #19 at `2e52520`, with a local NG03 match correction for the current source.
- **Non-functional testing PDF** covers separate normal-load and stress campaigns, recovery, and supporting security and reliability checks. Each JMeter phase has a raw JTL, console log, and HTML dashboard. `evidence/performance/burst-diagnostic/` retains the separate zero-ramp run, its socket errors, and its recovery evidence. Open each phase's `index.html` from its HTML report directory.
- **Evidence matrix** maps local test IDs to expected and actual outcomes. `evidence/checks/` holds backend and verification JUnit, test transcripts, the SQL audit, and selected Number Guard coverage.

## Selected module coverage

The AI tests passed 329 cases after adding the three scoped Number Guard boundary cases in `unit/`. Coverage reports 100% for `number_guard.py` (90 statements and 44 branches), 94% for `claim_guard.py`, and 90% for `analysis_evidence.py`. This is selected-module coverage. The full backend suite passed 2,123 tests.

## Reproduce locally

1. Check out the SHA above in a clean clone. Install the development dependencies from `docs/setup.md` and run `npm ci --prefix supabase/tests` at the repository root.
2. Copy `mutation/run_mutation_testing.py` into `backend/scripts/` and `mutation/test_number_guard_mutation_regression.py` into `backend/tests/ai/`. Run the commands in the mutation PDF from `backend/`.
3. Copy `local_server.py` and `run_campaign.py` from `evidence/performance/` into `backend/performance/`. With the backend environment active, start the fixture in one terminal from `backend/`.

   ```text
   PYTHONPATH=. python performance/local_server.py --port 8797 --fixtures /absolute/new/path/users.csv
   ```

4. In a second terminal, create a fresh results directory and copy `normal-load.jmx` and `stress.jmx` into it. Run the campaign from `backend/`.

   ```text
   python performance/run_campaign.py --jmeter /absolute/path/to/jmeter --port 8797 --fixtures /absolute/new/path/users.csv --output /absolute/new/results-directory
   ```

To reproduce the burst diagnostic, use its retained JMX files with JMeter's `-Jramp=0` and `-Jloops=12`. The harness binds to loopback and creates synthetic credentials and workspaces at startup. The fixture CSV stays outside the evidence package. The performance results cover authenticated dashboard and analysis reads on the local component fixture. Signed browser evidence, hosted cold starts, deployed acceptance and current live AI latency were outside this run.

## Local handoff update

The non-functional PDF records the revised runner retest and teammate evidence. Use evidence/local-retest/run_campaign.py for future paced runs. Copy both unit test files from unit/ to backend/tests/ai/ along with the mutation regression to reproduce the original backend count. The original campaigns retain their own measurements. The test matrix separates initial results, retests, teammate results, and blocked checks.
