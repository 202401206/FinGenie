import { useToast } from "../../hooks/useToast.js";
import { HIDDEN_AMOUNT } from "../../hooks/useAmountDisplay.js";
import { usePreferences } from "../../hooks/usePreferences.js";
import React, { useState } from "react";
import { formatDate } from "../../utils/formatters.js";
import {
  buildReportInsights,
  formatReportMoney,
  formatReportRatio,
  formatShare,
  isAvailable,
} from "./reportInsights.js";
import "./AISummaryPage.css";

const BANK_METRICS = {
  net_cash_flow: ["Net cash flow", "Deposits minus withdrawals"],
  total_credit: ["Total deposits", "Credits recorded in the statement"],
  total_debit: ["Total withdrawals", "Debits recorded in the statement"],
  closing_balance: ["Closing balance", "Balance at the end of the statement"],
};
const BALANCE_METRICS = {
  working_capital: [
    "Working capital",
    "Current assets minus current liabilities",
  ],
  current_ratio: [
    "Current ratio",
    "Current assets divided by current liabilities",
  ],
  balance_difference: [
    "Balance difference",
    "Assets minus liabilities and equity",
  ],
};

const CALCULATION_LABELS = {
  "bank.net_cash_flow.v1": BANK_METRICS.net_cash_flow[0],
  "bank.total_credit.v1": BANK_METRICS.total_credit[0],
  "bank.total_debit.v1": BANK_METRICS.total_debit[0],
  "bank.closing_balance.v1": BANK_METRICS.closing_balance[0],
  "balance_sheet.working_capital.v1": BALANCE_METRICS.working_capital[0],
  "balance_sheet.current_ratio.v1": BALANCE_METRICS.current_ratio[0],
  "balance_sheet.balance_difference.v1": BALANCE_METRICS.balance_difference[0],
};

function timestamp(time) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(time);
}

function MetricAmount({ metric, currency }) {
  const privacy = usePreferences()?.interface?.privacy;
  if (!isAvailable(metric)) return "—";
  if (privacy) return HIDDEN_AMOUNT;
  const unit = metric.unit === "unknown" ? currency : metric.unit || currency;
  const full =
    unit === "ratio"
      ? formatReportRatio(metric.value)
      : formatReportMoney(metric.value, unit);
  const display =
    unit !== "ratio" && full.length > 12
      ? formatReportMoney(metric.value, unit, true)
      : full;
  return (
    <span className="fg-report-number" title={full}>
      <span aria-hidden="true">{display}</span>
      <span className="fg-report-sr-only">{full}</span>
    </span>
  );
}

function describeLead(metric, isBalanceSheet) {
  if (!isAvailable(metric)) return null;
  if (isBalanceSheet) {
    if (metric.value > 0) return "Current assets exceed current liabilities.";
    if (metric.value < 0) return "Current liabilities exceed current assets.";
    return "Current assets equal current liabilities.";
  }
  if (metric.value > 0)
    return "Deposits exceeded withdrawals over the statement period.";
  if (metric.value < 0)
    return "Withdrawals exceeded deposits over the statement period.";
  return "Deposits and withdrawals were equal over the statement period.";
}

