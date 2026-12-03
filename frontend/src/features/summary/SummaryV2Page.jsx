import { useEffect, useId, useRef, useState } from "react";
import { usePreferences } from "../../hooks/usePreferences.js";
import { formatDate } from "../../utils/formatters.js";
import { formatExact } from "../ai-v2/decimal.js";
import { FinancialChart } from "../ai-v2/components/FinancialChart.jsx";
import { FinancialTable } from "../ai-v2/components/FinancialTable.jsx";
import { ReportEvidence } from "../ai-v2/components/ReportEvidence.jsx";
import {
  MetricLine,
  Findings,
  Recommendations,
} from "../ai-v2/components/FinancialInsights.jsx";
import "../ai-v2/financial.css";
import "./SummaryV2Page.css";

const bankSections = [
  [
    "cash_flow_trends",
    "Cash flow",
    "Compare the recorded credits, debits, and net flow by month.",
  ],
  [
    "spending_analysis",
    "Spending and merchants",
    "Which categories account for the most recorded debits?",
  ],
  [
    "recurring_payments",
    "Recurring payments",
    "Which debit streams recur in my statement?",
  ],
  [
    "anomalies_and_duplicates",
    "Entries to review",
    "Which entries were flagged as unusual or potentially duplicate?",
  ],
  [
    "projections_and_runway",
    "Balance outlook",
    "Show the balance projection and cash runway for this statement.",
  ],
];
const balanceSections = [
  [
    "position_and_reconciliation",
    "Position and reconciliation",
    "Does this balance sheet reconcile?",
  ],
  [
    "asset_liability_composition",
    "Financial structure",
    "How are assets, liabilities, and equity composed?",
  ],
  [
    "liquidity_and_leverage",
    "Liquidity and leverage",
    "Explain the working capital and current ratio on this balance sheet.",
  ],
];
const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function Concentration({ table }) {
  const entries = table.rows
    .filter((entry) => entry.share_percent !== null)
    .slice(0, 5);
  if (!entries.length) return null;
  return (
    <ul
      className="fg-v2-concentration"
      aria-label="Leading merchants by share of recorded debits"
    >
      {entries.map((entry, index) => (
        <li key={index}>
          <span>{entry.merchant}</span>
          <span className="fg-v2-concentration-track" aria-hidden="true">
            <i style={{ width: `${Number(entry.share_percent)}%` }} />
          </span>
          <strong>{formatExact(entry.share_percent, "percent")}</strong>
        </li>
      ))}
    </ul>
  );
}

function StructureCharts({ charts, context }) {
  const [selected, setSelected] = useState(
    charts.find((chart) => chart.id === "reported_totals")?.id ?? charts[0]?.id,
  );
  const chart = charts.find((chart) => chart.id === selected);
  if (!chart) return null;
  return (
    <div>
      {charts.length > 1 && (
        <div
          className="fg-v2-switch"
          role="group"
          aria-label="Financial structure view"
        >
          {charts.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={selected === item.id}
              onClick={() => setSelected(item.id)}
            >
              {item.id === "reported_totals"
                ? "Reported totals"
                : "Classified components"}
            </button>
          ))}
        </div>
      )}
      <FinancialChart key={chart.id} chart={chart} context={context} />
    </div>
  );
}

