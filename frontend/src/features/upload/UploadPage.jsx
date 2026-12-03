import { useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "../../hooks/useAuth.js";
import { uploadBankStatement } from "./uploadService.js";
import { usePreferences } from "../../hooks/usePreferences.js";
import { useToast } from "../../hooks/useToast.js";
import { isRecoveryPending } from "../../services/api.js";
import { Modal } from "../../components/layout/Modal.jsx";
import "./UploadPage.css";

const ALLOWED_EXTENSIONS = [".csv", ".xlsx"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MiB

function validateFile(file) {
  if (!file) {
    return "Please select a bank statement first.";
  }

  const fileName = file.name.toLowerCase();

  const hasAllowedExtension = ALLOWED_EXTENSIONS.some((extension) =>
    fileName.endsWith(extension),
  );

  if (!hasAllowedExtension) {
    return "Unsupported file type. Please choose a CSV or XLSX file.";
  }

  if (file.size === 0) {
    return "This file is empty. Please select another file.";
  }

  if (file.size > MAX_FILE_SIZE) {
    return "File size exceeds 5 MiB. Please select a smaller file.";
  }

  return "";
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatWorkspaceDate(dateValue) {
  if (!dateValue) {
    return "Date unavailable";
  }

  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function UploadPage({
  onSelectWorkspace,
  workspaceList,
  deletionPending,
}) {
  const { session, user, loading: authLoading } = useAuth();
  const fileInputRef = useRef(null);
  const notify = useToast();
  const privacy = usePreferences()?.interface?.privacy;
  const {
    items: workspaces = [],
    status: workspaceStatus = "signed-out",
    error: workspaceError,
    refresh: handleRefreshWorkspaces,
  } = workspaceList ?? {};

  // Track the authenticated user ID so we can detect account switches.
  // A routine access-token refresh for the SAME user does not change this value.
  const currentUserId = user?.id ?? null;

  // Upload-request generation counter: incremented on each upload attempt and
  // on account change so a late response from an older user/request is ignored.
  const uploadGenRef = useRef(0);

  // Form state.
  const [userType, setUserType] = useState("personal");
  const [file, setFile] = useState(null);

  // Status: idle | ready | uploading | success | error | uncertain
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const hasSession = Boolean(
    currentUserId &&
    session?.user?.id === currentUserId &&
    session.access_token,
  );

  /**
   * When the authenticated user ID changes (login, logout, account switch),
   * clear all upload-specific state so the new user cannot see the previous
   * user's selected file or upload receipt.
   * A same-user token refresh keeps currentUserId unchanged, so this effect
   * does NOT fire and the form state is preserved.
   */
  useLayoutEffect(() => {
    // Invalidate any in-flight upload for the previous account
    uploadGenRef.current += 1;

    // Reset form
    setFile(null);
    setStatus("idle");
    setError("");
    setResult(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    return () => {
      uploadGenRef.current += 1;
    };
  }, [currentUserId]);

  function resetMessages() {
    setError("");
    setResult(null);
    setStatus("idle");
  }

  function handleUserTypeChange(event) {
    setUserType(event.target.value);
    resetMessages();
  }

  function handleFileChange(event) {
    const selectedFile = event.target.files?.[0] ?? null;

    setFile(selectedFile);
    resetMessages();

    // Allows the user to select the same file again.
    event.target.value = "";
  }

  function handleRemoveFile() {
    setFile(null);
    resetMessages();

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  /**
   * Continue validates the selection.
   * It does NOT upload the file yet.
   */
  function handleSubmit(event) {
    event.preventDefault();

    if (!userType) {
      setError("Please select Personal or Business account type.");
      setStatus("error");
      return;
    }

    const validationError = validateFile(file);

    if (validationError) {
      setError(validationError);
      setStatus("error");
      return;
    }

    setError("");
    setResult(null);
    setStatus("ready");
  }

  /**
   * Import Statement sends the actual upload request.
   * Associates this upload with the current account (uploadGenRef) so a late
   * response from a previous account or stale request is silently discarded.
   */
  async function handleImportStatement() {
    if (status === "uploading" || deletionPending) {
      return;
    }

    if (authLoading) {
      setError("Please wait while your sign-in status is being checked.");
      setStatus("error");
      return;
    }

    if (!hasSession) {
      setError("Please sign in before uploading your bank statement.");
      setStatus("error");
      return;
    }

    setError("");
    setResult(null);
    setStatus("uploading");

    // Stamp this upload request; any response with a different generation is stale
    const uploadGen = ++uploadGenRef.current;

    try {
      const response = await uploadBankStatement({
        userType,
        file,
        token: session.access_token,
      });

      // Discard if account changed or component unmounted while upload was in flight
      if (uploadGenRef.current !== uploadGen) return;

      // The backend has successfully created the workspace.
      setResult(response);
      setStatus("success");
      notify("Statement uploaded.");

      // Refresh Recent Documents after successful upload.
      handleRefreshWorkspaces?.({ supersede: true });
    } catch (uploadError) {
      // Discard late error responses from a previous account/request
      if (uploadGenRef.current !== uploadGen) return;
      const isNetworkError =
        uploadError instanceof TypeError ||
        uploadError.code === "NETWORK_ERROR";
      const isPendingRecovery = isRecoveryPending(uploadError);

      if (isPendingRecovery) {
        setError(
          `Upload outcome could not be confirmed immediately (${uploadError.code}). The backend may still be processing or recovering this upload. Please refresh Recent Documents below to inspect your workspace details before attempting another upload. If the outcome remains unclear, contact the backend lead.`,
        );
        // Refresh workspaces to check whether the backend saved the file.
        handleRefreshWorkspaces?.({ supersede: true });
        setStatus("uncertain");
        notify("Upload status is uncertain. Check Recent documents.", "error");
      } else if (isNetworkError) {
        setError(
          "The connection was interrupted. Your upload may have reached the backend. Check Recent Documents before attempting another upload.",
        );

        // Refresh workspaces to check whether the backend saved the file.
        handleRefreshWorkspaces?.({ supersede: true });
        setStatus("uncertain");
        notify("Upload status is uncertain. Check Recent documents.", "error");
      } else {
        setError(
          uploadError instanceof Error
            ? uploadError.message
            : "Something went wrong. Please try again.",
        );

        setStatus("error");
        notify("Could not upload the statement.", "error");
      }
    }
  }

  function handleCancelAndStartOver() {
    setFile(null);
    resetMessages();

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  return (
    <div className="fg-page">
      <header className="fg-upload-heading">
        <h1>Documents</h1>
        <p>
          Upload a bank statement or reopen a workspace to continue your
          analysis.
        </p>
      </header>

      {/* Upload and Workspace section */}
      <section className="fg-workbench">
        {/* Upload form card */}
        <section className="fg-form-card">
          <div className="fg-form-header">
            <h2>Add a bank statement</h2>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            {/* Account type selection */}
            <fieldset
              className="fg-account-types"
              disabled={status === "uploading"}
            >
              <legend>Account type</legend>
              <div>
                {["personal", "business"].map((type) => (
                  <label key={type}>
                    <input
                      type="radio"
                      name="user-type"
                      value={type}
                      checked={userType === type}
                      onChange={handleUserTypeChange}
                    />
                    <span>{type === "personal" ? "Personal" : "Business"}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              id="statement-file-input"
              hidden
              accept=".csv,.xlsx"
              onChange={handleFileChange}
              disabled={status === "uploading"}
            />

            <button
              type="button"
              className={`fg-dropzone ${file ? "has-file" : ""}`}
              onClick={() => fileInputRef.current?.click()}
              disabled={status === "uploading"}
            >
              <span className="fg-dropzone-icon" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M12 16.5V3.75m0 0L7.5 8.25m4.5-4.5 4.5 4.5" />
                  <path d="M20.25 14.25v4.5a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5v-4.5" />
                </svg>
              </span>

              <span className="fg-dropzone-copy">
                <strong>
                  {file ? "Choose a different file" : "Choose statement file"}
                </strong>
                <span>CSV or XLSX · up to 5 MiB</span>
              </span>
            </button>

            {/* Selected file preview */}
            {file && (
              <div className="fg-file-preview">
                <div className="fg-file-pill">
                  <div className="fg-file-pill-icon" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    >
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                      <path d="M14 2v6h6" />
                    </svg>
                  </div>

                  <div className="fg-file-pill-info">
                    <strong>{file.name}</strong>
                    <span>{formatFileSize(file.size)}</span>
                  </div>

                  <button
                    type="button"
                    className="fg-remove-file"
                    onClick={handleRemoveFile}
                    aria-label="Remove selected file"
                    disabled={status === "uploading"}
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}

            {/* Error message */}
            {error && status === "error" && (
              <div className="fg-message fg-message-error" role="alert">
                <strong>Upload issue</strong>
                <span>
                  {privacy
                    ? "Review the selected file and try again when ready."
                    : error}
                </span>
              </div>
            )}

            {/* Uncertain network or pending-recovery state */}
            {status === "uncertain" && (
              <div className="fg-message fg-message-warning" role="status">
                <strong>Check recent documents</strong>
                <span>{error}</span>

                <button
                  type="button"
                  className="fg-button fg-cancel-button"
                  onClick={handleRefreshWorkspaces}
                >
                  Refresh Recent Documents
                </button>
              </div>
            )}

            {/* Success state */}
            {status === "success" && result && (
              <div className="fg-message fg-message-success" role="status">
                <strong>Statement uploaded</strong>

                <span>
                  {!privacy && result.workspace?.name
                    ? `Your workspace "${result.workspace.name}" has been created.`
                    : "Your statement has been saved successfully."}
                </span>

                <div className="fg-upload-recovery-actions">
                  {onSelectWorkspace && result?.workspace?.id && (
                    <button
                      type="button"
                      className="fg-button fg-button--primary fg-import-button"
                      onClick={() =>
                        onSelectWorkspace(result.workspace.id, result.workspace)
                      }
                    >
                      View Transactions Ledger →
                    </button>
                  )}
                  <button
                    type="button"
                    className="fg-button fg-cancel-button"
                    onClick={handleCancelAndStartOver}
                  >
                    Upload another statement
                  </button>
                </div>
              </div>
            )}

            {/* Initial form submit button */}
            {status === "idle" && (
              <div className="fg-form-actions">
                <button
                  type="submit"
                  className="fg-button fg-button--primary fg-submit-button"
                  disabled={!file || deletionPending}
                >
                  Review upload <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
          </form>

          {/* Step 2: Upload confirmation modal / drawer */}
          {(status === "ready" || status === "uploading") && (
            <Modal
              className="fg-confirm-modal"
              labelledBy="confirm-modal-title"
              onDismiss={() => {
                if (status !== "uploading") handleCancelAndStartOver();
              }}
            >
              <div className="fg-confirm-header">
                <h3 id="confirm-modal-title">Confirm upload</h3>
                <p>
                  Your selected statement will be uploaded and saved to your
                  financial workspace.
                </p>
              </div>

              <div className="fg-confirm-details">
                <div className="fg-confirm-row">
                  <span>Account type</span>
                  <strong>
                    {userType === "business"
                      ? "Business account"
                      : "Personal account"}
                  </strong>
                </div>

                <div className="fg-confirm-row">
                  <span>File name</span>
                  <strong>{file?.name}</strong>
                </div>

                <div className="fg-confirm-row">
                  <span>File size</span>
                  <strong>{file ? formatFileSize(file.size) : "0 B"}</strong>
                </div>
              </div>

              <div className="fg-confirm-actions">
                <button
                  type="button"
                  className="fg-button fg-cancel-button"
                  autoFocus
                  onClick={handleCancelAndStartOver}
                  disabled={status === "uploading"}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="fg-button fg-button--primary fg-import-button"
                  onClick={handleImportStatement}
                  disabled={status === "uploading"}
                >
                  {status === "uploading" ? (
                    <>
                      <span className="fg-button-spinner" aria-hidden="true" />
                      Uploading statement...
                    </>
                  ) : (
                    "Upload Statement"
                  )}
                </button>
              </div>
            </Modal>
          )}
        </section>

        {/* Recent Documents */}
        <section className="fg-recent-section">
          <div className="fg-recent-heading">
            <div>
              <h2>Recent documents</h2>
            </div>

            <button
              type="button"
              className="fg-button fg-refresh-button"
              onClick={handleRefreshWorkspaces}
              disabled={
                deletionPending ||
                ["idle", "loading", "signed-out"].includes(workspaceStatus)
              }
              title="Refresh workspaces"
            >
              ↻ Refresh
            </button>
          </div>

          <div className="fg-recent-list">
            {["idle", "loading"].includes(workspaceStatus) && (
              <div className="fg-recent-loading" role="status">
                <span>Loading recent documents…</span>
                <div className="fg-recent-skeleton" aria-hidden="true">
                  <span className="fg-skeleton" />
                  <span className="fg-skeleton" />
                  <span className="fg-skeleton" />
                </div>
              </div>
            )}

            {deletionPending && (
              <p className="fg-recent-note">
                Documents and uploads are paused during financial data deletion.
              </p>
            )}
            {!deletionPending && workspaceStatus === "signed-out" && (
              <p className="fg-recent-note">
                Sign in to view your saved financial workspaces.
              </p>
            )}

            {workspaceStatus === "empty" && (
              <p className="fg-recent-note">
                You haven't uploaded any statements yet. Your workspaces will
                appear here after your first successful upload.
              </p>
            )}

            {workspaceStatus === "error" && (
              <div className="fg-message fg-message-error" role="alert">
                <strong>Unable to load recent documents</strong>
                <span>
                  {privacy
                    ? "Try reloading the document list."
                    : workspaceError}
                </span>

                <button
                  type="button"
                  className="fg-button fg-cancel-button"
                  onClick={handleRefreshWorkspaces}
                >
                  Try again
                </button>
              </div>
            )}

            {workspaceStatus === "loaded" &&
              workspaces.map((workspace, index) => (
                <article className="fg-analysis-card" key={workspace.id}>
                  <div className="fg-analysis-icon" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    >
                      <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" />
                      <path d="M13 2v7h7M8 14h8M8 18h8" />
                    </svg>
                  </div>

                  <div className="fg-analysis-details">
                    <strong>
                      {privacy ? `Workspace ${index + 1}` : workspace.name}
                    </strong>

                    <span>
                      {workspace.user_type === "business"
                        ? "Business"
                        : "Personal"}{" "}
                      • {formatWorkspaceDate(workspace.created_at)}
                    </span>
                  </div>

                  <span className="fg-document-type">
                    {workspace.document_type === "bank_statement"
                      ? "Bank statement"
                      : workspace.document_type === "balance_sheet"
                        ? "Balance sheet"
                        : workspace.document_type}
                  </span>

                  <button
                    type="button"
                    className="fg-button fg-dashboard-button"
                    onClick={() =>
                      onSelectWorkspace &&
                      onSelectWorkspace(workspace.id, workspace)
                    }
                    title={
                      workspace.document_type === "balance_sheet"
                        ? "View balance sheet dashboard"
                        : "View transaction ledger for this workspace"
                    }
                  >
                    {workspace.document_type === "balance_sheet"
                      ? "View Dashboard"
                      : "View Transactions"}
                    <span aria-hidden="true">→</span>
                  </button>
                </article>
              ))}
          </div>
        </section>
      </section>
    </div>
  );
}
