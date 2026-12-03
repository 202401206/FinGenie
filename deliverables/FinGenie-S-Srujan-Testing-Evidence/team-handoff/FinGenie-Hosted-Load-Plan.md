# FinGenie hosted load plan

Status: Awaiting private access to disposable accounts and seeded synthetic workspaces. No hosted performance requests have been sent under this plan.

| Item | Approved scope |
| --- | --- |
| API base | https://fingenie-api.onrender.com/api |
| Backend release | `2f529fefd9001fb7dbc5fdd1a52b1e529c800849` |
| Workload | Authenticated GET requests to dashboard, analysis, and transaction list for each assigned synthetic workspace |
| Stages | 1, 5, and 10 virtual clients, 60 seconds per stage |
| Pacing | One request every 2 seconds per client, with staggered starts and at most 5 requests per second across all clients |
| Run count | One initial campaign |
| Scope exclusions | Live AI, signup and email activity, uploads, deletion |
| Stress | Isolated local stack only, at most 20 virtual clients and five minutes. Hosted stress has no approval. |

## Before starting

1. Obtain disposable account access privately. Two separate accounts can support the ownership smoke check. To describe the highest stage as ten distinct users, use ten distinct accounts. Otherwise record the actual identity count and confirm that reuse is acceptable.
2. Confirm each account has a seeded synthetic workspace and obtain its expected figures and transaction data. Confirm the approved release still matches Shreyav’s record. Validate one request per route and account before starting the timed campaign. Stop if a response identifies the wrong workspace or returns unexpected financial values.
3. Keep credentials and session tokens in private local files outside the evidence package. Record only sanitized results.

## Rate, assertions, and stop decisions

- Rotate the three approved reads. Stagger clients so the 10-client stage stays within the total rate cap rather than starting requests all at once. Let each request finish or time out before the client can start another, and skip missed starts instead of trying to catch up.
- Check HTTP 200 and the expected response shape. Check workspace or document identity wherever the route returns it. Check expected financial values on dashboard and analysis and expected synthetic transaction content on the transaction list.
- Stop if unexpected errors exceed 5%, or read p95 exceeds five seconds for 30 seconds. Stop immediately on a crash, incorrect data, or an ownership or isolation failure. An explicit 429 is recorded separately, and retries are excluded from the initial run.
- Record achieved requests per second, counts, median, p95, errors, rate limits, release revision, and any early stop reason. Use about 30, 150, and 300 requests as scheduling estimates for the three stages, and report observed counts.
