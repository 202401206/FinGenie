# Architecture

## Implemented flow through Sprint 3

React/Vite uses Supabase Auth for signup/login and sends the current session's
Bearer token to one FastAPI application. Analysis and AI are Python modules
inside that application, not separate services.

```text
Browser -> Supabase Auth -> access token
Browser + token -> FastAPI -> verify caller with Supabase Auth
  -> authenticated ownership/RLS -> owned workspace and saved parsed document

Upload -> bounded CSV/XLSX validation -> parser -> validated data
  -> durable attempt journal -> original workspace/document reservation
  -> private source Storage -> atomic SQL finalization -> checked receipt

Owned saved data -> deterministic Decimal analysis -> dashboard
                -> deterministic bank projections/runway
                -> ready calculations/tools -> summary/chat -> numeric guard
```

Only health is public. It is a liveness check and does not contact dependencies.
Owned reads use the caller's verified UUID and token, a public project key and
existing PostgreSQL RLS. Missing and foreign workspaces share a 404 response.
There is no client-selected owner, elevated-key shortcut or mutable shared Auth
session in the backend. See [database access](../backend/app/db/README.md).

CORS allows configured exact origins and GET/POST/PATCH/DELETE with Authorization,
Content-Type and Idempotency-Key headers. Retry-After is exposed to the browser.
CORS is not authentication. The API uses Bearer tokens, not credentialed cookies.

## Module boundaries

| Module | Responsibility |
| --- | --- |
| `api/` | Mounted routes, HTTP validation/error mapping and rate-limit dependencies |
| `core/` | Settings, verified Auth dependency and process-local limiter |
| `schemas/` | Validated bank/balance data, requests and public response models |
| `services/` | Upload/recovery, owned analysis/dashboard/projection orchestration |
| `parsers/` | Bounded CSV/XLSX layout mapping, exact amounts, original source evidence and unknown data |
| `db/` | Caller-authenticated repositories, SQL/RPC access and exact Decimal decoding |
| `analysis/` | Pure bank/balance calculations and forecasts; no HTTP/database/provider calls |
| `ai/` | Calculation tools, Groq adapter, summary/chat, offline fallback and number guard |
| `supabase/migrations/` | Versioned ownership, persistence, recovery, settings and deletion SQL |

FastAPI's `/docs`, `/redoc` and `/openapi.json` show implemented routes.
See [the endpoint contract](../contracts/api/README.md) and
[the final frontend handoff](sprint-3-release-handoff.md) for integration.

## Financial integrity and AI

Parsed money stays exact Decimal data. Derived monetary values are in source
base currency; balance-sheet scale is applied once. Ratios remain unscaled.
Missing inputs give unavailable values/reasons, not invented zeros. Reconciliation
and warnings remain visible even when an uploaded document is incomplete.

Bank projections use the last three explicitly covered complete calendar months,
verified running balances and reconciliation. Exact flow feeds each forecast
directly, with output rounding to 0.01 using ROUND_HALF_UP. The caller's Decimal
context is isolated. Partial/unknown history blocks forecasts. Balance snapshots
cannot produce forecasts. See [the calculator contract](../contracts/bank-projections.md).

Summary/chat read the owned saved document and require complete, reliable
metrics. Numeric output must pass the existing calculation/number guard. The
Groq adapter is implemented; unconfigured providers use deterministic offline
answers. Chat is one nonstreaming request/answer with evidence and disclaimer;
no server history is stored. A user's message may reach the configured provider.
Offline test success does not establish live-provider behavior.

## Persistence, recovery and deletion

One workspace holds one original document. SQL finalization saves its validated
parsed snapshot and bank transactions atomically. Balance receipts contain zero
transactions. Storage and SQL cannot share a rollback: a lost response can mean a
save actually committed. The durable journal keeps the immutable original
context/IDs and uses revisions to reconcile attempts after restart.

Manual owned recovery checks saved state before cleanup. A matching completed
save preserves its source and receipt; unknown state stays pending; conflicting
state is preserved for review. Clean only a confirmed unfinished upload. Public
attempt views omit private parsed data, storage paths and credentials.

Confirmed financial deletion uses a persisted operation key and upload-generation
barrier. It removes owned financial data and sources, cancels old attempts and
supports explicit retries. It preserves Auth and preferences and prevents an
old deletion key from removing newly uploaded data. See
[Settings](settings-api-handoff.md) and [recovery](sprint-2-api-handoff.md).

## Runtime and evidence boundaries

Deploy one API worker in one instance. Summary/chat share a per-verified-user
in-memory allowance; uploads use a separate allowance. Counters reset on restart
and cannot enforce a distributed quota. The prepared managed launcher and runtime
pins are described in [deployment](backend-deployment.md).

[Verification](sprint-3-verification.md) distinguishes local PGlite tests with
synthetic Auth/Storage, real hosted Supabase checks through a local API, and
pending deployed-host/live-provider/browser checks. No Render service was created
by committing configuration. The final combined frontend release still needs
its own review and acceptance.

CSV/XLSX only; arbitrary layouts, PDFs/scans, multi-file workspaces, stored chat
history, PDF exports and balance forecasts are outside current scope. Never log
tokens, raw financial documents, private prompts or complete provider responses.
Personal plans/viva/operator evidence remain ignored in `local-only/`.
