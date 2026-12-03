# FinGenie testing handoff

Prepared by S Srujan for the IT314 release and coverage owners. Local mutation and performance evidence uses source revision `e08b026b961f5fbd5129f3909cf62f65e7a33990`. GitHub main has since advanced to `01348d72584e7aad98e7eb0913ca48ba7a193b89`. Shreyav identified backend commit `2f529fefd9001fb7dbc5fdd1a52b1e529c800849` as the deployed release. The latest local stress and mutation retests use that release code.

## Contributions and local results

| Assignment | Verified outcome | Evidence |
| --- | --- | --- |
| Mutation | Initial suite killed 15 of 16 selected mutants. The boundary regression killed the remaining mutant on retest. Zero invalid or timed-out mutants. | Mutation testing PDF and both mutation JSON files |
| Normal load | 384 authenticated dashboard and analysis requests at 1, 5, and 10 active users. Zero unexpected errors. At 10 users, p95 was 40 ms in the latest retest. | Normal-load JMX, phase JTLs and HTML |
| Stress and recovery | The latest paced run reached 40 active users, p95 165 ms and zero errors. The simultaneous-start run exceeded the local error gate at 15 users with 91 socket errors in 360 requests. Both five-user recovery checks passed. | Stress JMX, paced and burst evidence, health and recovery results |
| Local security and reliability | Ownership, shared AI request allowance, Retry-After, upload recovery, deletion, and provider-failure handling passed the selected checks. Eight SQL suites and the security catalog audit passed. | Case-level traceability CSV, backend JUnit and SQL logs |
| Coverage follow-up for Prince | Number Guard files measured 370/370 statements and 199/200 branches. The remaining branch is a fallthrough blocked by the calculation allowlist. The focused suite passed 360 tests and the full backend suite passed 2,154 with local test additions. | Coverage follow-up, Coverage.py JSON, and backend JUnit |

The stress host was a local component fixture with synthetic Auth and Storage and PGlite SQL. The burst result applies to that fixture. The deployed service, cold starts, live AI latency, and deployed browser compatibility require their own evidence.

## Acceptance handoff for Rashi

Use these entries when updating [PR #44](https://github.com/202401206/FinGenie/pull/44). Evidence paths refer to the local submission ZIP.

| Acceptance item | Status to record | Evidence and limits |
| --- | --- | --- |
| PERF-001 | Local campaign passed. The earlier hosted run stopped at five clients. The later five-client stage passed; ten-client pacing was invalid. | On `e08b026`, 2,424 paced requests passed across normal load, stress and recovery with zero errors or HTTP 429. p95 was 40 ms at 10 users and 165 ms at 40 users. The 40-user cap was reached without exceeding the provisional local stop criteria. Five-user recovery passed and the health endpoint returned HTTP 200 before and after it. See `evidence/local-retest/metrics.json`, phase JTLs and HTML dashboards. The separate simultaneous-start diagnostic recorded socket errors and recovered after the load fell. See `evidence/performance/burst-diagnostic/`. |
| HOST-002 | Local auth GUI evidence received, 9/9 passed. Deployed browser verification pending. | Shlok Patel tested frontend revision `cacfb5d` in desktop Chrome, Chrome mobile emulation and desktop Edge. The local app used simulated Auth and API responses. See `team-handoff/shlok-browser/` and the nine GUI case rows in `evidence/test-matrix.csv`. This covers authentication workflows. Wider GUI coverage still depends on the remaining owners’ evidence. |
| HOST-001 | Deployed API acceptance blocked. | Shreyav shared the frontend at [fingenie-web.onrender.com](https://fingenie-web.onrender.com). Shreyav gave the API base URL and deployed revision. Both disposable accounts signed in. Six own-workspace reads returned 200 and six cross-account reads returned 404. See the hosted results summary. |
| HOST-003 | Live AI verification pending. | The PR #7 and PR #46 AI evidence comes from local tests. Use the team’s approved live-provider configuration and capture results separately. |

## Latest retests on the release code

- **PERF-001 local retest:** 960 requests passed across 15- and 20-client stress phases and five-client recovery. Zero errors and zero 429 responses. The 20-client p95 was 139 ms and post-recovery health returned HTTP 200. See `evidence/release-local-stress/metrics.json` in the full ZIP or `JMeter-release-local-stress.json` in the acceptance handoff ZIP.
- **Mutation retest:** The initial suite caught 15 of 16 selected faults. With the numeric boundary test, all 16 were caught. See page 3 of the mutation PDF.
- **Hosted PERF-001:** The initial attempt stopped after a full-response assertion failed. The approved retest checked workspace identity and financial values directly. At one client, 31 of 31 requests passed. At five clients, 77 of 82 passed and five timed out without an HTTP response (6.10%); no returned response failed a financial or workspace assertion. The ten-client stage was unrun. The observed peak was five starts in a rolling second. See `evidence/release-hosted-retest/metrics.json` in the full ZIP.

## Release items to confirm

- **Leader:** The API URL, deployed revision, hosted load limits and isolated local stress limits are supplied. Review the interrupted campaign and decide whether to authorize a retest after the response assertion is diagnosed.
- **Anshuman and Dhaval:** Supply the sanctioned synthetic workspace and authenticated API setup for any staging run. Share available ownership, reliability, and fixture evidence.
- **Prince:** Use the per-file measurements in the coverage follow-up for the selected Number Guard files. Confirm the release SHA before merging them into the aggregate report.
- **Frontend owners:** Share the remaining GUI workflow evidence and confirm deployed browser results. Shlok’s local authentication checks are already included.

PRs [#19](https://github.com/202401206/FinGenie/pull/19), [#41](https://github.com/202401206/FinGenie/pull/41), and [#43](https://github.com/202401206/FinGenie/pull/43) are still open. The measurements above use the pinned main source plus local test additions. If a different commit becomes the release candidate, label these as candidate results and rerun the release checks on that commit.

## Final hosted load follow-up

- Five clients passed all 151 requests. p95 was 1,852 ms and the peak was five starts per rolling second.
- Ten clients returned 190 correct responses with p95 3,871 ms. One rolling second contained six starts, so this stage is invalid for load acceptance. No HTTP errors or 429s were observed in either stage.
- The previous five-client timeout result remains in the evidence and the cause remains unconfirmed. The newer local comparison passed 155/155 at five clients and 281/281 at ten clients.
- The deployed browser smoke note now records scoped passes for sign-in, Dashboard, Ledger, Summary generation and Chat. Hosted write coverage and live provider confirmation remain separate.
