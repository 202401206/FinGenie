import "./SettingsPage.css";
import { usePreferences } from "../../state/index.js";
import { mutationTransportAvailable } from "../../app/confirmedRequest.js";
import { Notice } from "../../components/ui/Notice.jsx";
import { CURRENCIES } from "./settingsService.js";
import AccountControls from "./AccountControls.jsx";
export default function SettingsPage() {
  const {
    preferences,
    status,
    error,
    saving,
    savePreferences,
    refreshPreferences,
  } = usePreferences();
  const change = (patch) => {
    savePreferences(patch).catch(() => {});
  };
  return (
    <section className={`settings-page theme-${preferences?.theme ?? "light"}`}>
      <header className="settings-header">
        <h2>Settings</h2>
      </header>
      <AccountControls />
      <section className="panel settings-card">
        <h2>Preferences</h2>
        <p>
          Currency preferences do not convert financial amounts. Statements and
          results keep their source currency.
        </p>
        {status === "loading" && (
          <p role="status">Loading saved preferences…</p>
        )}
        {error && (
          <Notice
            title="Preferences unavailable or not saved"
            error={error}
            onRetry={refreshPreferences}
          />
        )}
        {preferences && (
          <>
            <label className="settings-field">
              Default currency
              <select
                disabled={saving || !mutationTransportAvailable()}
                value={preferences.default_currency}
                onChange={(event) =>
                  change({ default_currency: event.target.value })
                }
              >
                {CURRENCIES.map((currency) => (
                  <option key={currency}>{currency}</option>
                ))}
              </select>
            </label>
            <label className="settings-field">
              Theme
              <select
                disabled={saving || !mutationTransportAvailable()}
                value={preferences.theme}
                onChange={(event) => change({ theme: event.target.value })}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
          </>
        )}
        {saving && <p role="status">Saving preferences…</p>}
        {!mutationTransportAvailable() && (
          <p>
            Preference changes await the authenticated response-confirmation
            update.
          </p>
        )}
      </section>
      <section className="panel settings-card">
        <h2>Financial data</h2>
        <p>
          Financial data deletion is unavailable while its confirmation and
          recovery controls are being connected.
        </p>
      </section>
    </section>
  );
}
