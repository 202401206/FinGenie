# FinGenie testing handoff

S Srujan | IT314 Software Engineering | Group 18

## Start here

1. `FinGenie-Mutation-Testing.pdf` explains the selected mutation tests and the release retest.
2. `FinGenie-Non-Functional-Testing.pdf` explains local load, stress, recovery, and browser results. Pages 6–7 cover the earlier hosted retest and the latest follow-up.
3. `evidence/test-matrix.csv` maps each test ID to its outcome and supporting file.
4. `team-handoff/FinGenie-Testing-Handoff.md` summarizes what the acceptance report should record.

## Results for the group

| Check | Verified outcome |
| --- | --- |
| Mutation retest on `2f529fe` | All 16 selected faults detected after adding the NG07 boundary test. |
| Isolated local stress and recovery on `2f529fe` | 960 requests passed. Five-client recovery passed and health returned HTTP 200. |
| Deployed two-account ownership | Both disposable accounts signed in. Six own-workspace reads returned HTTP 200 and six cross-account reads returned HTTP 404. |
| Earlier hosted read-only retest on `2f529fe` | At 1 client, 31/31 passed. At 5 clients, 77/82 passed and five timed out (6.10%). The 10-client stage was unrun. Every returned response passed workspace and financial assertions. |
| Latest hosted load follow-up | 5 clients passed 151/151. All 190 responses passed at 10 clients, but one rolling second had six starts. The ten-client stage is invalid for pacing. |
| Local paced comparison on `2f529fe` | 155/155 at 5 clients and 281/281 at 10 clients. No errors. |
| Local authentication GUI evidence | Shlok’s nine checks passed in Chrome and Edge, including Chrome mobile emulation. |

PERF-001 remains incomplete at the ten-client stage. The latest hosted run is in `evidence/release-hosted-final-check/`. The earlier five-client timeout run remains in `evidence/release-hosted-retest/`. Each folder includes metrics, raw JMeter logs and HTML dashboards. `SHA256SUMS.txt` records file checksums.

GitHub: [Reports and evidence (PR #19)](https://github.com/202401206/FinGenie/pull/19), [Number Guard tests (PR #41)](https://github.com/202401206/FinGenie/pull/41), [Number Guard fixes (PR #43)](https://github.com/202401206/FinGenie/pull/43), [Local JMeter harness (PR #53)](https://github.com/202401206/FinGenie/pull/53).
