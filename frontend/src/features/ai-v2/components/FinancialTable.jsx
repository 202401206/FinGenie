import { useState } from "react";
import { formatDate } from "../../../utils/formatters.js";
import { compareExact, formatExact } from "../decimal.js";
import { ReportEvidence } from "./ReportEvidence.jsx";

const numeric = ["number", "currency", "percent"];
const INITIAL_ROWS = 6;

function cellText(value, column) {
  if (value === null) return "—";
  if (numeric.includes(column.type))
    return formatExact(value, column.unit ?? column.type);
  if (column.type === "date") return formatDate(value);
  if (column.type === "boolean") return value ? "Yes" : "No";
  return value;
}

export function FinancialTable({ table, context, showTitle = true }) {
  const [sort, setSort] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const rows = table.rows.map((row, index) => ({ row, index }));
  if (sort) {
    const { key, type, reverse } = sort;
    rows.sort((a, b) => {
      const left = a.row[key];
      const right = b.row[key];
      if (left === null) return right === null ? 0 : 1;
      if (right === null) return -1;
      const order = numeric.includes(type)
        ? compareExact(left, right)
        : String(left).localeCompare(String(right));
      return reverse ? -order : order;
    });
  }
  const hasRows = rows.length > 0;
  const hasEvidence =
    context && rows.some(({ row }) => row.source_refs?.length);
  return (
    <div className="fg-v2-table-block">
      {showTitle && <h3>{table.title}</h3>}
      {!hasRows ? (
        <p className="fg-v2-muted">
          {table.reason ?? "No matching entries in this report."}
        </p>
      ) : (
        <div
          className="fg-v2-table-scroll"
          role="region"
          aria-label={table.title}
          tabIndex={0}
        >
          <table className="fg-v2-table">
            <caption className="fg-sr-only">{table.title}</caption>
            <thead>
              <tr>
                {table.columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={
                      numeric.includes(column.type)
                        ? "fg-v2-numeric"
                        : undefined
                    }
                    aria-sort={
                      sort?.key === column.key
                        ? sort.reverse
                          ? "descending"
                          : "ascending"
                        : undefined
                    }
                  >
                    {rows.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setSort({
                            ...column,
                            reverse: sort?.key === column.key && !sort.reverse,
                          })
                        }
                      >
                        {column.label}{" "}
                        <span aria-hidden="true">
                          {sort?.key === column.key
                            ? sort.reverse
                              ? "↓"
                              : "↑"
                            : "↕"}
                        </span>
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                ))}
                {hasEvidence && <th scope="col">Evidence</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ row, index }, position) => (
                <tr
                  key={index}
                  hidden={!expanded && position >= INITIAL_ROWS}
                  className={
                    !expanded && position >= INITIAL_ROWS
                      ? "fg-v2-collapsed-row"
                      : undefined
                  }
                >
                  {table.columns.map((column) => (
                    <td
                      key={column.key}
                      className={
                        numeric.includes(column.type)
                          ? "fg-v2-numeric"
                          : undefined
                      }
                    >
                      {cellText(row[column.key], column)}
                    </td>
                  ))}
                  {hasEvidence && (
                    <td>
                      {row.source_refs?.length > 0 && (
                        <ReportEvidence
                          sourceRefs={row.source_refs}
                          context={context}
                        />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > INITIAL_ROWS && (
        <button
          type="button"
          className="fg-v2-text-button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show fewer rows" : `Show all ${rows.length} rows`}
        </button>
      )}
      {context && (
        <ReportEvidence
          context={context}
          sourceRefs={table.source_refs}
          calculationIds={[table.calculation_id]}
        />
      )}
    </div>
  );
}
