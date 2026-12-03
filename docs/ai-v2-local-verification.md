# Local document-to-AI verification

Use the team's existing Supabase project and confirmed disposable account. The
browser and FastAPI must use the same project, and the frontend uses the public
publishable key. Keep both local environment files out of Git.

## Start the services

From the repository root, in separate terminals:

```sh
cd backend
python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

```sh
cd frontend
npm ci
npm run dev
```

Populate `frontend/.env.local` from `frontend/.env.example` if it is missing.
Use `VITE_API_BASE_URL=http://localhost:8000/api` and the shared project's
`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Set the same origin and
key in `backend/.env` as `FINGENIE_SUPABASE_URL` and
`FINGENIE_SUPABASE_PUBLISHABLE_KEY`. Keep localhost and loopback port 5173 in
`FINGENIE_CORS_ORIGINS`. Restart each server after changing its environment.

The backend exposes `GET /api/health` for liveness. Successful sign-in also
requires `GET /api/me` with the disposable user's access token. Keep
`FINGENIE_GROQ_API_KEY` and `FINGENIE_GEMINI_API_KEY` unset for deterministic V2
verification. For a separate live-provider check, set the authorized key in
`backend/.env` and restart FastAPI. Never put provider keys into `VITE_` variables.

## Verify with the hosted development project

Put `FINGENIE_TEST_EMAIL` and `FINGENIE_TEST_PASSWORD` for the confirmed disposable
account in the Git-ignored `backend/.env`. From `backend/`, run:

```sh
.venv/bin/python -m scripts.verify_local_ai_v2
```

This signs in through Supabase and verifies the returned identity through the
local FastAPI server. It uploads three synthetic documents, checks their saved
workspaces, and calls Dashboard, Summary V2, and Chat V2 JSON/SSE. It leaves the
three synthetic uploads for inspection and signs out its session. Use the
printed workspace IDs to open `/workspaces/<id>/dashboard`,
`/workspaces/<id>/summary`, or `/workspaces/<id>/chat`. Allow the AI rate-limit
window to reset before repeating a run.

| Synthetic fixture | Independent expectations |
| --- | --- |
| January bank CSV | Credits ₹5,000, debits ₹2,500, net ₹2,500, closing ₹12,500 |
| Quarter bank XLSX | Credits ₹21,000, debits ₹30,000, net −₹9,000, closing ₹9,000 |
| Business balance XLSX | Working capital ₹7,000,000, current ratio 1.875, reconciliation difference ₹0 |

A 10.01% debit reduction saves ₹250.25 and ₹3,003.00 for the January and quarter
fixtures respectively. For browser acceptance, sign in with the same disposable
account, verify each dashboard and report, then open a scenario in Assistant.
Switch workspaces during and after a request and confirm that figures and chat
history remain scoped to the selected document. Use a separate disposable
account for ownership checks. The local regression below uses mocked Auth and
Storage with real parsers, repositories, and disposable SQL.

```sh
.venv/bin/python -m pytest tests/integration/test_v2_document_flow.py -q --strict-markers
```

## Production compatibility

- The frontend build requires `VITE_API_BASE_URL` ending in `/api`, the same
  Supabase project URL and public key, and a SPA rewrite to `/index.html`.
- The API requires the three Render settings in `render.yaml` for the Supabase
  origin, publishable key, and exact frontend CORS origins. Keep the deployed
  frontend's HTTPS origin in that array. See the [backend deployment runbook](backend-deployment.md).
- Enable Google in Supabase Auth. Add the Supabase provider callback
  `https://<project-ref>.supabase.co/auth/v1/callback` to the Google OAuth client.
  Allow the frontend's exact `/auth/callback` URL in Supabase, including
  `http://localhost:5173/auth/callback` for local use. Preserve existing recovery
  redirects. See the [Google OAuth setup](google-oauth-setup.md).
- The frontend's default V2 paths are
  `POST /api/workspaces/<id>/summary/v2`,
  `POST /api/workspaces/<id>/chat/v2`, and
  `POST /api/workspaces/<id>/chat/v2/stream`. The deployed API must expose those
  paths before enabling the V2 frontend. The stream uses `text/event-stream`
  and ends with one verified answer. During rollout, the frontend can select V1
  explicitly with `VITE_AI_SUMMARY_VERSION=1.0` or
  `VITE_AI_ASSISTANT_VERSION=1.0`. With Assistant V2 enabled,
  `VITE_AI_CHAT_TRANSPORT=json` selects JSON instead of SSE.
