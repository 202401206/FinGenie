# Frontend integration status

Updated 3 December 2026 on `feature/frontend-release-integration`. This supersedes
the missing-owner-entry list from the original upload/settings handoff. The
milestone documents retain the historical scope of those earlier checks.

## Integrated behavior

- Authentication/session lifecycle from PR #25 shares one canonical AuthContext
  with both the legacy imports and the routed upload/settings components.
- Upload, document library, owned workspace selection, saved preferences and
  resumable financial-data deletion from PR #36 use the shared bearer transport.
- `apiRequestWithResponse` returns `{status, data}` for confirmed mutations;
  `apiRequest` retains its JSON-only interface. Both use the same single request,
  cancellation, errors and token handling, without automatic retries.
- Errors retain original `retryAfter` strings for summary/chat and parsed
  `retryAfterSeconds` for upload/recovery, plus safe attempt/operation IDs.
- Dashboard, summary, assistant and transaction routes mount the existing real
  feature components through explicit adapters. Auth callbacks/reset pages use
  their actual `features/auth/pages/` locations.
- Summary and assistant state survive navigation within one account/workspace,
  and are discarded on owner/workspace changes, logout or financial invalidation.
  A pending deletion hides financial routes while Settings remains accessible.
- `/demo` is explicitly synthetic and does not read private workspaces. The
  assistant can switch sample document type; the report demo remains a bank
  report with matching bank metadata. Session chats do not promise server history.

The older student-dashboard PR #17 is not included. The current verified
dashboard from PR #26 remains in use, with the merged summary and assistant.

## Routes and exports

`/documents`, `/upload`, `/settings`, and owned
`/workspaces/:workspaceId/{dashboard,summary,chat,transactions}` are connected.
Legacy sidebar links retain the selected workspace. Refreshing these routes on a
static host requires an `/*` to `/index.html` rewrite.

`npm run integration:check` checks the actual transport, auth page, dashboard,
summary, assistant and adapter entries. It is a static prerequisite check, not
hosted acceptance.

## Verification

From `frontend/`:

```sh
npm ci
npm test
npm run integration:check
npm run lint
npm run build
```

`npm test` runs both the complete Node regression suite (`test:unit`) and Vitest
component suite (`test:components`), with no watch process. At this integration:

- 153 Node tests passed with zero skips/failures.
- 117 component tests passed across 12 files.
- Integration prerequisites, ESLint and production build passed.
- The existing Vite large-chunk warning remains.

Added regressions exercise real routed dashboard -> summary -> assistant ->
ledger behavior with synthetic HTTP responses; account change during an in-flight
summary; transport status/Retry-After compatibility; and the isolated demo.
These are local DOM/component checks, not a hosted browser or live-provider run.

## Remaining release checks

Require the final GitHub commit's own CI and team review before merging. Deploy
the frontend and API, configure the exact frontend CORS origin and Supabase Auth
redirects, then repeat disposable two-user upload, dashboard, summary/chat,
recovery, settings/deletion and logout checks against that deployed release.
Verify live Groq separately from offline replies. Record visual/mobile/keyboard,
email callback, direct-refresh, latency and any remaining dependency advisories.
No hosted data, account, migration or provider setting was changed by this merge.
