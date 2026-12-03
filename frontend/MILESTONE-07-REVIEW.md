# Integration guards and lifecycle readiness

Reviewed on 1 December 2026 against `8ba3391` on `frontend_shlokthakkar`.
The initial working tree was clean. No commit, push, live financial/account mutation,
backend/auth-service edit, dependency change or hosted setting change was made.

## Handoff integration

Read the final handoff, manifest and source references; verified the ZIP SHA-256
against START-HERE.md and all source fallback hashes. Reverse checks showed the
increment was not applied. Full forward checks failed on customized files and fixes
already implemented in earlier reviews. Four new additions passed separately:
WorkspaceFeature, lifecycle tests, unavailable tests and the readiness script.
Existing-file changes were reviewed and integrated manually; no cumulative patch
or blind replacement of prior fixes was used.

Previously implemented Strict Mode guards, account-scoped state, refreshed preferences,
stale workspace reads, storage-failure handling and deletion cross-tab guards were
retained. Their enhanced tests remain in place instead of being replaced with the
package's earlier test variants.

## Final changes

- Owner dashboard/chat pages mount only after authenticated route workspace
  verification, including a matching workspace ID. Missing/foreign or mismatched
  details cannot mount owner consumers. Missing owner pages remain unavailable.
- Removed temporary roadmap placeholders. Root opens Documents; private unknown
  routes show Page not found. Existing sidebar aliases route selected workspaces
  to dashboard/chat and preserve context from direct links. With no selection they
  request a workspace. Aliases do not claim to implement transaction/history views.
- Reauthentication links carry /login?reauth=1 and a safe return target for upload
  or Settings. Existing sessions can enter deliberate reauthentication. External,
  backslash/control-character and auth-loop return targets are rejected. Actual
  verification remains delegated to the auth owner.
- Evidence handles plural field paths, malformed collections and workspace document
  type. Balance-sheet fields do not produce bank-row links. Existing bank evidence
  continues linking to original document and row IDs.
- Stop waiting releases local busy state immediately without cancelling server work.
  Request generations prevent late success/failure from settling a newer explicit
  resume. The pending operation/key remains available and no automatic retry occurs.
- Added mobile header wrapping and semantic theme token aliases while preserving
  the existing shell styles. Added static integration:check and lint coverage for
  its Node script. No runtime fake owner implementations were introduced.

## Verification

- Clean offline npm ci from the existing lockfile passed.
- UI/service tests: 99 passed (24 added). Synthetic owner consumers test actual
  router/provider boundaries, upload/library navigation, direct workspace access,
  deletion and theme isolation, logout/account switches, token refresh, stopped
  requests, safe reauthentication targets and protected 404s.
- Legacy tests: 45 passed. Lint and production build passed.
- Changed-file formatting and git diff --check passed. Full frontend formatting
  still reports 20 unchanged files. Existing large JavaScript chunk warning remains.
- integration:check exits 1 as expected for eight missing owner deliveries; see
  INTEGRATION-STATUS.md. Static presence would not prove correct runtime contracts.
- Manual browser visual/mobile/keyboard/focus checks and hosted two-account/backend
  workflow acceptance were not performed. Tests use synthetic inputs and mocks;
  no live deletion/account operation was sent.

## Remaining acceptance

The final frontend handoff increment is integrated, but final team acceptance is
blocked by the missing confirmed-response transport, complete auth contract and
callback/recovery pages, DashboardPage, ChatPage and FinancialSummary. Existing
account-update controls and mutations remain disabled where owner exports are
missing. Owners still need independent cache/cancellation adoption and configured
live acceptance with disposable users. The readiness report names each delivery;
no unavailable feature is represented as complete.

## Commit and push

From the repository root:

```sh
git status --short
git diff
git add frontend
git diff --cached
git commit -m "feat(frontend): add integration guards and readiness checks"
git push -u origin frontend_shlokthakkar
```
