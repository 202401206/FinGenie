import { createElement, useId, useMemo, useState } from "react";
import { FinancialChart } from "../ai-v2/components/FinancialChart.jsx";
import { FinancialTable } from "../ai-v2/components/FinancialTable.jsx";
import {
  Findings,
  MetricLine,
  Recommendations,
} from "../ai-v2/components/FinancialInsights.jsx";
import { ReportEvidence } from "../ai-v2/components/ReportEvidence.jsx";
import { formatExact } from "../ai-v2/decimal.js";
import { prepareScenario } from "../ai-v2/scenario.js";
import { formatDate } from "../../utils/formatters.js";

function Exhibit({ title, children }) {
  return (
    <details className="fg-chat-exhibit">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

function Scenario({ block, context }) {
  const id = useId();
  const model = useMemo(() => prepareScenario(block), [block]);
  const [draft, setDraft] = useState(null);
  const value = draft ?? model?.initial;
  const results = model?.calculate(value);
  const invalid = Boolean(model && model.initial !== null && !results);
  return (
    <section className="fg-chat-scenario" aria-labelledby={id}>
      <h3 id={id}>{block.title}</h3>
      <p>{block.description}</p>
      <p className="fg-v2-muted">
        {block.target_label} ·{" "}
        {block.period
          ? `${formatDate(block.period.start)} to ${formatDate(block.period.end)}`
          : "Reporting period unavailable"}
      </p>
      <details className="fg-chat-exhibit">
        <summary>Verified inputs and assumptions</summary>
        <div>
          <dl className="fg-v2-support">
            {block.verified_inputs.map((input) => (
              <div key={input.key}>
                <dt>{input.label}</dt>
                <dd>{formatExact(input.value, input.unit)}</dd>
                <dd>
                  <ReportEvidence
                    context={context}
                    sourceRefs={input.source_refs}
                    calculationIds={[input.calculation_id]}
                  />
                </dd>
              </div>
            ))}
          </dl>
          {block.assumptions.length > 0 && (
            <ul>
              {block.assumptions.map((assumption, index) => (
                <li key={index}>{assumption}</li>
              ))}
            </ul>
          )}
        </div>
      </details>
      {!model && (
        <p role="status">
          This scenario could not be reproduced locally. Adjustable estimates
          are unavailable.
        </p>
      )}
      {model?.initial != null && (
        <fieldset className="fg-chat-scenario-controls">
          <legend>{model.parameter.label}</legend>
          <label htmlFor={`${id}-slider`}>Adjust reduction</label>
          <input
            id={`${id}-slider`}
            type="range"
            min="0"
            max="100"
            step="0.01"
            value={invalid ? model.initial : value}
            aria-valuetext={`${invalid ? model.initial : value} percent`}
            onChange={(event) => setDraft(event.target.value)}
          />
          <label htmlFor={`${id}-percent`}>Reduction (%)</label>
          <input
            id={`${id}-percent`}
            type="text"
            inputMode="decimal"
            maxLength={6}
            value={value}
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-help`}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button
            type="button"
            className="fg-chat-quiet"
            onClick={() => setDraft(null)}
          >
            Reset
          </button>
          <p id={`${id}-help`} className="fg-v2-muted">
            Enter 0 to 100 in increments of 0.01 percentage points.
          </p>
        </fieldset>
      )}
      {results && (
        <>
          <h4>
            {model.initial === null
              ? "Conditional estimate"
              : "Conditional estimate · calculated locally"}
          </h4>
          <dl className="fg-v2-support fg-chat-scenario-results">
            {block.results.map((result) => (
              <div key={result.key}>
                <dt>{result.label}</dt>
                <dd>{formatExact(results[result.key], result.unit)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <ReportEvidence
        context={context}
        sourceRefs={block.source_refs}
        calculationIds={block.results.map(
          ({ calculation_id }) => calculation_id,
        )}
      />
    </section>
  );
}

function Transactions({ block, context }) {
  const table = {
    title: block.title,
    columns: [
      { key: "date", label: "Date", type: "date" },
      { key: "description", label: "Description", type: "string" },
      {
        key: "amount",
        label: "Amount",
        type: "currency",
        unit: block.currency,
      },
      { key: "direction", label: "Direction", type: "string" },
      { key: "category", label: "Category", type: "string" },
      { key: "flags", label: "Flags", type: "string" },
    ],
    rows: block.items.map(({ source_ref, flags, ...item }) => ({
      ...item,
      flags: flags.join(", ") || null,
      source_refs: source_ref ? [source_ref] : [],
    })),
    reason: "No matching transactions.",
  };
  return (
    <Exhibit title={block.title}>
      <p className="fg-v2-muted">
        Showing {block.items.length} of {block.total_count} matching entries.
      </p>
      <FinancialTable table={table} context={context} showTitle={false} />
      <ReportEvidence
        context={context}
        calculationIds={[block.calculation_id]}
      />
    </Exhibit>
  );
}

export function AssistantExhibits({ response, context, Text }) {
  return (
    <div className="fg-chat-exhibits">
      {response.blocks.map((block) => {
        switch (block.type) {
          case "text":
            return createElement(Text, { key: block.id, text: block.markdown });
          case "metrics":
            return (
              <section key={block.id}>
                {block.title && <h3>{block.title}</h3>}
                <MetricLine metrics={block.items} context={context} />
              </section>
            );
          case "chart":
            return (
              <Exhibit key={block.id} title={block.chart.title}>
                <FinancialChart
                  chart={block.chart}
                  context={context}
                  showTitle={false}
                />
              </Exhibit>
            );
          case "table":
            return (
              <Exhibit key={block.id} title={block.table.title}>
                <FinancialTable
                  table={block.table}
                  context={context}
                  showTitle={false}
                />
              </Exhibit>
            );
          case "transactions":
            return (
              <Transactions key={block.id} block={block} context={context} />
            );
          case "scenario":
            return <Scenario key={block.id} block={block} context={context} />;
          case "findings":
            return (
              <section key={block.id}>
                <h3>Findings</h3>
                <Findings items={block.items} context={context} />
              </section>
            );
          case "recommendations":
            return (
              <section key={block.id}>
                <h3>Recommendations</h3>
                <Recommendations items={block.items} context={context} />
              </section>
            );
          case "unavailable":
            return (
              <section className="fg-chat-unavailable" key={block.id}>
                <h3>{block.topic} · Unavailable</h3>
                <p>{block.reason}</p>
                {block.limitations.length > 0 && (
                  <ul>
                    {block.limitations.map((note, index) => (
                      <li key={index}>{note}</li>
                    ))}
                  </ul>
                )}
              </section>
            );
        }
      })}
    </div>
  );
}
