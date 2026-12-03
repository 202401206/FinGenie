# Confirmed and resumable financial-data deletion

Reviewed on 1 December 2026 against `a6399e3` on `frontend_shlokthakkar`.
The working tree was initially clean. No commit, push, live deletion, hosted account
change, backend/auth-service edit or dependency change was made.

## Handoff integration

Read the next handoff, manifest, source references and current backend settings
route/schema contracts. Verified the archive SHA-256 and every source fallback hash.
Reverse patch checks showed the increment was absent. Full forward checks failed
on customized contracts, foundation tests, layout, Settings and providers. The six
new files passed and were applied separately. Existing-file changes were integrated
manually, retaining Settings styles and prior provider/route behavior. No cumulative
patch was applied; existing foundation tests already supply the needed context.

## Implemented behavior

New deletions require cancellable confirmation, followed by one account-bound UUID
persisted before any request. DELETE sends no body and reuses that key on explicit
resume. Only HTTP 200 with status:deleted clears the operation and reports success.
Timeouts, interrupted requests, 401/503/conflict and unexpected responses retain the
pending barrier. No automatic request, retry loop or background completion promise
is introduced. Stop waiting aborts the browser request without claiming to cancel
server deletion.

A server-supplied operation ID is preserved; outdated completed keys require fresh
confirmation with a new key. Conflicting active operations offer a separate, clearly
explained keyless server-resume confirmation. Legacy raw UUID keys restore for the
same account. Corrupt/unreadable storage blocks new operations and financial reads.
Failed initial persistence prevents sending a deletion request.

Financial invalidation remounts routed state, aborts owned reads/uploads and blocks
upload/recovery mutations while pending. Only Settings remains accessible, including
its trailing-slash URL. Preferences and auth remain outside the reset subtree.
Cross-tab operation changes invalidate data and abort/invalidate older local requests.
No financial payload or token is persisted.

Additional fixes to the supplied source cover Strict Mode response guards, account
changes, late success after stop-waiting, stale completion after cross-tab operation
replacement, and preservation of a server operation ID in memory if storage fails.

## Verification

- Clean offline npm ci from the unchanged lockfile passed.
- UI/service tests: 75 passed (21 added), covering confirmation cancellation,
  same-key resume, supplied IDs, errors, explicit keyless resume, outdated keys,
  invalid success responses, restoration, storage failure/corruption, Strict Mode,
  account changes, cross-tab updates, stopped requests and routed read invalidation.
- Legacy tests: 45 passed. Lint and production build passed.
- Changed-file formatting and git diff --check passed. Full format:check still
  reports 20 unchanged files. Existing large-JavaScript-chunk build warning remains.
- No integration:check script exists at this step. Manual browser/mobile/keyboard
  acceptance and live deletion/re-authentication workflows have not been performed.
  Tests use synthetic IDs and mocked responses; no financial data was deleted.

## Remaining dependencies

Deletion remains visibly disabled until the auth/API owner supplies
apiRequestWithResponse(path, options) -> {status, data} through the existing current-
token transport with normalized errors, cancellation and no automatic retries.
Full same-account reauthentication and independently owned dashboard/chat cache
invalidation still need owner integration and live acceptance. Frontend behavior
is integrated; complete team acceptance is not claimed. The final handoff increment
has not been applied.

## Commit and push

From the repository root:

```sh
git status --short
git diff
git add frontend
git diff --cached
git commit -m "feat(settings): add resumable financial data deletion"
git push -u origin frontend_shlokthakkar
```
