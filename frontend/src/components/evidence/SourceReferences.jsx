import { Link } from "react-router-dom";

/** @param {{sourceRefs?:Array,calculationIds?:Array,workspaceId?:string}} props Metadata only; no raw file or row fetch. */
export function SourceReferences({
  sourceRefs = [],
  calculationIds = [],
  workspaceId,
}) {
  return (
    <section aria-label="Source references">
      <h3>Source references</h3>
      <p className="muted">
        References identify evidence; source contents have not been fetched.
      </p>
      <ul>
        {sourceRefs.map((ref, index) => {
          const rows =
            ref.source_rows ??
            (ref.source_row != null
              ? [ref.source_row]
              : (ref.row_numbers ?? []));
          const label = [
            ref.document_name ??
              ref.original_filename ??
              ref.document_id ??
              "Document",
            ref.sheet_name ?? ref.sheet,
            Array.isArray(rows) && rows.length
              ? `Rows: ${rows.join(", ")}`
              : null,
            ref.field_path,
            ref.calculation_id,
          ]
            .filter((value) => value != null)
            .map(String)
            .join(" · ");
          const bank =
            ref.document_type === "bank_statement" ||
            (ref.document_type == null &&
              Array.isArray(rows) &&
              rows.length > 0);
          const query = new URLSearchParams({
            documentId: String(ref.document_id ?? ""),
            sourceRow: String(Array.isArray(rows) ? rows[0] : ""),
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
      {calculationIds.length > 0 && (
        <p>Calculations: {calculationIds.map(String).join(", ")}</p>
      )}
    </section>
  );
}
