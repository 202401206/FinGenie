# Interrupted upload discovery and recovery

Reviewed on 1 December 2026 against `63ab042` on `frontend_shlokthakkar`.
The working tree was clean before integration. No commits, pushes, hosted mutations,
backend changes, authentication service changes or dependency changes were made.

## Handoff integration

Read the supplied next-step AI-HANDOFF.md, manifest, source fallbacks and current
backend upload-attempt route/schema contracts. Verified the ZIP SHA-256 against
START-HERE.md and every source fallback hash against the manifest. Reverse patch
checks confirmed this increment was not already applied. The complete patch check
failed on the customized UploadPage.jsx; the other three paths passed and were
applied separately. Manually added the recovery panel to the existing upload page,
preserving its previous layout and upload guards. No cumulative patch was applied.

## Implemented behavior

- Explicit, paginated recent-attempt discovery works even when the original upload
  response and attempt ID were entirely lost. Details load only for a selected or
  already-known attempt; selecting/discovering never starts a mutation.
- Pending attempts offer a separate deliberate recovery action, sending exactly
  empty JSON to POST /upload-attempts/{original-id}/recover. No file is replayed.
- Completed responses require HTTP 200, the same attempt ID and a parsed receipt.
  Receipt IDs must agree with original summary IDs when present. Links use the
  original workspace/document IDs. Cleaned never means import success; needs_review
  does not offer forced retries or cleanup.
- 401 guides same-account reauthentication, 404 hides private details, and 409 or
  state_conflict requires review. Refresh details explicitly before trying recovery
  again after these errors. The two pending 503 codes permit deliberate same-ID
  recovery later; no error causes an automatic retry.
- A synchronous submission lock, cancellation and scope checks prevent duplicates
  and stale results. Account/financial-epoch changes clear local recovery state;
  same-user updates preserve it. No attempt data enters browser storage.
- Fixed the packaged Strict Mode effect-remount guard and strengthened validation
  for malformed receipts, changed IDs, pagination input and nonterminal responses.

## Verification

- Clean offline npm ci from the existing lockfile: passed.
- Frontend UI/service tests: 41 passed, including 16 new tests covering recovery
  discovery, pagination, response validation, cleaned/review states, errors, duplicate
  submissions, Strict Mode and account changes. The App test also verifies discovery
  works while mutation controls remain disabled without the transport extension.
- Legacy tests: 45 passed.
- Lint, production build, formatting of changed files and git diff --check: passed.
- Full frontend format:check still flags 21 existing unrelated files, unchanged by
  this work. Build retains the existing warning about a large JavaScript chunk.
- No integration:check command exists at this step. Manual browser/mobile checks
  and live two-account/backend acceptance have not been performed. All test inputs
  are synthetic and API responses are mocked.

## Remaining dependencies

GET discovery uses the existing authenticated API client. Mutation recovery remains
visibly disabled until Shlok Patel supplies apiRequestWithResponse(path, options)
with {status, data}, current tokens, cancellation, normalized errors and no retries.
Full same-account reauthentication needs the auth owner's verified recovery flow.
The frontend is implemented; live recovery acceptance remains blocked on these
owner integrations. Subsequent handoff increments have not been applied.

## Commit and push

From the repository root:

```sh
git status --short
git diff
git add frontend/SHLOK-THAKKAR-CONTRACTS.md frontend/MILESTONE-04-REVIEW.md frontend/src/App.test.jsx frontend/src/features/upload/UploadPage.jsx frontend/src/features/upload/RecoveryPanel.jsx frontend/src/features/upload/recoveryService.js frontend/src/features/upload/recovery.test.jsx
git diff --cached
git commit -m "feat(upload): add interrupted upload recovery"
git push -u origin frontend_shlokthakkar
```
