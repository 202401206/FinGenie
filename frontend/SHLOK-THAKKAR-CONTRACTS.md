# Shared frontend integration — milestones 1–3

Shlok Thakkar owns shell/state/documents/upload/Settings. Existing auth, API,
transaction, dashboard and assistant implementations remain with their owners.

One BrowserRouter and one AuthProvider wrap the application. app/authAdapter.js
adapts the existing provider or features/auth/index.js(x). Protected routes require
an authenticated provider status or the legacy user + access-token session.
Loading and unavailable states never mount private pages. The legacy provider
cannot distinguish an initial auth outage from sign-out; its owner still needs to
supply the complete status/retry contract. Backend authorization is authoritative.
No production demo bypass is registered. Callback/reset pages bypass normal
private redirects, and display unavailable until their owner exports arrive.

Owner dashboard and chat default exports register via app/routeRegistry.jsx at
/workspaces/:workspaceId/dashboard and /workspaces/:workspaceId/chat. Missing pages
show unavailable. Existing unrelated navigation and styling are retained.

state/index.js exports useWorkspace and useFinancialData. Reads are scoped by user,
URL workspace ID and financialEpoch. Abort and stale-response guards protect
account/workspace changes. Same-user token refresh preserves selection. No financial
payload is persisted in browser storage. usePreferences and deletion orchestration
are future milestones; deletionPending is currently false. Native Dialog, Button,
and Notice provide shared controls. Evidence links display metadata as text.

## Required transport delivery from Shlok Patel

Add apiRequestWithResponse(path, options) to services/api.js through the existing
authenticated transport. Return { status, data }; preserve apiRequest's existing
JSON-only interface. Share current-token handling, cancellation and normalized
errors. Do not automatically retry mutations. Preserve error status, code, message,
attemptId, operationId and retryAfterSeconds (nullable), plus rawDetail compatibility.

Upload requires HTTP 201 with workspace.id and document.id/status:parsed. It sends
exactly user_type, document_type and file as multipart data without a manual
Content-Type. Personal supports bank_statement; business supports bank_statement or
balance_sheet. CSV/XLSX only, nonempty, at most 5,242,880 bytes. Server content and
layout validation remains authoritative. Existing bank-only service exports remain
compatible for other consumers.

Until the confirmed-response export exists, uploads are visibly disabled and no
file is sent. Test doubles exercise the proposed contract; they do not establish
live integration. Unexpected success status, network failures and 5xx outcomes
prevent resubmission on the current page. Recovery discovery follows in milestone 4.
A full page reload does not persist that lock: check the document library before
starting another upload. A 429 uses Retry-After seconds where preserved and a
60-second fallback otherwise. Attempt IDs are shown when available.
