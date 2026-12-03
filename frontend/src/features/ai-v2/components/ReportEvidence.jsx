import { useState } from "react";
import { Link } from "react-router-dom";

function MoreSourceRows({ rows, renderAction }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="fg-v2-source-rows"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>More source rows ({rows.length})</summary>
      {open && (
        <ul>
          {rows.map((row) => (
            <li key={row}>{renderAction(row)}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

export function ReportEvidence({
  sourceRefs = [],
  calculationIds = [],
  context,
  label = "Sources and calculation",
}) {
  const [open, setOpen] = useState(false);
  if (!sourceRefs.length && !calculationIds.length) return null;
  const {
    workspaceId,
    documentId,
    bank,
    demo,
    canInspectSource,
    onInspectSource,
  } = context;
  return (
    <details
      className="fg-v2-evidence"
      onToggle={(event) => {
        if (event.target === event.currentTarget)
          setOpen(event.currentTarget.open);
      }}
    >
      <summary>{label}</summary>
      {open && (
        <div>
          {calculationIds.length > 0 && (
            <ul className="fg-v2-citations">
              {[...new Set(calculationIds)].map((id) => (
                <li key={id}>
                  <code>{id}</code>
                </li>
              ))}
            </ul>
          )}
          {sourceRefs.map((ref, index) => {
            if (ref.document_id !== documentId) return null;
            const rows = [...new Set(ref.source_rows)];
            const inspectable = bank
              ? demo
                ? rows.filter(
                    (row) => onInspectSource && canInspectSource?.(row),
                  )
                : workspaceId
                  ? rows
                  : []
              : [];
            function inspect(row) {
              if (demo)
                return (
                  <button
                    type="button"
                    className="fg-v2-text-button"
                    onClick={() => onInspectSource(row)}
                  >
                    Inspect source row {row}
                  </button>
                );
              const query = new URLSearchParams({
                documentId,
                sourceRow: String(row),
              });
              return (
                <Link
                  to={`/workspaces/${encodeURIComponent(workspaceId)}/dashboard?${query}`}
                >
                  Inspect source row {row}
                </Link>
              );
            }
            return (
              <div key={index} className="fg-v2-citation">
                <strong>
                  {ref.sheet_name
                    ? `Sheet ${ref.sheet_name}`
                    : "Source document"}
                </strong>
                {ref.source_rows.length > 0 && (
                  <p>
                    Rows {ref.source_rows.slice(0, 16).join(", ")}
                    {ref.source_rows.length > 16 &&
                      ` · ${ref.source_rows.length - 16} more`}
                  </p>
                )}
                {ref.field_paths.length > 0 && (
                  <details>
                    <summary>Parsed fields ({ref.field_paths.length})</summary>
                    <code>{ref.field_paths.join(", ")}</code>
                  </details>
                )}
                {inspectable.length > 0 && inspect(inspectable[0])}
                {inspectable.length > 1 && (
                  <MoreSourceRows
                    rows={inspectable.slice(1)}
                    renderAction={inspect}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </details>
  );
}
