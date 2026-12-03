import { usePreferences } from "../../hooks/usePreferences.js";
import { Link } from "react-router-dom";
import { useWorkspace, useFinancialData } from "../../state/index.js";
import { Notice } from "../../components/ui/Notice.jsx";
import { formatDate } from "../../utils/formatters.js";

export default function DocumentDetail() {
  const privacy = usePreferences()?.interface?.privacy;
  const { workspaceId, workspace, documents, status, error, refreshWorkspace } =
    useWorkspace();
  const { deletionPending } = useFinancialData();

  if (deletionPending)
    return (
      <Notice title="Financial data hidden during deletion">
        <Link to="/settings">Resume in Settings</Link>
      </Notice>
    );
  if (error)
    return (
      <Notice
        title={
          error.status === 404 ? "Workspace unavailable" : "Details unavailable"
        }
        error={error.status === 404 ? "This workspace is unavailable." : error}
        onRetry={refreshWorkspace}
      />
    );
  if (status !== "ready") return <Notice title="Loading workspace…" />;

  return (
    <section className="fg-page">
      <header className="fg-upload-heading">
        <h1>{privacy ? "Workspace hidden" : workspace.name}</h1>
        <Link to="/documents">Back to documents</Link>
        <p>
          {workspace.user_type} · {workspace.document_type}
        </p>
      </header>
      {!documents.length && (
        <Notice title="No document available">
          <p>The original upload may need recovery.</p>
          <Link to="/upload">Review upload attempts</Link>
        </Notice>
      )}
      {documents.map((document) => (
        <section key={document.id} className="panel">
          <h2>{privacy ? "Document hidden" : document.original_filename}</h2>
          <dl>
            <dt>Status</dt>
            <dd>{document.status}</dd>
            <dt>Source currency</dt>
            <dd>{document.currency ?? "Unknown"}</dd>
            <dt>Period</dt>
            <dd>
              {workspace.document_type === "balance_sheet" &&
              document.reporting_date
                ? formatDate(document.reporting_date)
                : `${document.period_start ?? "Unknown"} to ${document.period_end ?? "Unknown"}`}
            </dd>
            <dt>Document ID</dt>
            <dd>{document.id}</dd>
          </dl>
          {document.status === "failed" && (
            <p role="alert">
              Document processing failed.{" "}
              <Link to="/upload">Review recent upload attempts</Link>.
            </p>
          )}
        </section>
      ))}
      <div className="actions">
        <Link to={`/workspaces/${encodeURIComponent(workspaceId)}/dashboard`}>
          Dashboard
        </Link>
        <Link to={`/workspaces/${encodeURIComponent(workspaceId)}/chat`}>
          Assistant
        </Link>
        <Link to={`/workspaces/${encodeURIComponent(workspaceId)}/summary`}>
          Summary
        </Link>
        {workspace.document_type === "bank_statement" &&
          documents.some(({ status }) => status === "parsed") && (
            <Link
              to={`/workspaces/${encodeURIComponent(workspaceId)}/transactions`}
            >
              Transactions
            </Link>
          )}
        <button type="button" onClick={refreshWorkspace}>
          Refresh details
        </button>
      </div>
    </section>
  );
}
