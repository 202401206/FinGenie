import { useState } from "react";
import Decimal from "decimal.js";
import { formatExact } from "../decimal.js";
import { FinancialTable } from "./FinancialTable.jsx";
import { ReportEvidence } from "./ReportEvidence.jsx";

const width = 600;
const height = 196;
const pad = 12;
const shades = ["positive", "info", "net", "warning", "negative", "balanced"];

function CartesianPlot({ chart, active, onSelect }) {
  const values = chart.series
    .flatMap(({ data }) => data)
    .filter((value) => value !== null);
  const bars = chart.chart_type === "bar";
  const low = values.reduce(
    (min, value) => Decimal.min(min, value),
    new Decimal(bars ? 0 : (values[0] ?? 0)),
  );
  const high = values.reduce(
    (max, value) => Decimal.max(max, value),
    new Decimal(bars ? 0 : (values[0] ?? 0)),
  );
  const span = high.minus(low);
  const step = (width - 2 * pad) / chart.labels.length;
  const x = (index) => pad + (index + 0.5) * step;
  // Only the bounded plot coordinate uses Number. Labels and tables use the original token.
  const y = (value) =>
    span.isZero()
      ? height / 2
      : height -
        pad -
        new Decimal(value).minus(low).div(span).toNumber() * (height - 2 * pad);
  const baseline = bars || (low.lte(0) && high.gte(0)) ? y(0) : height - pad;
  const barWidth = Math.min((step * 0.66) / chart.series.length, 44);

  return (
    <div className="fg-v2-plot">
      <div className="fg-v2-axis" aria-hidden="true">
        <span>{formatExact(high.toString(), chart.unit)}</span>
        <span>{formatExact(low.toString(), chart.unit)}</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
        className="fg-v2-cartesian"
      >
        <line
          x1={pad}
          x2={width - pad}
          y1={baseline}
          y2={baseline}
          className="fg-v2-baseline"
        />
        <line
          x1={x(active)}
          x2={x(active)}
          y1={pad}
          y2={height - pad}
          className="fg-v2-crosshair"
        />
        {chart.series.map((series, index) => {
          const className = `fg-v2-series fg-v2-series--${shades[index % shades.length]}`;
          if (bars)
            return (
              <g key={series.key} className={className}>
                {series.data.map((value, i) => {
                  if (value === null) return null;
                  const position = y(value);
                  return (
                    <rect
                      key={i}
                      x={x(i) + (index - chart.series.length / 2) * barWidth}
                      y={Math.min(position, baseline)}
                      width={Math.max(barWidth - 1, 1)}
                      height={Math.max(Math.abs(position - baseline), 1)}
                      rx={2}
                    />
                  );
                })}
              </g>
            );
          const segments = [[]];
          series.data.forEach((value, i) => {
            if (value === null) segments.push([]);
            else segments.at(-1).push([x(i), y(value)]);
          });
          return (
            <g key={series.key} className={className}>
              {segments
                .filter((segment) => segment.length)
                .map((segment) => (
                  <g key={segment[0][0]}>
                    {chart.chart_type === "area" && (
                      <polygon
                        className="fg-v2-area"
                        points={[
                          [segment[0][0], baseline],
                          ...segment,
                          [segment.at(-1)[0], baseline],
                        ]
                          .map((point) => point.join(","))
                          .join(" ")}
                      />
                    )}
                    <polyline
                      className="fg-v2-line"
                      points={segment.map((point) => point.join(",")).join(" ")}
                    />
                    {segment.map(([px, py]) => (
                      <circle
                        key={px}
                        cx={px}
                        cy={py}
                        r={px === x(active) ? 5 : 3}
                      />
                    ))}
                  </g>
                ))}
            </g>
          );
        })}
        {chart.labels.map((_, index) => (
          <rect
            key={index}
            x={pad + index * step}
            y="0"
            width={step}
            height={height}
            fill="transparent"
            onPointerEnter={() => onSelect(index)}
            onClick={() => onSelect(index)}
          />
        ))}
      </svg>
      <div className="fg-v2-axis fg-v2-axis--bottom" aria-hidden="true">
        <span>{chart.labels[0]}</span>
        {chart.labels.length > 1 && <span>{chart.labels.at(-1)}</span>}
      </div>
    </div>
  );
}

