import { useContext } from "react";
import { Link } from "react-router-dom";
import { WorkspaceContext } from "../../state/contexts.js";
/** @param {{sourceRefs?:Array,calculationIds?:Array,workspaceId?:string}} props Metadata only; no raw file or row fetch. */
export function SourceReferences({
  sourceRefs = [],
  calculationIds = [],
  workspaceId,
}) {
  const context = useContext(WorkspaceContext);
  const refs = Array.isArray(sourceRefs) ? sourceRefs : [];
  return (
    <section aria-label="Source references">
      <h3>Source references</h3>
      <p className="muted">
        References identify evidence; source contents have not been fetched.
      </p>
      <ul>
        {refs
          .filter((ref) => ref && typeof ref === "object")
          .map((ref, index) => {
            const rawRows =
              ref.source_rows ??
              (ref.source_row != null
                ? [ref.source_row]
                : (ref.row_numbers ?? []));
            const rows = Array.isArray(rawRows) ? rawRows : [];
            const fields = Array.isArray(ref.field_paths)
              ? ref.field_paths
              : ref.field_path != null
                ? [ref.field_path]
                : [];
            const label = [
              ref.document_name ??
                ref.original_filename ??
                ref.document_id ??
                "Document",
              ref.sheet_name ?? ref.sheet,
              rows.length ? `Rows: ${rows.join(", ")}` : null,
              fields.length ? `Fields: ${fields.join(", ")}` : null,
              ref.calculation_id,
            ]
              .filter((value) => value != null)
              .map(String)
              .join(" · ");
            const documentType =
              ref.document_type ?? context?.workspace?.document_type;
            const bank =
              documentType === "bank_statement" ||
              (documentType == null && fields.length === 0);
            const query = new URLSearchParams({
              documentId: String(ref.document_id ?? ""),
              sourceRow: String(rows[0] ?? ""),
            });
            return (
              <li key={index}>
                {bank && workspaceId && ref.document_id && rows.length ? (
                  <Link
                    to={`/workspaces/${encodeURIComponent(workspaceId)}/dashboard?${query}`}
                  >
                    {label}
                  </Link>
                ) : (
                  label
                )}
              </li>
            );
          })}
      </ul>
      {Array.isArray(calculationIds) && calculationIds.length > 0 && (
        <p>Calculations: {calculationIds.map(String).join(", ")}</p>
      )}
    </section>
  );
}
