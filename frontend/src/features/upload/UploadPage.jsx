import { useToast } from "../../hooks/useToast.js";
import { usePreferences } from "../../hooks/usePreferences.js";
import RecoveryPanel from "./RecoveryPanel.jsx";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./UploadPage.css";
import { useAppAuth } from "../../app/authAdapter.js";
import {
  mutationTransportAvailable,
  operationError,
} from "../../app/confirmedRequest.js";
import { useFinancialData, useWorkspace } from "../../state/index.js";
import { Notice } from "../../components/ui/Notice.jsx";
import { uploadDocument, validateUpload } from "./uploadService.js";
export default function UploadPage() {
  const notify = useToast();
  const privacy = usePreferences()?.interface?.privacy;
  const { user } = useAppAuth();
  const { financialEpoch, deletionPending } = useFinancialData();
  const { refreshWorkspaces, workspaces, listStatus, listError } =
    useWorkspace();
  const navigate = useNavigate();
  const [userType, setUserType] = useState("personal");
  const [documentType, setDocumentType] = useState("bank_statement");
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [now, setNow] = useState(Date.now());
  const lock = useRef(false);
  const controller = useRef(null);
  const scope = `${user?.id}:${financialEpoch}:${deletionPending}`;
  const current = useRef(scope);
  current.current = scope;
  const input = useRef(null);
  useEffect(() => {
    current.current = scope;
    return () => {
      current.current = null;
      controller.current?.abort();
    };
  }, [scope]);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);
  const chooseFile = (candidate) => {
    if (lock.current || deletionPending) return;
    setFile(candidate);
    setError(null);
    try {
      if (candidate)
        validateUpload({ userType, documentType, file: candidate });
    } catch (problem) {
      setError(operationError(problem));
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    if (lock.current || deletionPending || uncertain || cooldown > Date.now())
      return;
    try {
      validateUpload({ userType, documentType, file });
    } catch (problem) {
      setError(operationError(problem));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    const stamp = scope;
    controller.current = new AbortController();
    try {
      const result = await uploadDocument(
        { userType, documentType, file },
        controller.current.signal,
      );
      if (current.current !== stamp) return;
      refreshWorkspaces();
      notify("Document uploaded.");
      setFile(null);
      navigate(
        `/workspaces/${encodeURIComponent(result.workspace.id)}/dashboard?documentId=${encodeURIComponent(result.document.id)}`,
      );
    } catch (problem) {
      if (current.current !== stamp) return;
      const normalized = operationError(problem);
      setError(normalized);
      notify("Upload not confirmed.", "error");
      if (normalized.status === 429) {
        const receivedAt = Date.now();
        setNow(receivedAt);
        setCooldown(receivedAt + (normalized.retryAfterSeconds ?? 60) * 1000);
      }
      if (
        normalized.code !== "transport_unavailable" &&
        (!normalized.status ||
          normalized.status >= 500 ||
          normalized.code === "unconfirmed_response")
      )
        setUncertain(true);
    } finally {
      lock.current = false;
      if (current.current === stamp) setBusy(false);
    }
  };
  if (deletionPending)
    return (
      <Notice title="Uploads paused during deletion">
        <Link to="/settings">Resume deletion in Settings</Link>
      </Notice>
    );
  return (
    <section className="fg-page">
      <header className="fg-upload-heading">
        <h1>Upload document</h1>
        <p>
          UTF-8 comma-separated CSV or ordinary unencrypted XLSX, at most 5 MiB.
          The server validates the contents and supported layout. One document
          creates one workspace.
        </p>
      </header>
      {!mutationTransportAvailable() && (
        <Notice
          title="Uploads unavailable"
          error="The authenticated connection is awaiting a response-confirmation update. No file will be sent."
        />
      )}
      <div className="fg-workbench">
        <div className="fg-form-card">
          <form className="upload-document-form" onSubmit={submit}>
            <fieldset disabled={busy}>
              <legend>Document selection</legend>
              <label>
                Workspace type
                <select
                  value={userType}
                  onChange={(event) => {
                    setUserType(event.target.value);
                    if (event.target.value === "personal")
                      setDocumentType("bank_statement");
                  }}
                >
                  <option value="personal">Personal</option>
                  <option value="business">Business</option>
                </select>
              </label>
              <label>
                Document type
                <select
                  value={documentType}
                  onChange={(event) => setDocumentType(event.target.value)}
                >
                  <option value="bank_statement">Bank statement</option>
                  {userType === "business" && (
                    <option value="balance_sheet">Balance sheet</option>
                  )}
                </select>
              </label>
              <div
                className="fg-dropzone"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (event.dataTransfer.files.length !== 1) {
                    setError({ message: "Choose exactly one file." });
                    return;
                  }
                  chooseFile(event.dataTransfer.files[0]);
                }}
              >
                <label>
                  Choose file
                  <input
                    className="fg-hidden-file-input"
                    ref={input}
                    type="file"
                    accept=".csv,.xlsx"
                    onChange={(event) => {
                      chooseFile(event.target.files[0] ?? null);
                      event.target.value = "";
                    }}
                  />
                </label>
                <p>Or drop one file here.</p>
                {file && (
                  <>
                    <p>
                      {privacy ? "File selected" : file.name} ·{" "}
                      {file.size.toLocaleString()} bytes
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        chooseFile(null);
                        if (input.current) input.current.value = "";
                      }}
                    >
                      Remove file
                    </button>
                  </>
                )}
              </div>
              <button
                className="fg-button fg-button--primary upload-submit-button"
                type="submit"
                disabled={
                  busy ||
                  uncertain ||
                  cooldown > now ||
                  !mutationTransportAvailable()
                }
              >
                {busy ? "Processing…" : "Upload document"}
              </button>
            </fieldset>
          </form>
        </div>
        <section
          className="fg-recent-section upload-recent-documents"
          aria-label="Recent documents"
        >
          <div className="upload-section-heading">
            <h2>Recent documents</h2>
            <button
              className="upload-refresh-button"
              type="button"
              disabled={listStatus === "loading"}
              onClick={refreshWorkspaces}
            >
              <span aria-hidden="true">↻</span> Refresh
            </button>
          </div>
          {listStatus === "loading" && (
            <div role="status">
              Loading recent documents…
              <div className="fg-recent-skeleton" aria-hidden="true">
                <div className="fg-skeleton" />
                <div className="fg-skeleton" />
              </div>
            </div>
          )}
          {listError && (
            <Notice
              title="Recent documents unavailable"
              error={listError}
              onRetry={refreshWorkspaces}
            />
          )}
          {listStatus === "ready" && !workspaces.length && (
            <p>No documents on this page.</p>
          )}
          <ul>
            {(workspaces ?? []).map((workspace) => (
              <li key={workspace.id}>
                <Link to={`/documents/${encodeURIComponent(workspace.id)}`}>
                  {privacy ? "Document hidden" : workspace.name}
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/documents">View document library</Link>
        </section>
      </div>
      {busy && (
        <p role="status">
          Uploading and processing. Please wait; completion time is unknown.
        </p>
      )}
      {error && (
        <Notice title="Upload not confirmed" error={error.message}>
          {error.attemptId && <p>Attempt ID: {error.attemptId}</p>}
          {error.status === 401 && (
            <p>
              <Link to="/login?reauth=1" state={{ returnTo: "/upload" }}>
                Sign in again
              </Link>{" "}
              with the same account before reviewing the attempt.
            </p>
          )}
          {["data_deletion_in_progress", "data_deletion_pending"].includes(
            error.code,
          ) && <Link to="/settings">Resume deletion in Settings</Link>}
          {cooldown > now && (
            <p>
              Wait {Math.ceil((cooldown - now) / 1000)} seconds before another
              deliberate submission.
            </p>
          )}
        </Notice>
      )}
      {uncertain && (
        <Notice title="The upload may have completed">
          <p>
            Do not resubmit this file. Review recent upload attempts, including
            when the response and attempt ID were lost.
          </p>
        </Notice>
      )}
      <RecoveryPanel
        key={`${user?.id}:${financialEpoch}`}
        knownAttemptId={error?.attemptId}
      />
    </section>
  );
}
