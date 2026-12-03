import { useLayoutEffect, useRef, useState } from "react";
import "./SettingsPage.css";

import { apiRequest } from "../../services/api.js";
import { supabase } from "../../services/supabase.js";
import { useAuth } from "../../hooks/useAuth.js";
import { usePreferences } from "../../hooks/usePreferences.js";
import { useToast } from "../../hooks/useToast.js";
import {
  INTERFACE_DEFAULTS,
  PAGES,
} from "../../context/interfacePreferences.js";
import { Modal } from "../../components/layout/Modal.jsx";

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

export default function SettingsPage({
  onDeletionState,
  resumeDeletionWithoutKey = false,
}) {
  const { user, session, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;

  // Prevent a late response from an old account from updating the current page.
  const currentUserIdRef = useRef(userId);
  currentUserIdRef.current = userId;

  const {
    settings,
    theme,
    status: preferencesStatus,
    error: preferencesError,
    errorField,
    saving: savingSetting,
    updateSetting,
    retryPreferences,
    interface: local = INTERFACE_DEFAULTS,
    updateInterface,
    setAppearance,
  } = usePreferences();

  const [fullName, setFullName] = useState(
    user?.user_metadata?.full_name || "",
  );
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountError, setAccountError] = useState("");

  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [pendingDeletionKey, setPendingDeletionKey] = useState("");
  const [resumeWithoutKey, setResumeWithoutKey] = useState(false);
  const notify = useToast();
  const appearance =
    local.followSystem && savingSetting !== "theme" ? "system" : theme;
  const privacy = local.privacy;

  const deletionStorageKey = userId
    ? `fingenie:delete-financial-data:${userId}`
    : null;

  // Keep the editable name synchronized with Supabase Auth.
  useLayoutEffect(() => {
    setFullName(user?.user_metadata?.full_name || "");
    setAccountError("");
  }, [user?.id, user?.user_metadata?.full_name]);

  // Restore an unfinished deletion operation for this signed-in account.
  useLayoutEffect(() => {
    setAccountSaving(false);
    setShowDeleteConfirmation(false);
    setDeleting(false);
    setDeleteError("");
    if (!deletionStorageKey) {
      setPendingDeletionKey("");
      setResumeWithoutKey(false);
      return;
    }

    try {
      setPendingDeletionKey(localStorage.getItem(deletionStorageKey) || "");
    } catch {
      setPendingDeletionKey("");
    }
    setResumeWithoutKey(false);
  }, [deletionStorageKey]);

  // Only the full name can be changed. Email is read-only.
  async function handleSaveAccount() {
    if (!supabase || !user) {
      setAccountError("Please sign in before updating your name.");
      return;
    }

    const currentName = user.user_metadata?.full_name || "";
    const newName = fullName.trim();

    if (!newName) {
      setAccountError("Please enter your full name.");
      return;
    }

    if (newName === currentName) {
      setAccountError("");
      notify("Your name is already up to date.");
      return;
    }

    const accountId = userId;
    setAccountSaving(true);
    setAccountError("");

    try {
      const { data, error } = await supabase.auth.updateUser({
        data: {
          ...(user.user_metadata || {}),
          full_name: newName,
        },
      });

      if (currentUserIdRef.current !== accountId) return;
      if (error) throw error;

      setFullName(data.user?.user_metadata?.full_name || newName);
      notify("Your name was updated.");
    } catch (error) {
      if (currentUserIdRef.current !== accountId) return;
      setAccountError(error.message || "Unable to update your name.");
      notify("Could not save your profile.", "error");
    } finally {
      if (currentUserIdRef.current === accountId) setAccountSaving(false);
    }
  }

  async function performDataDeletion({ omitKey = false } = {}) {
    if (
      !userId ||
      !deletionStorageKey ||
      session?.user?.id !== userId ||
      !session.access_token
    ) {
      setDeleteError("Please sign in before deleting your financial data.");
      return;
    }

    const accountId = userId;
    let deletionKey = null;

    try {
      if (!omitKey) {
        deletionKey =
          localStorage.getItem(deletionStorageKey) || pendingDeletionKey;

        // Generate one key after confirmation and reuse it for retries.
        if (!deletionKey) {
          if (!window.crypto?.randomUUID) {
            throw new Error(
              "Your browser does not support secure deletion requests.",
            );
          }

          deletionKey = window.crypto.randomUUID();
          localStorage.setItem(deletionStorageKey, deletionKey);
        }

        setPendingDeletionKey(deletionKey);
      }

      setDeleting(true);
      onDeletionState?.(accountId, omitKey ? "resume" : "pending");
      setDeleteError("");

      const headers = deletionKey ? { "Idempotency-Key": deletionKey } : {};

      const response = await apiRequest(
        "/me/data",
        {
          method: "DELETE",
          headers,
        },
        session.access_token,
      );

      if (currentUserIdRef.current !== accountId) return;

      if (response?.status !== "deleted") {
        throw new Error(
          "The server did not confirm that your financial data was deleted.",
        );
      }

      localStorage.removeItem(deletionStorageKey);
      localStorage.removeItem("fingenie-settings");

      setPendingDeletionKey("");
      setResumeWithoutKey(false);
      setShowDeleteConfirmation(false);
      notify("Your financial data was deleted.");

      // Notify other screens after confirmed deletion.
      window.dispatchEvent(
        new CustomEvent("fingenie:financial-data-deleted", {
          detail: { userId: accountId },
        }),
      );

      // Reload to discard financial data still held in mounted page state.
      window.setTimeout(() => {
        if (currentUserIdRef.current === accountId) window.location.reload();
      }, 900);
    } catch (error) {
      if (currentUserIdRef.current !== accountId) return;

      const details = error.rawDetail || {};

      if (error.code === "data_deletion_pending" && details.operation_id) {
        localStorage.setItem(deletionStorageKey, details.operation_id);
        setPendingDeletionKey(details.operation_id);
        setResumeWithoutKey(false);
        onDeletionState?.(accountId, "pending");
      } else if (error.code === "data_deletion_in_progress") {
        localStorage.removeItem(deletionStorageKey);
        setPendingDeletionKey("");
        setResumeWithoutKey(true);
        onDeletionState?.(accountId, "resume");
      } else if (error.code === "deletion_request_outdated") {
        localStorage.removeItem(deletionStorageKey);
        setPendingDeletionKey("");
        setResumeWithoutKey(false);
        setShowDeleteConfirmation(true);
        onDeletionState?.(accountId, null);
      }

      setDeleteError(
        error.message || "Unable to confirm data deletion. Please try again.",
      );
      notify("Financial data deletion needs attention.", "error");
    } finally {
      if (currentUserIdRef.current === accountId) {
        setDeleting(false);
      }
    }
  }

  function handleDeleteAllData() {
    setShowDeleteConfirmation(false);
    setDeleteError("");
    performDataDeletion();
  }

  function handleResumeDeletion() {
    setDeleteError("");
    performDataDeletion({
      omitKey: resumeWithoutKey || resumeDeletionWithoutKey,
    });
  }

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

        <section className="settings-card settings-card--profile">
          <div className="settings-card-heading">
            <div className="settings-section-icon">
              <span aria-hidden="true">◎</span>
            </div>
            <div>
              <h2>Account</h2>
              <p>Manage the name on your account.</p>
            </div>
          </div>

          <div className="settings-fields">
            <label className="settings-field">
              <span>Full name</span>
              <input
                type="text"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Enter your full name"
                autoComplete="name"
                disabled={authLoading || accountSaving || !user}
              />
            </label>

            <label className="settings-field">
              <span>Email address</span>
              <input
                type="email"
                value={user?.email || ""}
                readOnly
                disabled={authLoading || !user}
                autoComplete="email"
              />
            </label>
          </div>

          {accountError && (
            <p className="settings-action-error" role="alert">
              {privacy ? "Check the name or try saving again." : accountError}
            </p>
          )}

          <div className="settings-actions">
            <button
              type="button"
              className="settings-save-button"
              onClick={handleSaveAccount}
              disabled={authLoading || accountSaving || !user}
            >
              {accountSaving ? "Saving..." : "Save changes"}
            </button>
          </div>

          <p className="settings-helper">
            Your name can be updated at any time. Your email address is linked
            to your account and cannot be changed from Settings.
          </p>
        </section>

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
                    disabled={Boolean(savingSetting)}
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
                <p className="settings-helper">Saving currency preference...</p>
              )}
            </>
          )}

          <p className="settings-helper">
            Uploaded statements keep their original currencies.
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

        <section className="settings-card danger-card">
          <div className="settings-card-heading">
            <div
              className="settings-section-icon danger-icon"
              aria-hidden="true"
            >
              !
            </div>
            <div>
              <h2>Data management</h2>
              <p>
                Manage your uploaded documents and associated financial data.
              </p>
            </div>
          </div>

          <div className="danger-row">
            <div>
              <h3>Delete all my data</h3>
              <p>
                Permanently delete your uploaded financial documents,
                workspaces, transactions and associated financial data. Your
                FinGenie login account and saved preferences will remain.
              </p>
            </div>
            <button
              type="button"
              className="delete-button"
              onClick={() => {
                setDeleteError("");
                setShowDeleteConfirmation(true);
              }}
              disabled={authLoading || !user || deleting}
            >
              Delete all data
            </button>
          </div>

          {deleteError && (
            <p className="settings-action-error" role="alert">
              {privacy
                ? "Review the deletion status below and resume any pending operation."
                : deleteError}
            </p>
          )}

          {(pendingDeletionKey ||
            resumeWithoutKey ||
            resumeDeletionWithoutKey) && (
            <div className="delete-confirmation">
              <h3>Deletion needs to be resumed</h3>
              <p>
                A previous deletion request has not yet been confirmed as
                complete. Resume that same operation instead of starting a new
                one.
              </p>
              <div className="confirmation-actions">
                <button
                  type="button"
                  className="delete-button"
                  onClick={handleResumeDeletion}
                  disabled={!user || deleting}
                >
                  {deleting ? "Resuming..." : "Resume deletion"}
                </button>
              </div>
            </div>
          )}

          <Modal
            open={showDeleteConfirmation}
            className="settings-delete-dialog"
            role="alertdialog"
            labelledBy="delete-title"
            onDismiss={() => setShowDeleteConfirmation(false)}
          >
            <h3 id="delete-title">Are you sure?</h3>
            <p>
              This action permanently deletes your financial data and cannot be
              undone. Your login account, name, email and saved preferences will
              remain unchanged.
            </p>
            <div className="confirmation-actions">
              <button
                type="button"
                className="cancel-button"
                autoFocus
                onClick={() => setShowDeleteConfirmation(false)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="delete-button"
                onClick={handleDeleteAllData}
                disabled={deleting}
              >
                {deleting ? "Deleting..." : "Confirm deletion"}
              </button>
            </div>
          </Modal>
        </section>
      </div>
    </div>
  );
}
