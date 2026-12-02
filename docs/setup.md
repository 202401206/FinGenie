# Local setup through Sprint 3

Use two terminals: one for FastAPI and one for Vite. Start in the repository
root containing `backend/`, `frontend/` and this README. These instructions run
the current app; [the handoff](sprint-3-release-handoff.md) identifies UI work still
to integrate. Demo mode is separate from authenticated backend verification.

## 1. Required software

Use Python 3.11, matching CI and the deployment runtime, and Node.js 24 with npm,
matching the SQL test harness. The frontend requires Node 22.12 or newer.
Install Git/Python/Node yourself and verify them in a fresh terminal:

```sh
git --version
node --version
npm --version
```

On Windows use `py -3.11 --version`. On macOS/Linux use
`python3.11 --version` and install that interpreter if missing.

## 2. Create the backend environment

Windows PowerShell, from the repository root:

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
```

macOS/Linux:

```sh
cd backend
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
```

Create the environment once, then activate it when opening a backend terminal.
Check `python -m pip --version` points into it. If PowerShell blocks activation,
use `.\.venv\Scripts\python.exe` in place of `python`; no execution-policy
change is necessary.

Development requirements include the same exact runtime pins as
`requirements-production.txt`, plus test/lint tools. Runtime-only deployment
installs `requirements-production.txt`. FastAPI/Uvicorn serve HTTP; Pydantic
validates data; HTTPX talks to Auth/Storage/database/provider services; OpenPyXL
and defusedxml support XLSX parsing; simplejson preserves Decimal numeric JSON.
Do not overwrite the curated snapshot with a freeze from an unrelated environment.

## 3. Configure the backend privately

From `backend/`, copy the example only if `.env` does not already exist:

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

```sh
# macOS/Linux
cp .env.example .env
```

Set the same project's real public values locally:

```dotenv
FINGENIE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
FINGENIE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_PUBLIC_KEY
FINGENIE_CORS_ORIGINS=["http://localhost:5173","http://127.0.0.1:5173"]
```

These are placeholders. Get the project URL/publishable key from the lead or
project dashboard. Never use a secret/service-role key in this application.
Protected endpoints need a valid Supabase user session. Health works without
Supabase and therefore does not establish dependency readiness.

Leave `FINGENIE_GROQ_API_KEY` blank for deterministic offline summary/chat.
Use an authorized server key only for a deliberate live-provider test. Keep
the example's default model/base URL unless a reviewed change requires otherwise.
The frontend must never receive that key. See [request limits](rate-limits.md)
for the default allowances and single-worker restriction.

The development project already has the eight migrations listed in
[the migration inventory](../supabase/migrations/README.md). Do not rerun its
foundation or reset the shared database. A different project's setup requires
inspecting/applying its own missing migrations and private bucket policies;
follow [Supabase setup](supabase-setup.md). SQL test fixtures run only in the
disposable local harness.

## 4. Start FastAPI

With the backend environment active and current directory `backend/`:

```sh
python -m uvicorn app.main:app --reload --port 8000
```

Keep this terminal open. `--reload` is for development; use one worker.
Open <http://localhost:8000/api/health>, <http://localhost:8000/docs> and
<http://localhost:8000/openapi.json>. Health returns
`{"status":"ok","service":"fingenie-api"}`. Swagger's Authorize control accepts
a current test user's Bearer token for protected routes; keep tokens private.

Managed hosting uses `python scripts/start_server.py`, managed environment
variables and the separate [deployment runbook](backend-deployment.md), not
this reload command or a copied local `.env`.

## 5. Install and configure the frontend

In another terminal from the repository root:

```sh
cd frontend
npm ci
```

The committed `package-lock.json` determines installed versions. Copy
`.env.example` to `.env` once using your platform's command from step 3, then set:

```dotenv
VITE_API_BASE_URL=http://localhost:8000/api
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_PUBLIC_KEY
```

Use the same project as the backend. Every `VITE_` value is public browser code.
The shared client already includes the `/api` prefix from this base URL.
The frontend Supabase client handles login/session tokens; configure the actual
frontend redirect URL in Supabase Auth as described in the deployment runbook.
Preserve the agreed localhost development redirects. Never commit `.env`.

```sh
npm run dev
```

Open <http://localhost:5173>. Restart Vite after editing local environment values;
a deployed build needs rebuilding. Use actual sign-in and synthetic upload files
to verify backend behavior. Dashboard/assistant placeholders in this checkout
are not API failures; see [remaining frontend work](sprint-3-release-handoff.md).
Stop either server with Ctrl+C.

## 6. Run checks

Once from the repository root, install pinned disposable SQL test dependencies:

```sh
npm ci --prefix supabase/tests --ignore-scripts
```

From `backend/`, with its environment active:

```sh
python scripts/verify_sprint3.py
```

This runs backend tests, Ruff, dependency consistency, all eight local SQL suites,
the catalog security audit, explicit acceptance tests and mounted prerequisites.
It rejects empty/skipped/failed reports and does not run hosted checks or live AI.
See [verification](sprint-3-verification.md) for focused commands and actual scope.

From `frontend/`:

```sh
npm test
npm run lint
npm run build
```

`npm run format:check` additionally checks existing frontend formatting without
editing files. Apply formatting deliberately in frontend-owned changes.
Passing tests/build does not clear the documented cross-spawn audit finding.

## Common problems

| Symptom | Check |
| --- | --- |
| No module named app | Start Uvicorn from backend with the correct interpreter |
| Missing Python dependency | Verify the active environment and install requirements-dev.txt |
| npm script blocked in PowerShell | Use npm.cmd with the same arguments |
| Port 5173 or 8000 already used | Stop the old process; if changing ports, update base URL/CORS and restart |
| Browser CORS failure | Exact frontend scheme/host/port in backend CORS; CORS is separate from Auth |
| 401 on a protected endpoint | Sign in to the same project and use a current access token |
| 503 auth_unavailable/database_unavailable | Check project configuration/readiness and migration inventory; do not reset shared data |
| 404 for workspace | Use the returned workspace UUID under the same owner; document UUID is different |
| CSV/XLSX rejected | Use supported layouts; renaming the extension does not convert file content |
| Forecast 409 insufficient_history | Upload a statement declaring at least three complete calendar months |
| Settings or upload pending | Keep the operation/attempt ID and follow explicit recovery rules |
| Changed .env ignored | Check directory/prefix/.env.txt and restart the relevant server |

Keep secrets and real financial documents out of logs, screenshots and issues.