function ReportSection({
  section,
  sectionKey,
  context,
  question,
  onAskAssistant,
}) {
  const projection = sectionKey === "projections_and_runway";
  const spending = sectionKey === "spending_analysis";
  const merchant = section.tables.find(
    (table) => table.id === "merchant_concentration",
  );
  return (
    <>
      {section.reason && (
        <p className="fg-v2-section-notice">{section.reason}</p>
      )}
      {projection && section.status !== "unavailable" && (
        <p className="fg-v2-projection-note">
          Conditional outlook · Historical cash-flow assumptions
        </p>
      )}
      <MetricLine metrics={section.metrics} context={context} />
      {sectionKey === "asset_liability_composition" ? (
        <StructureCharts charts={section.charts} context={context} />
      ) : (
        section.charts.map((chart) => (
          <FinancialChart key={chart.id} chart={chart} context={context} />
        ))
      )}
      {spending && merchant?.status === "available" && (
        <Concentration table={merchant} />
      )}
      {section.tables.map((table) => {
        const expandable =
          table.id === "category_breakdown" || table.id === "mom_comparison";
        return expandable ? (
          <details key={table.id} className="fg-v2-data">
            <summary>{table.title}</summary>
            <FinancialTable table={table} context={context} showTitle={false} />
          </details>
        ) : (
          <FinancialTable key={table.id} table={table} context={context} />
        );
      })}
      {(section.methodology || section.limitations.length > 0) && (
        <details
          className="fg-v2-method"
          open={
            projection && section.status !== "unavailable" ? true : undefined
          }
        >
          <summary>
            {projection ? "Projection assumptions" : "Method and limitations"}
          </summary>
          {section.methodology && <p>{section.methodology}</p>}
          {section.limitations.length > 0 && (
            <ul>
              {section.limitations.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          )}
        </details>
      )}
      {onAskAssistant && section.status !== "unavailable" && question && (
        <button
          className="fg-v2-text-button fg-v2-interactive"
          type="button"
          onClick={() => onAskAssistant(question)}
        >
          Ask Assistant <span aria-hidden="true">↗</span>
          <span className="fg-sr-only"> about {question}</span>
        </button>
      )}
    </>
  );
}

function useReportIndex(container) {
  const [active, setActive] = useState("assessment");
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    const sections = [...root.querySelectorAll("[data-report-section]")];
    let frame;
    function sync() {
      const threshold = Math.min(185, window.innerHeight * 0.32);
      const atBottom =
        window.scrollY > 0 &&
        document.documentElement.scrollHeight -
          window.innerHeight -
          window.scrollY <
          24;
      const section = atBottom
        ? sections.at(-1)
        : sections.findLast((entry) => {
            const rect = entry.getBoundingClientRect();
            return rect.height > 0 && rect.top <= threshold;
          });
      setActive(section?.dataset.reportSection ?? "assessment");
    }
    function schedule() {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(sync);
    }
    sync();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Table disclosures can move the start of a section without scrolling.
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(schedule)
        : null;
    observer?.observe(root);
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.cancelAnimationFrame(frame);
    };
  }, [container]);
  return [active, setActive];
}

