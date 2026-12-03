# Hosted load retest: timeout investigation

Service: fingenie-api on Render
Test backend revision: 2f529fefd9001fb7dbc5fdd1a52b1e529c800849
Date: 3 December 2026

## What the client recorded

The one-client stage passed 31/31. At five clients, 77/82 passed and five received no HTTP response before a read timeout. There were no HTTP 429s. The final successful response finished at 20:58:22.240 IST. All five timed-out requests were started before the first timeout was recorded. The ten-client stage was not run.

| Route | Request start (IST) | Timeout recorded (IST) | Elapsed |
| --- | --- | --- | ---: |
| Dashboard | 20:58:21.044 | 20:58:29.344 | 8,300 ms |
| Analysis | 20:58:21.533 | 20:58:29.622 | 8,089 ms |
| Transactions | 20:58:21.831 | 20:58:30.177 | 8,346 ms |
| Transactions | 20:58:22.052 | 20:58:30.184 | 8,132 ms |
| Analysis | 20:58:22.271 | 20:58:30.075 | 7,804 ms |

The cluster spans all three routes. The JMeter data establishes client-side read timeouts, but does not identify a backend restart, a resource limit, a slow upstream dependency, or a network fault.

## Logs needed to continue

Export the Render service logs and events for 20:57:45–20:59:00 IST (15:27:45–15:29:00 UTC). Include backend access and error entries, restarts or deploy events, CPU/memory or request metrics if available, and Supabase timeout entries if present. Redact authorization headers and account data. If request logs are unavailable for that period, identify which evidence is missing.

Once the cause is established, use the agreed read-only workload and stop rules. Run five clients first and move to ten only if the five-client stage passes. Keep the failed result in the report.

## Team leader follow-up

On 3 December 2026 at 23:28 IST, Shreyav reported seeing no errors or resource spikes around the requested window and asked to keep the cause unconfirmed. The deployment timeline showed the service going live before the timeouts and another deployment starting afterward, with no restart shown in the timeout window. This does not identify a cause.

A later single request to the public API health endpoint returned `{"status":"ok","service":"fingenie-api"}`. That confirms reachability at the time of the smoke check. The recorded performance verdict remains one client passed, five clients stopped at five timeouts out of 82 requests, and ten clients unrun. No additional hosted load was started at the time of that observation.

## Isolated local comparison

The same paced read-only workload was run against a loopback copy of the release revision, using two synthetic workspaces. At 5 clients, 155 requests passed with p95 31 ms and zero errors. At 10 clients, 281 requests passed with p95 31 ms and zero errors. This comparison did not reproduce the timeouts locally. The deployed timeout cause and hosted verdict are unchanged. See `../local-paced-comparison/metrics.json`.

A later hosted follow-up passed at five clients. At ten clients, all responses were correct, but one rolling second contained six starts. That stage is invalid for pacing compliance. The cause of the earlier timeouts remains unconfirmed. See the hosted follow-up evidence.
