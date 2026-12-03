# Backend deployment runbook

S3-S2 prepares a single Render course-demo service. It does not create a service,
deploy code, apply migrations or certify Sprint 3 acceptance. The entry point
also works on another Python host that supplies the same environment variables.

## Service configuration

The repository-root `render.yaml` declares the following configuration. Commands
run relative to `backend/`, following Render's [monorepo rules](https://render.com/docs/monorepo-support).

| Setting             | Value                                                                           |
| ------------------- | ------------------------------------------------------------------------------- |
| Runtime             | Python; `backend/.python-version` selects the 3.11 patch series                 |
| Branch              | `main`, after the reviewed deployment files and completed dependencies reach it |
| Root directory      | `backend`                                                                       |
| Build               | `python -m pip install -r requirements-production.txt`                          |
| Start               | `python scripts/start_server.py`                                                |
| Health path         | `/api/health`                                                                   |
| Instances / workers | One instance and one Uvicorn worker                                             |
| Automatic deploys   | Off; deploy a reviewed commit deliberately                                      |
| Plan / region       | Free course-demo instance / Singapore                                           |

The free plan is for a demo, not an availability guarantee. It can sleep after
inactivity and loses local files on restart. All durable financial data already
belongs in Supabase, not on the API filesystem. See Render's
[free-service limits](https://render.com/docs/free). Do not add a Render database,
disk, queue or paid upgrade for this setup.

`requirements-production.txt` pins the runtime packages used by the tested
Python 3.11 environment and retains `requirements.txt` as dependency intent.
Development requirements include that same snapshot, then pytest/Ruff. Updating
dependencies means updating the intent/snapshot deliberately and rerunning both
local and Linux CI checks. These version pins are not a cross-platform solver or
hash-verified supply-chain audit. Render's Linux build still needs verification.

## Managed environment variables

Set these in the host's environment settings, not in committed files or a copied
developer `.env`. Values shown below are examples, not real credentials.

| Variable                            | Required value                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| `FINGENIE_SUPABASE_URL`             | Existing project's HTTPS origin, such as `https://PROJECT_REF.supabase.co`         |
| `FINGENIE_SUPABASE_PUBLISHABLE_KEY` | That same project's `sb_publishable_...` key; never a secret/service-role key      |
| `FINGENIE_CORS_ORIGINS`             | JSON array of exact deployed frontend origins, e.g. `["https://fingenie.example"]` |
| `WEB_CONCURRENCY`                   | `1`                                                                                |
| `PORT`                              | Supplied by the host; launcher defaults to `10000` if absent                       |
| `PYTHONUNBUFFERED`                  | `1`, already in the Blueprint                                                      |
| `FINGENIE_GROQ_API_KEY`             | Optional, server-only; add manually for an authorized live-provider test           |
| `FINGENIE_GROQ_MODEL`               | Optional reviewed model override; otherwise the existing app default applies       |
| `FINGENIE_GROQ_BASE_URL`            | Normally leave the existing HTTPS Groq default                                     |
| `FINGENIE_LLM_PROVIDER`             | `auto`, `groq` or `gemini`; `auto` prefers configured Groq, then Gemini              |
| `FINGENIE_GEMINI_API_KEY`           | Optional, server-only Gemini credential                                            |
| `FINGENIE_GEMINI_MODEL`             | Optional Gemini model override; otherwise the existing app default applies          |

The three project/CORS values use `sync: false` in the Blueprint. Render prompts
for them when creating the Blueprint; later changes must be entered in the
service's environment settings. See [Render's Blueprint reference](https://render.com/docs/blueprint-spec).
The optional Groq key is deliberately absent from the Blueprint so syncing it
does not overwrite a manually configured key with an empty value.

Rate-limit settings keep the documented defaults unless deliberately changed:
10 combined summary/chat attempts and five uploads per user per 60 seconds.
See [request limits](rate-limits.md). One worker does not prevent a host from
starting multiple instances; keep both at one. Counters reset on restart and do
not provide a distributed quota during replica overlap.

The deployment preflight requires both Supabase settings and exact canonical
HTTPS origins. No wildcards, localhost, credentials, paths, trailing slash,
query, fragment or explicit default `:443` in a CORS origin. For example,
`https://fingenie.example` is an origin; `https://fingenie.example/app` is not.
Separate preview origins need explicit review and listing, not a wildcard.

With neither provider key in `auto` mode, deterministic offline summary/chat remains available.
That is an offline mode, not evidence that a live model is working. An invalid
configured provider must report its normal sanitized error, not be presented
as a successful live response.

### Gemini rejects the host location

If the backend log reports `Gemini API error (400): User location is not supported
for the API use.`, Google is rejecting the hosted request. Uploading the file again
does not change this provider restriction. Check Google's
[available regions](https://ai.google.dev/gemini-api/docs/available-regions).

To use the existing Groq integration, open **Render > fingenie-api > Environment**
and set these backend variables:

```text
FINGENIE_LLM_PROVIDER=groq
FINGENIE_GROQ_MODEL=openai/gpt-oss-120b
FINGENIE_GROQ_BASE_URL=https://api.groq.com/openai/v1
```

Add `FINGENIE_GROQ_API_KEY` privately using a valid key from the
[Groq console](https://console.groq.com/keys). Do not paste it into source files,
chat or a `VITE_` variable. Select **Save and deploy**, wait for the API to become
live, then request a summary for a disposable account's synthetic document.
See [Render's environment-variable instructions](https://render.com/docs/configure-environment-variables).

The code translates both Gemini and Groq errors into sanitized API responses.
Provider failure logs contain the exception class and HTTP status, without the
upstream body, key or financial prompt. This handling does not remove a provider's
location restriction, fix its credentials or prove a live request succeeds.

## Entry point and health semantics

`scripts/start_server.py` checks configuration before opening a listener. Invalid
configuration exits with code 2 and a generic message without printing values.
It refuses a `.env` in its working directory, validates `PORT` in 1-65535 and
rejects `WEB_CONCURRENCY` other than `1`.

The launcher binds `0.0.0.0`, disables reload and access logs, and explicitly
disables forwarded-header trust. This API derives identity from verified bearer
tokens, not client/proxy IP headers. Render terminates TLS at its edge. Use exact
documented route paths; proxy-aware absolute redirects or future callback URLs
need a separately reviewed trusted-proxy configuration.

Uvicorn's idle keep-alive is five seconds; graceful shutdown waits up to 240
seconds. Render is configured to allow 250 seconds before forced termination.
These are connection/shutdown settings, **not a total request execution timeout**.
The provider currently uses per-call HTTP timeouts and bounded tool/retry loops;
those do not guarantee one fixed wall-clock deadline. Browser/proxy cancellation
also does not prove a save or provider call did not run. Preserve uncertain
uploads and recover by their existing attempt IDs instead of replaying uploads.
See [Uvicorn settings](https://uvicorn.dev/settings/) and
[Render shutdown configuration](https://render.com/docs/blueprint-spec#maxshutdowndelayseconds).

`GET /api/health` remains public liveness JSON. It does not check DB connectivity,
migration readiness, user Auth, Storage or a live LLM. The preflight only validates
configuration, not credentials/network reachability. Do not call the system ready
solely because the health check is green, and do not make recurring health probes
generate paid AI responses.

Local development stays unchanged:

```bash
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

Keep your local `.env`; do not delete it just to use the deployment launcher.
The deployment command is for a clean checkout with managed environment values.

## Deployment steps for the owner

1. Review this change, finish the Sprint 3 feature integration, run strict backend
   checks and wait for the exact PR/commit's Linux CI. Merge through reviewed PRs.
   Before provisioning the configured `main` service, ensure `main` contains
   `scripts/start_server.py` and the production requirements snapshot.
2. Review the intended Supabase project's actual migration history. Apply only
   missing reviewed migrations with explicit deployment authorization; the build
   and start commands never run SQL or reset the database.
3. In Render, create a Blueprint from this repository and its `render.yaml`.
   Inspect the single Free web service and managed variable prompts before
   creating it. Alternatively create a native Python web service manually with
   the same settings. Service creation starts an initial deployment even though
   later automatic deploys are disabled; do this only when ready.
4. Enter real project/CORS values privately. Do not upload `backend/.env` or the
   local test-account password file. Verify the build and startup logs, Python
   version and exact deployed commit without copying configuration values to chat.
5. Check the assigned HTTPS URL's `/api/health`, then complete the authenticated
   synthetic two-user acceptance below. Leave automatic deploys off during the
   demo/release checks. If using a separate staging service, point it only at an
   explicitly chosen reviewed branch and development data.

The project owner performs these dashboard actions. No Render account, service,
external deployment or paid resource is created by committing these files.

## Frontend and Supabase Auth setup

The frontend team sets its build environment to the assigned API URL, including
the `/api` suffix:

```dotenv
VITE_API_BASE_URL=https://YOUR_API_HOST/api
VITE_SUPABASE_URL=https://PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_PUBLIC_KEY
```

Replace the placeholders privately with the same project's real public values.
Rebuild the frontend after environment changes. Never place a Groq/server key
in any `VITE_` variable. Backend CORS contains the frontend origin, not this API
URL. CORS does not replace bearer-token authentication or RLS.

In Supabase Auth URL Configuration, review the deployed **frontend** Site URL
and exact redirect routes used by the frontend Auth implementation. Do not set
the API URL as the frontend Site URL. Preserve necessary localhost development
redirects without allowing arbitrary production origins. Follow
[Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls).
This commit does not change hosted Auth settings.

### Email confirmation and browser sign-in

For the Render frontend, allow the exact public frontend callback URL, for example
`https://fingenie-web.onrender.com/auth/callback`, and the password-reset return
URL used by the frontend. Keep the existing development URLs as needed. Updating
frontend environment variables requires a new frontend build/deploy.

Email confirmation and creating a browser session are separate steps. Supabase
can confirm the email before redirecting to the frontend with a PKCE code. A
missing browser session alone does not prove that confirmation failed or that the
email link expired.

The callback waits for SDK startup detection first. When an unconsumed code
arrives after that startup, it explicitly exchanges it once. A code already
consumed at startup is not exchanged again. If the browser's PKCE verifier is
missing, the page offers explicit sign-in without claiming that the email was
confirmed or rejected. A password-reset flow without that state requires a fresh
reset link. Actual SDK verification errors remain errors.

Keep signup and confirmation on the same browser/profile and frontend origin.
Overlapping PKCE flows or clearing browser storage can invalidate the verifier
even in the same browser. After deploying a callback fix, test a fresh signup
with the latest email, ordinary password login, and password recovery; an old
one-use code cannot be made reusable by redeploying. Never paste confirmation
codes, token-bearing URLs, or session credentials into logs or issue reports.

## Required acceptance and rollback

Using two disposable users and synthetic files, verify login, bank/balance
uploads, transactions, owned analysis/dashboard/summary/chat and the new bank
projections once merged. Check missing/foreign denial, source evidence, metadata
gaps, pending recovery after restart, deletion/old-key protection, CORS and
Retry-After. Recheck the current hosted security advisors and record any remaining
warning. Test live Groq only with authorized server credentials and synthetic
inputs; offline output is separate evidence.

If the build/start fails, fix configuration or roll back to a known reviewed
compatible commit; do not weaken ownership or reset Supabase. Before a rollback,
check the application's migration/generation compatibility. After a restart,
discover pending attempts and reconcile existing IDs. A timeout or interrupted
response does not authorize deleting completed/conflicting data or resubmitting
the same file as a new workspace.

Keep private results/viva notes in ignored `local-only/Sprint 3/`. This runbook
prepares deployment; S3-S3 supplies real hosted evidence and S3-S4 the final
reviewed release/frontend handoff.
