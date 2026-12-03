import "./SettingsPage.css";
import { usePreferences } from "../../state/index.js";
import { mutationTransportAvailable } from "../../app/confirmedRequest.js";
import AccountControls from "./AccountControls.jsx";
import DeletionPanel from "./DeletionPanel.jsx";
import {
  INTERFACE_DEFAULTS,
  PAGES,
} from "../../context/interfacePreferences.js";
function ThemePreview({ theme }) {
  return (
    <span className="theme-preview" data-theme={theme} aria-hidden="true">
      <span className="theme-preview-sidebar">
        <span className="theme-preview-logo">F</span>
        <i />
        <i />
        <i />
      </span>
      <span className="theme-preview-content">
        <span className="theme-preview-topbar">Financial Dashboard</span>
        <span className="theme-preview-overview">
          <i className="theme-preview-lead" />
          <span className="theme-preview-chart">
            <i />
            <i />
            <i />
          </span>
        </span>
        <span className="theme-preview-metrics">
          <i />
          <i />
        </span>
      </span>
    </span>
  );
}

export default function SettingsPage() {
  const {
    settings,
    theme,
    status: preferencesStatus,
    error,
    errorField,
    saving: savingSetting,
    updateSetting,
    retryPreferences,
    interface: local = INTERFACE_DEFAULTS,
    updateInterface,
    setAppearance,
  } = usePreferences();
  const preferencesError = error?.message ?? error;
  const demo = preferencesStatus === "demo";
  const appearance =
    local.followSystem && savingSetting !== "theme" ? "system" : theme;
  const privacy = local.privacy;
  const disabled = !demo && !mutationTransportAvailable();
  return (
    <div className="settings-page">
      <header className="settings-page-header">
        <h1>Settings</h1>
      </header>
      <div className="settings-layout">
        <section className="settings-card settings-card--appearance">
          <div className="settings-card-heading">
            <div className="settings-section-icon" aria-hidden="true">
              ◐
            </div>
            <div>
              <h2>Appearance</h2>
              <p>Choose how your workspace looks.</p>
            </div>
          </div>

          <div className="theme-options" role="group" aria-label="Color theme">
            {["light", "dark"].map((option) => (
              <button
                key={option}
                type="button"
                className="theme-option"
                aria-pressed={appearance === option}
                disabled={
                  disabled ||
                  !["ready", "demo"].includes(preferencesStatus) ||
                  Boolean(savingSetting)
                }
                onClick={() => setAppearance?.(option)}
              >
                <ThemePreview theme={option} />
                <span className="theme-option-label">
                  {option === "light" ? "Light mode" : "Dark mode"}
                  <span className="theme-radio" aria-hidden="true" />
                </span>
              </button>
            ))}
          </div>

          <div className="settings-option-list">
            <label className="settings-option">
              <span>
                <strong>Follow system appearance</strong>
                <small>
                  Use your device’s light or dark setting in this browser.
                </small>
              </span>
              <input
                type="checkbox"
                checked={local.followSystem}
                onChange={(event) =>
                  updateInterface("followSystem", event.target.checked)
                }
              />
            </label>
            <label className="settings-option">
              <span>
                <strong>Interface animations</strong>
                <small>
                  Animate navigation and feedback when your device allows
                  motion.
                </small>
              </span>
              <input
                type="checkbox"
                checked={local.animations}
                onChange={(event) =>
                  updateInterface("animations", event.target.checked)
                }
              />
            </label>
          </div>

          {savingSetting === "theme" && (
            <p className="settings-helper" role="status">
              Saving theme preference...
            </p>
          )}

          {errorField === "theme" && (
            <p className="settings-action-error" role="alert">
              {preferencesError}
            </p>
          )}

          <p className="settings-helper">
            {preferencesStatus === "demo"
              ? "Demo appearance is saved in this browser."
              : "Your appearance preference is saved to your account."}
          </p>
        </section>

        {demo ? (
          <section className="settings-card">
            <h2>Account</h2>
            <p>Sign in to manage your account.</p>
            <button className="settings-save-button" disabled>
              Save changes
            </button>
          </section>
        ) : (
          <AccountControls />
        )}
        <section className="settings-card settings-card--workspace">
          <div className="settings-card-heading">
            <div>
              <h2>Workspace</h2>
              <p>Set how FinGenie opens in this browser.</p>
            </div>
          </div>
          <label className="settings-field">
            <span>Default landing page</span>
            <select
              value={local.landingPage}
              onChange={(event) =>
                updateInterface("landingPage", event.target.value)
              }
            >
              {PAGES.map(({ id, title }) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <p className="settings-helper">
            If the page needs a document, FinGenie opens Documents first.
          </p>
          <div className="settings-option-list">
            <label className="settings-option">
              <span>
                <strong>Remember sidebar state</strong>
                <small>
                  Keep the desktop sidebar expanded or collapsed between visits.
                </small>
              </span>
              <input
                type="checkbox"
                checked={local.rememberSidebar}
                onChange={(event) =>
                  updateInterface("rememberSidebar", event.target.checked)
                }
              />
            </label>
          </div>
        </section>

        <section className="settings-card settings-card--currency">
          <div className="settings-card-heading">
            <div className="settings-section-icon" aria-hidden="true">
              ₹
            </div>
            <div>
              <h2>Display preferences</h2>
              <p>Choose your default currency.</p>
            </div>
          </div>

          {preferencesStatus === "loading" && (
            <div className="settings-loading" role="status">
              <span className="settings-helper">
                Loading saved preferences…
              </span>
              <span className="fg-skeleton" aria-hidden="true" />
            </div>
          )}

          {["signed-out", "demo"].includes(preferencesStatus) && (
            <p className="settings-helper">
              Sign in to set your default currency.
            </p>
          )}

          {preferencesStatus === "error" && (
            <div>
              <p className="settings-action-error" role="alert">
                {preferencesError}
              </p>
              <button
                type="button"
                className="cancel-button"
                onClick={retryPreferences}
              >
                Retry loading preferences
              </button>
            </div>
          )}

          {preferencesStatus === "ready" && settings && (
            <>
              <div className="settings-fields">
                <label className="settings-field">
                  <span>Default currency</span>
                  <select
                    value={settings.currency}
                    disabled={disabled || Boolean(savingSetting)}
                    onChange={(event) => {
                      updateSetting("currency", event.target.value);
                    }}
                  >
                    <option value="INR">INR — Indian Rupee (₹)</option>
                    <option value="USD">USD — US Dollar ($)</option>
                    <option value="EUR">EUR — Euro (€)</option>
                    <option value="GBP">GBP — British Pound (£)</option>
                    <option value="AED">AED — UAE Dirham</option>
                    <option value="AUD">AUD — Australian Dollar (A$)</option>
                    <option value="CAD">CAD — Canadian Dollar (C$)</option>
                    <option value="JPY">JPY — Japanese Yen (¥)</option>
                  </select>
                </label>
              </div>

              {preferencesError && errorField === "currency" && (
                <p className="settings-action-error" role="alert">
                  {preferencesError}
                </p>
              )}

              {savingSetting === "currency" && (
                <p className="settings-helper" role="status">
                  Saving currency preference...
                </p>
              )}
            </>
          )}

          <p className="settings-helper">
            Currency preferences do not convert financial amounts. Uploaded
            statements keep their original currencies.
          </p>

          <div className="settings-option-list">
            <label className="settings-field">
              <span>Interface density</span>
              <select
                value={local.density}
                onChange={(event) =>
                  updateInterface("density", event.target.value)
                }
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </label>
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <div>
              <h2>Privacy</h2>
            </div>
          </div>
          <label className="settings-option">
            <span>
              <strong>Privacy mode</strong>
              <small>
                Hide financial amounts, charts, and financial text such as
                reports and Assistant conversations while sharing your screen.
              </small>
            </span>
            <input
              type="checkbox"
              checked={privacy}
              onChange={(event) =>
                updateInterface("privacy", event.target.checked)
              }
            />
          </label>
        </section>

        <section className="settings-card">
          <div className="settings-card-heading">
            <div>
              <h2>Keyboard shortcuts</h2>
            </div>
          </div>
          <dl className="settings-shortcuts">
            <div>
              <dt>Search pages and actions</dt>
              <dd>
                <kbd>⌘ or Ctrl</kbd> <kbd>K</kbd>
              </dd>
            </div>
            <div>
              <dt>Collapse or expand the sidebar</dt>
              <dd>
                <kbd>Alt / Option</kbd> <kbd>Shift</kbd> <kbd>B</kbd>
              </dd>
            </div>
            <div>
              <dt>Close a dialog or drawer</dt>
              <dd>
                <kbd>Esc</kbd>
              </dd>
            </div>
          </dl>
          <p className="settings-helper">
            The sidebar shortcut is disabled while editing text.
          </p>
        </section>

        {demo ? (
          <section className="settings-card">
            <h2>Data management</h2>
            <p>Demo documents are synthetic.</p>
            <button className="delete-button" disabled>
              Delete all data
            </button>
          </section>
        ) : (
          <DeletionPanel />
        )}
        {disabled && (
          <p>
            Preference changes await the authenticated response-confirmation
            update.
          </p>
        )}
      </div>
    </div>
  );
}
