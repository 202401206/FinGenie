# FinGenie hosted load follow-up

3 December 2026 IST. Target: fingenie-api.onrender.com/api. Two disposable accounts with synthetic workspaces. Only dashboard, analysis, and transaction reads. The previously reported backend revision was 2f529fe; the live revision was not independently verified during this follow-up.

| Clients | Request assertions | p95 | Pacing | Verdict |
| --- | --- | --- | --- | --- |
| 5 | 151/151 passed | 1.85 s | Peak five starts per rolling second | Pass |
| 10 | 190/190 passed | 3.87 s | Six starts in one rolling second | Invalid pacing, not a compliant pass |

Zero request errors and zero HTTP 429s in both stages. The ten-client rate exception was found after the stage in the raw JMeter timestamps. The first six samples started within 946 ms. The earlier five-client timeout result is retained separately and its cause remains unconfirmed.

Use metrics.json for the details. The JTL files contain the per-request measurements. No credentials or raw financial data are included.
