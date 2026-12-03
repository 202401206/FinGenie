# Shared frontend integration — milestones 1–7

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
payload is persisted in browser storage. usePreferences publishes saved currency/theme globally. FinancialProvider owns
the persisted deletion operation, pending barrier and financial invalidation. Native Dialog, Button,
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

Financial deletion now uses the confirmed, resumable flow below. Legacy raw UUID
operation keys are restored as pending operations for the same account.

## Confirmed financial deletion

FinancialProvider publishes financialEpoch, deletionPending, deletionOperation,
deletionError, deletionBusy, deletionMessage, beginDeletion, resumeDeletion and
stopWaiting. Settings alone remains accessible through FinancialOutlet while a
deletion is pending. Workspace reads are disabled; routed financial state remounts
on invalidation. Upload/recovery forms abort/unmount or remain blocked. Preferences
and the auth session remain outside this reset subtree. Feature owners must still
adopt the epoch/cancellation contract for any independent caches.

A new operation requires explicit cancellable confirmation. Only then does the
provider generate and persist a UUID under fingenie:delete-financial-data:{accountId}
before sending DELETE /me/data with Idempotency-Key and no body. Storage contains
only accountId/key/phase. No tokens or financial payloads are stored. Begin is
unavailable without the confirmed-response transport. No request is automatically
replayed on reload, authentication changes, storage events or error responses.

Only HTTP 200 with status:deleted settles the operation and clears its saved key.
Network errors, unconfirmed responses, 401, 503 and conflicts preserve the pending
barrier and original identity. A valid operation_id from data_deletion_pending
replaces the local key; if storage fails during that update it remains in memory
and the user is told to keep the tab open. Starting requires successful persistence;
corrupt or unreadable restored storage blocks financial content and new operations.

An outdated key permits new data to be read but requires fresh confirmation and a
new UUID before deletion. data_deletion_in_progress moves to server-resume phase:
a separate confirmation explains that a keyless DELETE discovers the server's
operation and may start deletion of current data if the previous operation finished.
It is never an automatic fallback. Same-key resume remains an explicit user action.
Stop waiting aborts the browser request and does not claim to cancel server work.

Cross-tab storage events restore the matching account's operation and invalidate
financial state. They also invalidate/abort older local deletion requests, which
cannot clear a newer operation. Account changes unmount the old owner and ignore
late replies. Strict Mode effect remounts preserve response guards. Logout retains
a pending operation for deliberate same-account resumption after reauthentication.
Live destructive acceptance still needs the transport export and disposable users.

## Final integration guards and readiness

WorkspaceFeature gates owner page mounting on a ready, matching, authenticated
workspace read; its key includes account, workspace and financial epoch. Unscoped
sidebar routes require a selected workspace, and carry a direct-link selection
through navigation. Missing owner pages remain unavailable; unknown routes show an
explicit 404 view instead of silently opening Upload. Root opens Documents.

Reauthentication links target /login?reauth=1 with a safe internal returnTo in
navigation state. This permits an existing session to enter sign-in deliberately;
only the account owner's actual sign-in operation returns the user to that target.
No automatic mutation replay follows sign-in. Auth callback/reset routes remain
outside ordinary protected redirects. Real recovery verification remains pending.

SourceReferences accepts plural field_paths and row metadata. Bank references link
to the original document/row; balance-sheet fields remain metadata, using the
workspace type as fallback. Null/malformed collections are handled safely.

Stop waiting now releases the local busy state immediately and advances a request
generation. A deliberate resume can proceed with the same ID while an ignored old
response is still in flight; old success/failure cannot settle the newer operation.
The existing storage/account/epoch guards remain in force.

npm run integration:check performs static owner-export/file presence checks and
exits nonzero for missing deliveries. It is not a live acceptance test. See
INTEGRATION-STATUS.md for the exact current missing exports and remaining workflow
verification. No synthetic test owner consumer is registered in production.