function MetricStrip({ analysis, isBalanceSheet, demo }) {
  const definitions = isBalanceSheet ? BALANCE_METRICS : BANK_METRICS;
  const metrics = new Map(
    analysis.metrics.map((metric) => [metric.key, metric]),
  );
  const entries = Object.entries(definitions);
  const [[leadKey, [leadLabel, leadMethod]], ...remaining] = entries;
  const privacy = usePreferences()?.interface?.privacy;
  const lead = metrics.get(leadKey);
  const reliable = analysis.reliability === "valid";
  const observation = reliable ? describeLead(lead, isBalanceSheet) : null;

  return (
    <section className="fg-report-metrics" aria-label="Statement analysis">
      <div className="fg-report-section-line">
        <h3>
          {isBalanceSheet
            ? "Balance sheet at a glance"
            : "Cash flow at a glance"}
        </h3>
        <span>
          {demo
            ? "Sample figures"
            : reliable
              ? "Verified calculations"
              : "Analysis needs review"}
        </span>
      </div>
      <dl
        className={
          isBalanceSheet
            ? "fg-report-metric-grid fg-report-balance-grid"
            : "fg-report-metric-grid"
        }
      >
        <div className="fg-report-lead-metric">
          <dt>{leadLabel}</dt>
          <dd
            className={
              isAvailable(lead) && lead.value < 0
                ? "fg-report-negative"
                : undefined
            }
          >
            <MetricAmount metric={lead} currency={analysis.currency} />
          </dd>
          <dd className="fg-report-observation">
            {observation ||
              (!privacy && !isAvailable(lead) && lead?.reason) ||
              leadMethod}
          </dd>
        </div>
        {remaining.map(([key, [label, method]]) => {
          const metric = metrics.get(key);
          return (
            <div className="fg-report-supporting-metric" key={key}>
              <dt>{label}</dt>
              <dd>
                <MetricAmount metric={metric} currency={analysis.currency} />
              </dd>
              <dd className="fg-report-observation">
                {(!privacy && !isAvailable(metric) && metric?.reason) || method}
              </dd>
            </div>
          );
        })}
      </dl>
      {!privacy && analysis.warnings?.length > 0 && (
        <details className="fg-report-analysis-notes" open={!reliable}>
          <summary>Analysis notes ({analysis.warnings.length})</summary>
          <ul>
            {analysis.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function mergeEvidence(sources) {
  const groups = new Map();
  for (const source of sources) {
    for (const ref of source.source_refs ?? []) {
      const key = JSON.stringify([ref.document_id, ref.sheet_name]);
      if (!groups.has(key))
        groups.set(key, {
          ...ref,
          source_rows: new Set(),
          field_paths: new Set(),
        });
      const group = groups.get(key);
      ref.source_rows.forEach((row) => group.source_rows.add(row));
      ref.field_paths.forEach((path) => group.field_paths.add(path));
    }
  }
  return [...groups.values()].map((ref) => ({
    ...ref,
    source_rows: [...ref.source_rows].sort((a, b) => a - b),
    field_paths: [...ref.field_paths],
  }));
}

function SourceRecords({ refs }) {
  return refs.length ? (
    refs.map((ref, index) => (
      <div
        className="fg-report-reference"
        key={`${ref.document_id}-${ref.sheet_name}-${index}`}
      >
        {ref.sheet_name && <strong>{ref.sheet_name}</strong>}
        <code>{ref.document_id}</code>
        {ref.source_rows.length > 0 && <p>Rows {ref.source_rows.join(", ")}</p>}
        {ref.field_paths.length > 0 && (
          <ul aria-label="Source fields">
            {ref.field_paths.map((field, i) => (
              <li key={i}>
                <code>{field}</code>
              </li>
            ))}
          </ul>
        )}
      </div>
    ))
  ) : (
    <p>No source references are available.</p>
  );
}

function InsightEvidence({ insight }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="fg-report-insight-evidence"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Sources and methodology</summary>
      {open && (
        <>
          <p>{insight.method}</p>
          <SourceRecords refs={mergeEvidence(insight.sources)} />
        </>
      )}
    </details>
  );
}

function ReportInsights({ data }) {
  const { items, note } = buildReportInsights(data);
  return (
    <section className="fg-report-insights" aria-label="Financial insights">
      <div className="fg-report-section-line">
        <h3>Financial insights</h3>
      </div>
      {items.length > 0 && (
        <div className="fg-report-insight-list">
          {items.map((item) => (
            <article className="fg-report-insight" key={item.key}>
              <h4>{item.title}</h4>
              <p>{item.text}</p>
              {item.note && (
                <p className="fg-report-insight-note">{item.note}</p>
              )}
              {item.groups && (
                <div className="fg-report-insight-groups">
                  {item.groups.map(({ label, rows }, groupIndex) => (
                    <div key={groupIndex}>
                      {label && <h5>{label}</h5>}
                      <dl>
                        {rows.map((row, index) => (
                          <div className="fg-report-insight-row" key={index}>
                            <dt>
                              {row.label}
                              {row.detail && <small>{row.detail}</small>}
                            </dt>
                            <dd>
                              <span className="fg-report-number">
                                {row.value}
                              </span>
                              {row.share !== undefined && (
                                <small>{formatShare(row.share)}</small>
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              )}
              <InsightEvidence insight={item} />
            </article>
          ))}
        </div>
      )}
      {(note || !items.length) && (
        <p className="fg-report-insight-note">
          {note ||
            "The available figures do not support a financial interpretation for this document."}
        </p>
      )}
    </section>
  );
}

function Evidence({ result, analysis, isBalanceSheet, onNavigate }) {
  const selectedMetrics =
    analysis?.metrics.filter(
      (metric) =>
        isAvailable(metric) &&
        Object.hasOwn(
          isBalanceSheet ? BALANCE_METRICS : BANK_METRICS,
          metric.key,
        ),
    ) ?? [];
  const refs = result?.source_refs ?? mergeEvidence(selectedMetrics);
  const ids = [
    ...new Set(
      result?.calculation_ids ??
        selectedMetrics.map((metric) => metric.calculation_id).filter(Boolean),
    ),
  ];
  const rows = new Set(
    refs.flatMap((ref) =>
      ref.source_rows.map((row) =>
        JSON.stringify([ref.document_id, ref.sheet_name, row]),
      ),
    ),
  ).size;

  return (
    <details className="fg-report-disclosure fg-report-evidence">
      <summary>
        <span>Supporting evidence</span>
        <small>
          {rows} {rows === 1 ? "row" : "rows"}
        </small>
      </summary>
      <div className="fg-report-disclosure-body">
        <p>
          {result
            ? "Source records and formulas for the narrative as a whole."
            : "Source records and formulas for the figures shown above."}
        </p>
        <details className="fg-report-disclosure">
          <summary>
            <span>Source records</span>
            <small>
              {rows} {rows === 1 ? "row" : "rows"}
            </small>
          </summary>
          <div className="fg-report-disclosure-body">
            <SourceRecords refs={refs} />
            {!isBalanceSheet && rows > 0 && onNavigate && (
              <button
                className="fg-report-link"
                type="button"
                onClick={() => onNavigate("transactions")}
              >
                Open transaction ledger <span aria-hidden="true">↗</span>
              </button>
            )}
          </div>
        </details>
        <details className="fg-report-disclosure">
          <summary>
            <span>Calculation methods</span>
            <small>
              {ids.length} {ids.length === 1 ? "formula" : "formulas"}
            </small>
          </summary>
          <div className="fg-report-disclosure-body">
            {ids.length === 0 && <p>No calculation IDs are available.</p>}
            {ids.map((id) => (
              <div key={id} className="fg-report-reference">
                {Object.hasOwn(CALCULATION_LABELS, id) && (
                  <strong>{CALCULATION_LABELS[id]}</strong>
                )}
                <code>{id}</code>
              </div>
            ))}
          </div>
        </details>
      </div>
    </details>
  );
}

function CopyReport({ result }) {
  const notify = useToast();
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        `${result.text}\n\n${result.disclaimer}`,
      );
      setFeedback("");
      notify("Summary copied.");
    } catch {
      setFeedback(
        "Copy unavailable. Select the narrative to copy it manually.",
      );
      notify("Could not copy the summary.", "error");
    }
  }
  return (
    <div className="fg-report-copy">
      <button className="fg-report-link" type="button" onClick={copy}>
        Copy summary
      </button>
      <span className="fg-report-copy-feedback" role="status">
        {feedback}
      </span>
    </div>
  );
}

function documentPeriod(doc, metadata) {
  if (metadata?.reporting_date)
    return `As of ${formatDate(metadata.reporting_date)}`;
  if (doc.period_start && doc.period_end)
    return `${formatDate(doc.period_start)} – ${formatDate(doc.period_end)}`;
  return doc.period_end ? `Through ${formatDate(doc.period_end)}` : null;
}

function ReportNotice({ title, children, action, onClick, busy = false }) {
  return (
    <div className="fg-report-notice" role="status" aria-busy={busy}>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {busy && (
        <div className="fg-report-skeleton" aria-hidden="true">
          <span className="fg-skeleton" />
          <span className="fg-skeleton" />
        </div>
      )}
      {action && (
        <button className="fg-report-button" type="button" onClick={onClick}>
          {action}
        </button>
      )}
    </div>
  );
}

function ExecutiveReport({ summary, isDemoMode, isBalanceSheet, onNavigate }) {
  const privacy = usePreferences()?.interface?.privacy;
  const result = summary.report;
  const loading = summary.status === "loading";
  const analysis = summary.analysis.data?.analysis;
  const disabled =
    loading ||
    !analysis ||
    Boolean(summary.retryAt) ||
    Boolean(summary.blockedReason) ||
    summary.error?.retryable === false;
  const action = loading
    ? "Generating…"
    : result
      ? "Regenerate"
      : summary.error?.retryable
        ? "Try again"
        : "Generate summary";
  return (
    <div className="fg-report-body">
      <article className="fg-report-narrative" aria-label="Executive summary">
        <div className="fg-report-section-line fg-report-narrative-header">
          <div>
            <h3>Executive summary</h3>
            <p role="status">
              {result
                ? isDemoMode
                  ? "Demo report"
                  : `Generated at ${timestamp(summary.generatedAt)}`
                : null}
            </p>
          </div>
          {(!summary.error || summary.error.retryable) &&
            !summary.blockedReason && (
              <button
                type="button"
                className={result ? "fg-report-link" : "fg-report-button"}
                disabled={disabled}
                onClick={summary.generate}
              >
                {action}
              </button>
            )}
        </div>
        <div className="fg-report-narrative-copy">
          {result && privacy ? (
            <p className="fg-private-note">
              The narrative is hidden in Privacy mode.
            </p>
          ) : result ? (
            <>
              <p className="fg-report-prose">{result.text}</p>
              <CopyReport key={summary.generatedAt} result={result} />
            </>
          ) : (
            <div role="status">
              {loading ? (
                <p>Preparing a narrative from the verified calculations.</p>
              ) : summary.error ? (
                <p>{summary.error.message}</p>
              ) : summary.blockedReason ? (
                <p>{summary.blockedReason}</p>
              ) : (
                <p>
                  Generate a short narrative covering{" "}
                  {isBalanceSheet
                    ? "liquidity, working capital, and reconciliation"
                    : "cash inflows, outflows, and closing balance"}
                  .
                </p>
              )}
            </div>
          )}
          {summary.retryAt > 0 && (
            <p role="status">
              Retry available after{" "}
              {new Date(summary.retryAt).toLocaleTimeString()}.
            </p>
          )}
        </div>
      </article>
      {!privacy && (
        <Evidence
          result={result}
          analysis={analysis}
          isBalanceSheet={isBalanceSheet}
          onNavigate={onNavigate}
        />
      )}
      {result && !privacy && (
        <footer className="fg-report-disclaimer">{result.disclaimer}</footer>
      )}
    </div>
  );
}

export function FinancialSummary({
  workspaceId,
  documentMetadata,
  workspaceLoading,
  workspaceError,
  deletionPending,
  onNavigate,
  onRetryWorkspace,
  summary,
  isDemoMode = false,
  embedded = false,
}) {
  const privacy = usePreferences()?.interface?.privacy;
  const selected = isDemoMode || Boolean(workspaceId);
  const data = summary?.analysis.data;
  const isBalanceSheet =
    (data?.document_type || documentMetadata?.document_type) ===
    "balance_sheet";
  const title = isBalanceSheet
    ? "Balance sheet review"
    : "Financial statement review";
  const period = documentMetadata
    ? documentPeriod(documentMetadata, data?.metadata)
    : null;

  return (
    <section
      className={`fg-report${embedded ? " fg-report-embedded" : ""}`}
      aria-label="AI financial summary"
    >
      <header className="fg-report-header">
        <div>
          {isDemoMode && <p className="fg-report-demo">Demo · Sample data</p>}
          {embedded ? <h2>{title}</h2> : <h1>{title}</h1>}
        </div>
        {!isDemoMode && !deletionPending && (
          <button
            type="button"
            className="fg-report-link"
            onClick={() => onNavigate("home")}
          >
            {selected ? "Change document" : "Choose a document"}{" "}
            <span aria-hidden="true">↗</span>
          </button>
        )}
      </header>
      {selected && documentMetadata && !deletionPending && (
        <dl className="fg-report-context" aria-label="Statement details">
          <div>
            <dt>Source document</dt>
            <dd>
              {privacy
                ? "Hidden"
                : documentMetadata.original_filename || "Filename unavailable"}
            </dd>
          </div>
          {period && (
            <div>
              <dt>{isBalanceSheet ? "Reporting date" : "Statement period"}</dt>
              <dd>{period}</dd>
            </div>
          )}
          <div>
            <dt>Currency</dt>
            <dd>
              {data?.analysis.currency ||
                documentMetadata.currency ||
                "Unconfirmed"}
            </dd>
          </div>
        </dl>
      )}
      {deletionPending ? (
        <ReportNotice
          title="Deletion in progress"
          action="Open Settings"
          onClick={() => onNavigate("settings")}
        >
          Financial reports are hidden while your deletion request is pending.
        </ReportNotice>
      ) : !selected ? (
        <ReportNotice title="Start with a financial document">
          Choose a saved bank statement or balance sheet from Recent Documents.
        </ReportNotice>
      ) : workspaceLoading ? (
        <ReportNotice title="Loading statement details" busy />
      ) : workspaceError ||
        (!isDemoMode && documentMetadata?.status !== "parsed") ? (
        <ReportNotice
          title="Document unavailable"
          action="Reload document"
          onClick={onRetryWorkspace}
        >
          {privacy
            ? "The selected document could not be opened."
            : workspaceError ||
              "The selected document is still being processed."}
        </ReportNotice>
      ) : summary.analysis.error ? (
        <ReportNotice
          title="Analysis unavailable"
          action={summary.analysis.error.retryable ? "Retry analysis" : null}
          onClick={summary.retryAnalysis}
        >
          {privacy
            ? "The financial analysis could not be loaded."
            : summary.analysis.error.message}
        </ReportNotice>
      ) : !data ? (
        <ReportNotice title="Loading verified calculations" busy />
      ) : (
        <>
          <MetricStrip
            analysis={data.analysis}
            isBalanceSheet={isBalanceSheet}
            demo={isDemoMode}
          />
          {!embedded && !privacy && <ReportInsights data={data} />}
          <ExecutiveReport
            summary={summary}
            isBalanceSheet={isBalanceSheet}
            isDemoMode={isDemoMode}
            onNavigate={onNavigate}
          />
        </>
      )}
    </section>
  );
}

export default function AISummaryPage(props) {
  const { isDemoMode, summary } = props;
  return (
    <>
      <FinancialSummary {...props} />
      {isDemoMode && (
        <details className="fg-report-demo-controls">
          <summary>Demo controls</summary>
          <label>
            Next generation
            <select
              value={summary.scenario}
              disabled={summary.status === "loading"}
              onChange={(event) => summary.setScenario(event.target.value)}
            >
              <option value="success">Success</option>
              <option value="error">Simulated error</option>
            </select>
          </label>
        </details>
      )}
    </>
  );
}