function CompositionPlot({ chart, series, active, onSelect }) {
  const values = series.data.map((value) => new Decimal(value ?? 0));
  const total = values.reduce((sum, value) => sum.plus(value), new Decimal(0));
  let offset = 0;
  return (
    <div className="fg-v2-composition">
      <svg viewBox="0 0 130 130" aria-hidden="true">
        <circle cx="65" cy="65" r="43" className="fg-v2-ring-track" />
        {values.map((value, index) => {
          if (value.isZero() || total.isZero()) return null;
          const share = value.div(total).times(100).toNumber();
          const start = offset;
          offset += share;
          return (
            <circle
              key={index}
              cx="65"
              cy="65"
              r={chart.chart_type === "pie" ? 31 : 43}
              pathLength="100"
              className={`fg-v2-series fg-v2-series--${shades[index % shades.length]} fg-v2-arc`}
              strokeDasharray={`${share} ${100 - share}`}
              strokeDashoffset={-start}
              transform="rotate(-90 65 65)"
              strokeWidth={
                chart.chart_type === "pie" ? 62 : active === index ? 19 : 14
              }
              onPointerEnter={() => onSelect(index)}
              onClick={() => onSelect(index)}
            />
          );
        })}
      </svg>
      <ul>
        {chart.labels.map((label, i) => (
          <li key={i}>
            <button
              type="button"
              aria-pressed={active === i}
              onClick={() => onSelect(i)}
            >
              <span
                className={`fg-v2-swatch fg-v2-series--${shades[i % shades.length]}`}
              />
              <span>{label}</span>
              <strong>
                {formatExact(
                  series.percentages?.[i] ?? series.data[i],
                  series.percentages?.[i] != null ? "percent" : chart.unit,
                )}
              </strong>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FinancialChart({ chart, context, showTitle = true }) {
  const [active, setActive] = useState(0);
  const [seriesIndex, setSeriesIndex] = useState(0);
  const hasData = chart.series.some((series) =>
    series.data.some((value) => value !== null),
  );
  if (chart.status !== "available" || !hasData)
    return (
      <div className="fg-v2-chart-unavailable">
        {showTitle && <h3>{chart.title}</h3>}
        <p>
          {chart.reason ?? "No verified values are available for this chart."}
        </p>
      </div>
    );
  const composition =
    chart.chart_type === "donut" || chart.chart_type === "pie";
  const displayed = composition ? [chart.series[seriesIndex]] : chart.series;
  const table = {
    id: chart.id,
    title: `${chart.title} data`,
    status: "available",
    columns: [
      { key: "period", label: "Label", type: "string" },
      ...chart.series.flatMap((series, index) => [
        {
          key: `series-${index}`,
          label: series.label,
          unit: chart.unit,
          type: "number",
        },
        ...(series.percentages
          ? [
              {
                key: `pct-${index}`,
                label: `${series.label} share`,
                type: "percent",
              },
            ]
          : []),
      ]),
    ],
    rows: chart.labels.map((label, i) =>
      Object.fromEntries([
        ["period", label],
        ...chart.series.flatMap((series, index) => [
          [`series-${index}`, series.data[i]],
          ...(series.percentages
            ? [[`pct-${index}`, series.percentages[i]]]
            : []),
        ]),
      ]),
    ),
  };

  return (
    <figure
      className="fg-v2-figure"
      aria-label={showTitle ? undefined : chart.title}
    >
      {showTitle && (
        <figcaption>
          <h3>{chart.title}</h3>
        </figcaption>
      )}
      {composition && chart.series.length > 1 && (
        <label>
          Series{" "}
          <select
            value={seriesIndex}
            onChange={(event) => setSeriesIndex(Number(event.target.value))}
          >
            {chart.series.map((series, index) => (
              <option key={series.key} value={index}>
                {series.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {composition ? (
        <CompositionPlot
          chart={chart}
          series={displayed[0]}
          active={active}
          onSelect={setActive}
        />
      ) : (
        <CartesianPlot chart={chart} active={active} onSelect={setActive} />
      )}
      <div className="fg-v2-chart-readout">
        {chart.labels.length > 1 ? (
          <label className="fg-v2-chart-point">
            <span>Inspect data point</span>
            <select
              aria-label={`Inspect ${chart.title.toLowerCase()}`}
              value={active}
              onChange={(event) => setActive(Number(event.target.value))}
            >
              {chart.labels.map((label, index) => (
                <option key={index} value={index}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="fg-v2-muted">{chart.labels[active]}</p>
        )}
        {chart.labels.length > 1 && (
          <p className="fg-v2-chart-period">{chart.labels[active]}</p>
        )}
        <dl className="fg-v2-tooltip" aria-label="Selected chart values">
          {displayed.map((series, index) => (
            <div key={series.key}>
              <dt>
                <span
                  className={`fg-v2-swatch fg-v2-series--${shades[(composition ? active : index) % shades.length]}`}
                />
                {series.label}
              </dt>
              <dd>
                {formatExact(series.data[active], chart.unit)}
                {series.percentages?.[active] != null &&
                  ` · ${formatExact(series.percentages[active], "percent")}`}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <details className="fg-v2-data">
        <summary>View exact chart data</summary>
        <FinancialTable table={table} showTitle={false} />
      </details>
      <ReportEvidence
        context={context}
        sourceRefs={chart.source_refs}
        calculationIds={[chart.calculation_id]}
      />
    </figure>
  );
}
