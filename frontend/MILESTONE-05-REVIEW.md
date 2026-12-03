# Account settings and saved preferences

Reviewed on 1 December 2026 against `3c696a2` on `frontend_shlokthakkar`.
The initial working tree was clean. No commit, push, hosted account/preference
mutation, backend edit, authentication service edit or dependency change was made.

## Handoff integration

Read the next AI-HANDOFF.md, manifest, source references and backend settings schema.
Verified the ZIP SHA-256 from START-HERE.md and all source hashes from the manifest.
Reverse patch checks showed the increment was not present. The full forward check
failed on customized contracts, App.jsx, AppProviders.jsx and SettingsPage.jsx.
The four new-file additions passed and were applied separately; the existing-file
changes were integrated manually. No cumulative patch was applied. App.jsx already
keys providers by account, so no change there was needed. Added the missing
PreferencesContext/usePreferences exports required by the package.

## Implemented behavior

- Name, email, password and sign-out forms delegate to the auth owner's methods.
  Missing update methods show unavailable controls. Settings no longer calls the
  auth SDK directly. Email requests remain pending unless the owner explicitly
  confirms the new email. Profile/password/sign-out errors never claim success.
- Shared preferences load and validate the backend's supported currencies and
  light/dark theme. Unknown preferences stay unknown during outages; no default
  currency is fabricated. PATCH contains changed fields only, requires HTTP 200,
  and publishes validated server values without optimistic changes.
- Preferences remain outside the financial reset subtree. Confirmed changes reach
  all consumers and the root theme attribute. Added dark styling to the existing
  sidebar/topbar and shared form controls, retaining the Settings card stylesheet.
  Currency preferences do not relabel or convert source amounts.
- Duplicate-save locks and account-scoped reads/writes/forms prevent stale account
  results. Fixed the package's Strict Mode cleanup guard. Explicit refresh replaces
  earlier saved overrides rather than hiding later server changes behind stale
  local state. No account/financial payload is saved in browser storage.
- Financial deletion is explicitly unavailable at this step, following the supplied
  handoff sequence. The previous direct deletion implementation is removed; its
  stored operation keys remain untouched for the following integration. No
  deletion request or reload timer is scheduled by the new Settings page.

## Verification

- Clean offline npm ci from the unchanged lockfile: passed.
- UI/service tests: 54 passed, including 13 new preference/account tests covering
  changed fields, shared consumers, financial reset isolation, failed saves,
  non-optimistic updates, explicit refresh, old-account reads/writes, pending email,
  password clearing, sign-out failures and Strict Mode. Existing Settings tests
  now assert unavailable controls rather than the removed direct-deletion dialog.
- Legacy tests: 45 passed. Lint and production build passed.
- Changed-file formatting and git diff --check passed. Full frontend format:check
  still flags 20 unchanged files; they were left alone. The existing large-chunk
  build warning remains.
- Manual browser/mobile/keyboard checks and live two-account/auth/backend acceptance
  have not been performed. All behavior tests use synthetic data and mocked APIs.
  No integration:check script exists at this step.

## Remaining owner dependencies

The current auth provider lacks updateProfile({fullName}), updateEmail({email}) and
updatePassword({password}); those forms remain disabled until delivery. The existing
signOut operation is delegated unchanged, including its current error-verification
limitations. The auth owner must reject or return {error} for failed operations and
refresh shared user state on success.

Preference saves remain disabled until apiRequestWithResponse(path, options) returns
{status, data} through the existing authenticated client with cancellation and no
automatic retries. Preference reads and application of an already-saved theme work
through the existing GET transport. The frontend is integrated; live acceptance is
pending these owner deliveries. Later handoff increments have not been applied.

## Commit and push

From the repository root:

```sh
git status --short
git diff
git add frontend
git diff --cached
git commit -m "feat(settings): add account controls and saved preferences"
git push -u origin frontend_shlokthakkar
```
