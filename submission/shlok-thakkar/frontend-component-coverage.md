# Frontend component coverage report

**Owner:** Shlok Thakkar (upload, documents, and Settings)<br>
**Date:** 3 December 2026 (IST)<br>
**Branch / base revision:** `frontend_shlokthakkar` / `b397d20` plus working-tree changes<br>
**Scope:** selected `src/features/upload/`, `src/features/documents/`, and `src/features/settings/` files. This is not whole-frontend or repository coverage.

## Result

| Scope                                             |       Statements |         Branches |      Functions |            Lines |
| ------------------------------------------------- | ---------------: | ---------------: | -------------: | ---------------: |
| Selected upload, documents, and settings features | 93.15% (340/365) | 92.06% (406/441) | 93.75% (75/80) | 94.95% (320/337) |

The course target is 100%. This selected feature set is below that target; see the per-file gaps below. The document UI/service and preferences/deletion service paths now have complete statement and line coverage. Remaining lower coverage is concentrated in upload/recovery UI branches and `AccountControls.jsx` (the account-controls component is owned by Shlok Patel).

## Per-file actuals

| File                                    | Statements | Branches | Functions |  Lines |
| --------------------------------------- | ---------: | -------: | --------: | -----: |
| `features/documents/DocumentDetail.jsx` |       100% |     100% |      100% |   100% |
| `features/documents/DocumentsPage.jsx`  |       100% |   93.33% |      100% |   100% |
| `features/documents/documentService.js` |       100% |     100% |      100% |   100% |
| `features/settings/AccountControls.jsx` |     89.83% |   83.33% |      100% | 94.33% |
| `features/settings/DeletionPanel.jsx`   |       100% |     100% |      100% |   100% |
| `features/settings/SettingsPage.css`    |      100%* |    100%* |     100%* |  100%* |
| `features/settings/SettingsPage.jsx`    |       100% |     100% |      100% |   100% |
| `features/settings/deletionService.js`  |       100% |     100% |      100% |   100% |
| `features/settings/deletionStorage.js`  |       100% |     100% |      100% |   100% |
| `features/settings/settingsService.js`  |       100% |     100% |      100% |   100% |
| `features/upload/RecoveryPanel.jsx`     |     91.04% |   88.76% |    84.61% | 91.80% |
| `features/upload/UploadPage.css`        |      100%* |    100%* |     100%* |  100%* |
| `features/upload/UploadPage.jsx`        |     86.81% |   82.85% |       80% | 90.36% |
| `features/upload/recoveryService.js`    |     96.29% |   94.59% |      100% | 96.29% |
| `features/upload/uploadService.js`      |       100% |     100% |      100% |   100% |

`features/upload/.gitkeep` has no executable statements. `*` CSS files have no executable statements; the coverage reporter reports 100% for these empty measurements, not visual styling coverage.

## Test and command record

- Command: `npm run test:coverage -- --coverage.include='src/features/upload/**' --coverage.include='src/features/documents/**' --coverage.include='src/features/settings/**' --coverage.reporter=text --coverage.reporter=json-summary`
- Result: **114 tests passed across 11 files**; V8 coverage generated successfully.
- The coverage runner is reproducible through the added `@vitest/coverage-v8` dev dependency and `test:coverage` script.
- Raw per-file summary: [coverage-summary.json](evidence/coverage-summary.json).
- Browser acceptance checks are deferred per the user's direction; automated component coverage does not replace them.
- The package installation reported one critical audit advisory in the dependency tree. It was not automatically remediated; the team should identify the affected package and review an update separately.

## Other verification checks

| Check                                          | Result                                                                                                                                                                             |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                 | Pass.                                                                                                                                                                              |
| `npm run build`                                | Pass; Vite emitted its existing warning that the minified JS chunk exceeds 500 kB.                                                                                                 |
| Prettier on changed tests and submission files | Pass.                                                                                                                                                                              |
| `npm run format:check`                         | Fails on 20 pre-existing files outside this change, including `index.html`, auth, transaction, shared API, and legacy test files. Changed files pass the scoped check.             |
| `npm run integration:check`                    | Fails because owner integrations are missing: confirmed-response/auth contracts and auth recovery, dashboard, and assistant modules. These are outside Shlok Thakkar's assignment. |
| `git diff --check`                             | Pass.                                                                                                                                                                              |
