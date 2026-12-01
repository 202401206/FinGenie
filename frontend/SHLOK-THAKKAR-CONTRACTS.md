# Shared frontend integration — milestones 1–5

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
payload is persisted in browser storage. usePreferences now publishes saved currency/theme globally; deletion orchestration
is a future milestone and deletionPending is currently false. Native Dialog, Button,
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
prevent resubmission on the current page. Recovery discovery and explicit original-attempt recovery are available from the upload page.
A full page reload does not persist that lock: check the document library before
starting another upload. A 429 uses Retry-After seconds where preserved and a
60-second fallback otherwise. Attempt IDs are shown when available.

## Interrupted upload discovery and recovery

RecoveryPanel uses authenticated GET /upload-attempts?limit=50&offset=... only after
an explicit discovery click. A known attempt ID from an upload error triggers an
on-demand GET /upload-attempts/{id}. Selecting a listed attempt fetches its details;
it never fetches every detail or automatically starts recovery.

Only pending attempts offer recovery. POST /upload-attempts/{id}/recover sends
empty JSON {} and requires HTTP 200 with the same attempt_id and a terminal
completed/cleaned state. Completed requires parsed status and original workspace
and document IDs. When summary IDs are present, receipts must match them. Cleaned
means no import; needs_review does not offer a forced retry or cleanup.

401 prompts same-account reauthentication; 404 gives a private unavailable message;
409/state_conflict requires review. These errors require an explicit detail refresh
before another recovery action. Pending 503 reconciliation_required/cleanup_required
errors allow deliberate same-ID recovery later. Nothing automatically retries or
reuploads a file. A lost recovery reply can be inspected via Refresh attempt details.

Attempt selection, receipts and errors remain in memory, reset on account or
financial-epoch changes, and survive same-user session updates. Cancellation plus
scope checks ignore stale replies. Discovery remains available without the response
metadata extension; recovery is visibly disabled until the extension is delivered.
Full same-account reauthentication still depends on the auth owner's verified
session/recovery flow. No new token transport or browser persistence is introduced.

## Account operations and saved preferences

Settings delegates updateProfile({fullName}), updateEmail({email}),
updatePassword({password}) and signOut() to useAppAuth's owner operations. They must
reject or return {error} on failure and refresh shared user state after success.
An email result is pending unless confirmationRequired:false and user.email matches
the requested email. Settings never calls the auth SDK directly. Missing methods
are visibly unavailable. The current provider lacks the three update methods;
its existing sign-out error-verification limitations remain an owner dependency.

usePreferences exports preferences/status/error/saving/savePreferences/
refreshPreferences. GET /me/preferences validates the supported currency and
light/dark theme. No preference defaults are fabricated during an outage. The
neutral light theme is the shell fallback while account preferences are unknown.
PATCH sends changed fields only and requires HTTP 200 with validated saved values.
No optimistic values are published. Saving is locked against duplicate writes.
Explicit server refresh replaces saved overrides and clears earlier save errors.

PreferencesProvider remains outside the financial-epoch reset subtree. Its
account-keyed state discards old reads/saves and clears theme on logout/unmount.
Root data-theme applies the saved theme across the shell, shared panels and Settings.
Default currency never converts or relabels source amounts. No financial or account
payload is persisted by these components. Preference mutations await the same
apiRequestWithResponse extension as uploads/recovery.

The previous direct deletion controls are unavailable in this integration: the
handoff's confirmed, resumable deletion orchestration follows next. Existing stored
operation keys are not removed and no deletion request is sent by these settings.