export function SummaryV2Report({
  report,
  documentMetadata,
  isDemoMode = false,
  onAskAssistant,
  canInspectSource,
  onInspectSource,
}) {
  const container = useRef(null);
  const prefix = useId();
  const [active, setActive] = useReportIndex(container);
  const bank = report.document_type === "bank_statement";
  const context = {
    workspaceId: report.workspace_id,
    documentId: report.document_id,
    bank,
    demo: isDemoMode,
    canInspectSource,
    onInspectSource,
  };
  const assessment = report.executive_assessment;
  const position = report.sections.position_and_reconciliation;
  const reconciliation =
    position?.reconciled === false
      ? "Unreconciled"
      : position?.reconciled
        ? "Reconciled"
        : "Reconciliation unavailable";
  const sections = [
    ["assessment", "Executive assessment"],
    ...(report.findings.length ? [["findings", "Priority findings"]] : []),
    ...(bank ? bankSections : balanceSections),
    ...(report.recommendations.length
      ? [["recommendations", "Recommendations"]]
      : []),
    ["methods", "Report sources"],
  ];
  const sectionId = (id) => `${prefix}-${id}`;
  const signal = bank
    ? `${assessment.overall_health} · statement cash flow`
    : reconciliation;
  const title = bank ? "Bank statement review" : "Balance sheet review";
  const periodStart = documentMetadata?.period_start;
  const periodEnd =
    documentMetadata?.period_end ?? documentMetadata?.reporting_date;
  const period =
    periodStart && periodEnd
      ? `${formatDate(periodStart)} – ${formatDate(periodEnd)}`
      : periodEnd
        ? formatDate(periodEnd)
        : null;

  function goTo(id, moveFocus = false) {
    const node = document.getElementById(sectionId(id));
    if (moveFocus)
      document
        .getElementById(`${sectionId(id)}-title`)
        ?.focus({ preventScroll: true });
    node?.scrollIntoView?.({ block: "start" });
    setActive(id);
  }

  return (
    <article ref={container} className="fg-v2-report" aria-label={title}>
      <header className="fg-v2-masthead">
        <div className="fg-v2-masthead-top">
          <p>{isDemoMode ? "Synthetic sample" : "Financial report"}</p>
          <span>
            {report.currency} · {formatDate(report.generated_at)}
          </span>
        </div>
        <h1>{title}</h1>
        <p className="fg-v2-source-name">
          {documentMetadata?.original_filename ?? "Source document"}
        </p>
        <div className="fg-v2-report-meta">
          {period && <span>{period}</span>}
          <span
            className="fg-v2-signal"
            data-severity={assessment.overall_health}
          >
            {signal}
          </span>
        </div>
      </header>
      <label className="fg-v2-compact-contents">
        <span>On this report</span>
        <select value={active} onChange={(event) => goTo(event.target.value)}>
          {sections.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="fg-v2-reading-layout">
        <nav className="fg-v2-contents" aria-label="On this report">
          <p>On this report</p>
          {sections.map(([id, label]) => (
            <a
              key={id}
              href={`#${sectionId(id)}`}
              aria-current={active === id ? "location" : undefined}
              onClick={(event) => {
                event.preventDefault();
                goTo(id, true);
              }}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="fg-v2-story">
          {sections.map(([id, label, question]) => (
            <section
              className="fg-v2-section"
              data-report-section={id}
              key={id}
              id={sectionId(id)}
              aria-labelledby={`${sectionId(id)}-title`}
            >
              <h2 id={`${sectionId(id)}-title`} tabIndex={-1}>
                {label}
              </h2>
              {id === "assessment" ? (
                <>
                  <p className="fg-v2-headline">{assessment.headline}</p>
                  <p className="fg-v2-narrative">{assessment.narrative}</p>
                  <details className="fg-v2-method">
                    <summary>Assessment basis</summary>
                    <p>{assessment.health_basis}</p>
                  </details>
                  {bank && (
                    <MetricLine
                      metrics={report.metrics.filter(
                        (metric) => metric.id !== "savings_rate",
                      )}
                      context={context}
                    />
                  )}
                  <ReportEvidence
                    context={context}
                    sourceRefs={assessment.source_refs}
                    calculationIds={assessment.calculation_ids}
                  />
                </>
              ) : id === "findings" ? (
                <Findings context={context} items={report.findings} />
              ) : id === "recommendations" ? (
                <Recommendations
                  context={context}
                  items={report.recommendations}
                />
              ) : id === "methods" ? (
                <>
                  {bank &&
                    report.metrics.find(
                      (metric) => metric.id === "savings_rate",
                    )?.reason && (
                      <p>
                        {
                          report.metrics.find(
                            (metric) => metric.id === "savings_rate",
                          ).reason
                        }
                      </p>
                    )}
                  <ReportEvidence
                    context={context}
                    sourceRefs={report.source_refs}
                    calculationIds={report.calculation_ids}
                  />
                  {report.limitations.length > 0 && (
                    <details className="fg-v2-method">
                      <summary>Report limitations</summary>
                      <ul>
                        {report.limitations.map((line, index) => (
                          <li key={index}>{line}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <p className="fg-v2-muted">{report.disclaimer}</p>
                </>
              ) : (
                <ReportSection
                  sectionKey={id}
                  section={report.sections[id]}
                  context={context}
                  question={question}
                  onAskAssistant={onAskAssistant}
                />
              )}
            </section>
          ))}
        </div>
      </div>
    </article>
  );
}

export default function SummaryV2Page({
  summary,
  documentMetadata,
  workspaceLoading,
  workspaceError,
  deletionPending,
  onNavigate,
  onRetryWorkspace,
  onAskAssistant,
  isDemoMode = false,
  embedded = false,
  canInspectSource,
  onInspectSource,
}) {
  const privacy = Boolean(usePreferences()?.interface?.privacy);
  const report = summary.report;
  const busy = summary.status === "loading";
  const ready =
    documentMetadata?.status === "parsed" &&
    !deletionPending &&
    !workspaceError &&
    !workspaceLoading;
  const title =
    documentMetadata?.document_type === "balance_sheet"
      ? "Balance sheet review"
      : "Bank statement review";
  const action = busy
    ? "Generating…"
    : report
      ? "Regenerate report"
      : summary.error
        ? "Retry report"
        : "Generate report";
  const Heading = embedded ? "h2" : "h1";
  const reportVisible = ready && report && !privacy;

  return (
    <section
      className={`fg-v2-summary${embedded ? " fg-v2-summary--embedded" : ""}`}
      aria-label="AI financial summary"
    >
      <div className="fg-v2-toolbar" aria-busy={busy}>
        {(!reportVisible || embedded) && (
          <Heading>{embedded ? "AI financial summary" : title}</Heading>
        )}
        <div className="fg-v2-toolbar-actions">
          {!embedded && !isDemoMode && (
            <button
              className="fg-v2-text-button"
              type="button"
              onClick={() => onNavigate("documents")}
            >
              Change document
            </button>
          )}
          {ready && !privacy && (
            <button
              className="fg-button fg-button--primary"
              type="button"
              disabled={
                busy ||
                Boolean(summary.retryAt) ||
                summary.error?.retryable === false
              }
              onClick={summary.generate}
            >
              {action}
            </button>
          )}
          {reportVisible &&
            (embedded ? (
              <button
                className="fg-v2-text-button"
                type="button"
                onClick={() => onNavigate("summary")}
              >
                Open report ↗
              </button>
            ) : (
              <button
                className="fg-v2-text-button"
                type="button"
                onClick={() => window.print()}
              >
                Print report
              </button>
            ))}
        </div>
      </div>
      {privacy ? (
        <p className="fg-v2-private" role="status">
          Financial report hidden in Privacy mode.
        </p>
      ) : !ready ? (
        <div className="fg-v2-empty" role="status">
          <p>
            {deletionPending
              ? "Reports are paused during financial-data deletion."
              : workspaceLoading
                ? "Loading your document…"
                : workspaceError
                  ? "This document could not be opened."
                  : "Select a processed financial document to generate a report."}
          </p>
          {workspaceError && onRetryWorkspace && (
            <button
              className="fg-button"
              type="button"
              onClick={onRetryWorkspace}
            >
              Reload document
            </button>
          )}
        </div>
      ) : (
        <>
          {busy && (
            <div className="fg-v2-empty fg-v2-loading" role="status">
              <p>Preparing your financial report…</p>
              <span className="fg-skeleton" aria-hidden="true" />
            </div>
          )}
          {summary.error && (
            <p className="fg-v2-section-notice" role="alert">
              {summary.error.message}
            </p>
          )}
          {summary.retryAt > 0 && (
            <p className="fg-v2-muted" role="status">
              Retry available after{" "}
              {new Date(summary.retryAt).toLocaleTimeString()}.
            </p>
          )}
          {reportVisible &&
            (embedded ? (
              <div className="fg-v2-preview">
                <p className="fg-v2-headline">
                  {report.executive_assessment.headline}
                </p>
                <p className="fg-v2-narrative">
                  {report.executive_assessment.narrative}
                </p>
                <p className="fg-v2-muted">
                  Generated {dateTime.format(new Date(report.generated_at))}
                </p>
              </div>
            ) : (
              <SummaryV2Report
                key={report.generated_at}
                report={report}
                documentMetadata={documentMetadata}
                isDemoMode={isDemoMode}
                onAskAssistant={onAskAssistant}
                canInspectSource={canInspectSource}
                onInspectSource={onInspectSource}
              />
            ))}
          {!report && !busy && !summary.error && (
            <div className="fg-v2-empty">
              <>
                {!embedded && documentMetadata?.original_filename && (
                  <p>{documentMetadata.original_filename}</p>
                )}
                <p>
                  {embedded
                    ? "Generate a report for findings, methods, and source evidence."
                    : "Generate an assessment of the selected document, with supporting figures and source evidence."}
                </p>
              </>
            </div>
          )}
        </>
      )}
    </section>
  );
}
