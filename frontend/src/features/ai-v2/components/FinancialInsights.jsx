import { formatExact } from "../decimal.js";
import { ReportEvidence } from "./ReportEvidence.jsx";

const priority = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

export function MetricLine({ metrics, context }) {
  if (!metrics.length) return null;
  return (
    <dl className="fg-v2-metrics">
      {metrics.map((metric) => (
        <div key={metric.id}>
          <dt>{metric.label}</dt>
          <dd>
            {metric.status === "available"
              ? formatExact(metric.value, metric.unit)
              : "Unavailable"}
          </dd>
          <dd className="fg-v2-metric-description">
            {metric.reason ?? metric.description}
          </dd>
          {context && (
            <dd>
              <ReportEvidence
                context={context}
                sourceRefs={metric.source_refs}
                calculationIds={[metric.calculation_id]}
              />
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

export function Findings({ items, context }) {
  return (
    <ul className="fg-v2-findings">
      {[...items]
        .sort((a, b) => priority[a.importance] - priority[b.importance])
        .map((item) => (
          <li key={item.id}>
            <div className="fg-v2-entry-heading">
              <h3>{item.title}</h3>
              <span className="fg-v2-severity" data-severity={item.importance}>
                {item.importance}
              </span>
            </div>
            <p>{item.explanation}</p>
            {item.supporting_metrics.length > 0 && (
              <dl className="fg-v2-support">
                {item.supporting_metrics.map((metric, index) => (
                  <div key={index}>
                    <dt>{metric.label}</dt>
                    <dd>{formatExact(metric.value, metric.unit)}</dd>
                  </div>
                ))}
              </dl>
            )}
            <ReportEvidence
              context={context}
              sourceRefs={item.source_refs}
              calculationIds={item.calculation_ids}
            />
          </li>
        ))}
    </ul>
  );
}

export function Recommendations({ items, context }) {
  return (
    <ul className="fg-v2-findings">
      {[...items]
        .sort((a, b) => priority[a.priority] - priority[b.priority])
        .map((item) => (
          <li key={item.id}>
            <div className="fg-v2-entry-heading">
              <h3>{item.title}</h3>
              <span className="fg-v2-severity" data-severity={item.priority}>
                {item.priority} priority
              </span>
            </div>
            <p>
              <strong>{item.action}</strong>
            </p>
            <p>{item.reasoning}</p>
            {item.potential_impact && (
              <p className="fg-v2-impact">
                Conditional impact{" "}
                <strong>
                  {formatExact(
                    item.potential_impact.value,
                    item.potential_impact.unit,
                  )}
                </strong>
                <span>{item.potential_impact.basis}</span>
              </p>
            )}
            <ReportEvidence
              context={context}
              sourceRefs={item.source_refs}
              calculationIds={item.calculation_ids}
            />
          </li>
        ))}
    </ul>
  );
}
