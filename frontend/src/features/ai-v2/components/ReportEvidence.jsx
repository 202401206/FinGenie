import { useState } from "react";
import { Link } from "react-router-dom";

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
            const localRow =
              demo && bank && onInspectSource
                ? ref.source_rows.find((row) => canInspectSource?.(row))
                : null;
            const query = new URLSearchParams({
              documentId,
              sourceRow: String(ref.source_rows[0]),
            });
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
                {localRow && (
                  <button
                    type="button"
                    className="fg-v2-text-button"
                    onClick={() => onInspectSource(localRow)}
                  >
                    Inspect source row {localRow}
                  </button>
                )}
                {bank && !demo && ref.source_rows.length > 0 && (
                  <Link
                    to={`/workspaces/${encodeURIComponent(workspaceId)}/dashboard?${query}`}
                  >
                    Inspect source row {ref.source_rows[0]}
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}
    </details>
  );
}
