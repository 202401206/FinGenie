import { useState } from "react";
import { validateUpload } from "./uploadService.js";
import "./UploadPage.css";

export function UploadDocumentScreen({
  demo = false,
  busy = false,
  disabled = false,
  privacy,
  onSubmit,
  onSelectionChange,
  warning,
  recent,
  children,
}) {
  const [userType, setUserType] = useState("personal");
  const [documentType, setDocumentType] = useState("bank_statement");
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState("");

  function choose(candidate) {
    if (busy) return;
    onSelectionChange?.();
    setFile(candidate);
    setFileError("");
    try {
      if (candidate)
        validateUpload({ userType, documentType, file: candidate });
    } catch (error) {
      setFileError(error.message);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (busy || disabled) return;
    const values = { userType, documentType, file };
    try {
      if (!demo || file) validateUpload(values);
    } catch (error) {
      setFileError(error.message);
      return;
    }
    onSubmit(values);
  }

  return (
    <section className="fg-page fg-upload-page">
      <header className="fg-upload-heading">
        <h1>Upload document</h1>
        <p>
          Choose a workspace and add a bank statement or business balance sheet.
        </p>
      </header>
      {demo && (
        <aside
          className="fg-upload-simulation"
          aria-label="Synthetic upload simulation"
        >
          <strong>Synthetic upload simulation</strong>
          <p>
            Try the upload controls with a built-in sample or a file you select.
            The demo checks file type and size locally, then opens the built-in
            sample. It does not read, save, or send your file.
          </p>
        </aside>
      )}
      {warning}
      <form className="panel upload-document-form" onSubmit={submit}>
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
            className="drop-zone"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (busy) return;
              if (event.dataTransfer.files.length !== 1) {
                onSelectionChange?.();
                setFile(null);
                setFileError("Choose exactly one file.");
                return;
              }
              choose(event.dataTransfer.files[0]);
            }}
          >
            <label className="fg-upload-file-picker">
              <span>Choose file</span>
              <input
                type="file"
                accept=".csv,.xlsx"
                className="fg-hidden-file-input"
                aria-describedby="fg-upload-file-rules"
                onChange={(event) => {
                  choose(event.target.files[0] ?? null);
                  event.target.value = "";
                }}
              />
            </label>
            <p id="fg-upload-file-rules">Or drop one file here.</p>
            <p>UTF-8 CSV or unencrypted XLSX, up to 5 MiB.</p>
            {file && (
              <div className="fg-upload-selected-file">
                <p>
                  {privacy ? "File selected" : file.name} ·{" "}
                  {file.size.toLocaleString()} bytes
                </p>
                <button
                  type="button"
                  className="fg-button"
                  onClick={() => choose(null)}
                >
                  Remove file
                </button>
              </div>
            )}
          </div>
          {fileError && (
            <p className="fg-upload-file-error" role="alert">
              {fileError}
            </p>
          )}
          <button
            type="submit"
            className="fg-button fg-button--primary upload-submit-button"
            disabled={busy || disabled}
          >
            {busy
              ? "Processing…"
              : demo
                ? "Simulate upload"
                : "Upload document"}
          </button>
        </fieldset>
      </form>
      {recent}
      {children}
    </section>
  );
}
