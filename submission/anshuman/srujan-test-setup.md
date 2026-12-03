# Synthetic test setup and security/recovery handoff

**Status: hosted setup and performance campaigns are BLOCKED.** The leader has
not supplied an approved API URL, deployed release commit, private disposable
account sign-ins or environment limits. No real accounts/workspaces were created
and no hosted requests, load, stress or live-provider calls were made.

## What Srujan can use now

- [Fixture inventory](fixture-inventory.json): five existing synthetic CSVs and
  two generated real XLSX variants, file hashes and independently specified answers.
- [Postman collection](requests/synthetic-setup.postman_collection.json) and
  [empty environment template](requests/private-template.postman_environment.json).
- [API/security results](api-integration-security-results.md), the
  [test matrix](api-test-matrix.csv) and raw [results](evidence/results.json).
- Existing [API contract](../../contracts/api/README.md),
  [rate-limit rules](../../docs/rate-limits.md) and
  [release handoff](../../docs/sprint-3-release-handoff.md).

The fixed OWNER/OTHER UUIDs and token-a/token-b in pytest are only identities in
the disposable SQL/MockTransport harness. They cannot log in to Supabase, seed a
running API or authenticate JMeter.

## Once the leader confirms the environment

1. Record the exact API URL and deployed release SHA. Confirm scope, concurrency,
   request mix, ramp-up, duration, latency/error stop limits and recovery observation.
   Use an isolated approved local/staging environment for stress.
2. Obtain two explicitly designated empty disposable Auth accounts privately.
   Do not reuse real/shared student accounts. Reserve separate accounts for
   deletion/fault-injection experiments so they cannot erase a load-test dataset.
3. Import the collection and EMPTY environment template. Fill values only in a
   private local environment: api_base_url includes /api; supabase_url does not.
   Use the project's public/publishable key, never a service-role or Groq key.
   Do not export or commit populated passwords, access/refresh tokens or environments.
4. Run each private sign-in manually. The collection keeps short-lived tokens and
   verified user IDs only in the local environment, without logging them. When a
   token expires, sign in again; do not weaken Auth or distribute a stale JWT.
5. Select files manually in the seed requests. Create owner A's projection bank,
   owner B's separate bank, and optionally A's business balance XLSX once.
   Each 201 stores the returned workspace ID in the local environment.
   Verify A's projection is 6000/3000/0, runway 3, and B cannot read A's workspace.
   Retain a private mapping of real test user/workspace IDs and fixture hashes.
6. Translate the approved read-request subset into JMeter. Use Header Manager for
   Authorization: Bearer plus each user's current token. Add response assertions
   for status, expected workspace/document and relevant content. Disable sign-in,
   upload and seeding inside the timed loop unless explicitly part of the workload.

The collection is a request/assertion template, not a completed JMeter experiment.
It contains no AI POSTs or destructive cleanup. Two accounts support a two-owner
smoke check; ten virtual users over two identities are not ten distinct users.
Ask for a larger disposable account pool if the design requires distinct owners.
Auth latency, cold starts and any approved live AI must be reported separately.

## Rate limits and outcomes

Workspace/ledger/analysis/dashboard/projection GETs do not consume the AI/upload
allowances. By default, summary/chat share 10 admitted attempts per verified user
per 60-second fixed window; uploads have a separate 5-attempt window.
Multiple tokens/virtual users for one UUID share that UUID's allowance.
An intentional 429 with positive Retry-After is an expected policy result, not
automatically a capacity failure. Do not mix expected rejections into unexplained
error rates. Provider 429 may omit Retry-After. Limits are one-process memory and
reset on restart; this is not a distributed-quota guarantee.

Srujan owns both normal-load and separate above-normal stress campaigns.
Wait for the leader's approved environment/limits before either campaign. Record
throughput, latency, error assertions, ramp-up, achieved limit (or not reached),
and recovery after reducing load. This package claims none of those results.

## Security and recovery evidence available

The local matrix points to actual tests for verified identity, uniform
foreign/missing 404s, invalid inputs, private source ownership, safe provider
errors, Number Guard failures and shared cooldown. SQL/RLS is real and disposable;
Auth/Storage HTTP is synthetic and providers are mocked/offline.

Lost-reply and cleanup tests retain original attempt/workspace/document IDs,
preserve verified completed data, withhold reads of pending documents, require
review on conflict, and let an authorized retry clean only the unfinished attempt.
Financial deletion revokes the owner's old IDs while preserving the other user's
records, Auth accounts and preferences. These are local integration results;
hosted service/restart/network behavior still needs its own release evidence.

Run only the documented isolated fault harness. Do not disrupt shared Storage,
Auth or the API to manufacture an outage. Do not issue DELETE /api/me/data for an
account that could contain another tester's dataset.

After the campaign, arrange explicit cleanup of only the designated synthetic
owners, preserve evidence/hashes and check the other owner still has its data.
Send Srujan's measured outcomes to the NFR compiler, and send the final deployed
API acceptance outcomes to Rashi for leader sign-off.
