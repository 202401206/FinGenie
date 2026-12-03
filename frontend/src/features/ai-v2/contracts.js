import { isLosslessNumber, parse } from "lossless-json";
import Decimal from "decimal.js";

const units = /^(?:[A-Z]{3}|percent|ratio|count|months|unknown)$/;
const currency = /^[A-Z]{3}$/;
const uid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const identifier = /^[\w.-]{1,128}$/;
const statuses = ["available", "unavailable"];
const bankSections = [
  "cash_flow_trends",
  "spending_analysis",
  "recurring_payments",
  "anomalies_and_duplicates",
  "projections_and_runway",
];
const balanceSections = [
  "position_and_reconciliation",
  "asset_liability_composition",
  "liquidity_and_leverage",
];

function requireShape(condition) {
  if (!condition) throw new TypeError("Unexpected financial AI response.");
}

function object(value) {
  requireShape(
    value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      !isLosslessNumber(value),
  );
  return value;
}

function text(value) {
  requireShape(typeof value === "string" && value.trim().length > 0);
  return value;
}

function list(value, item) {
  requireShape(Array.isArray(value));
  return value.map(item);
}

function match(value, pattern) {
  requireShape(typeof value === "string" && pattern.test(value));
  return value;
}

function choice(value, choices) {
  requireShape(choices.includes(value));
  return value;
}

function exact(value) {
  requireShape(isLosslessNumber(value));
  const token = value.toString();
  requireShape(new Decimal(token).isFinite());
  return token;
}

const optional = (value, validate) => (value === null ? null : validate(value));
const integer = (value, minimum = 1) => {
  const token = exact(value);
  const decimal = new Decimal(token);
  const result = Number(token);
  requireShape(
    decimal.isInteger() && Number.isSafeInteger(result) && result >= minimum,
  );
  return result;
};
const percent = (value) => {
  const token = exact(value);
  const amount = new Decimal(token);
  requireShape(amount.gte(0) && amount.lte(100));
  return token;
};
const unique = (values) => requireShape(new Set(values).size === values.length);
const isoDate = (value) => {
  match(value, /^\d{4}-\d{2}-\d{2}$/);
  const day = new Date(`${value}T00:00:00Z`);
  requireShape(
    !Number.isNaN(day.valueOf()) && day.toISOString().slice(0, 10) === value,
  );
  return value;
};

function available(entry, choices = statuses) {
  choice(entry.status, choices);
  if (entry.status === "available") optional(entry.reason, text);
  else text(entry.reason);
}

function financialValidators(documentId) {
  const refs = (value) =>
    list(value, (source) => {
      const ref = object(source);
      requireShape(ref.document_id === documentId);
      return {
        document_id: ref.document_id,
        sheet_name: optional(ref.sheet_name, text),
        source_rows: list(ref.source_rows, (row) => integer(row)),
        field_paths: list(ref.field_paths, text),
      };
    });
  const evidence = (entry) => ({
    calculation_ids: list(entry.calculation_ids, text),
    source_refs: refs(entry.source_refs),
  });
  const item = (entry) => ({
    id: match(entry.id, identifier),
    calculation_id: text(entry.calculation_id),
    source_refs: refs(entry.source_refs),
  });
  const metric = (value) => {
    const node = object(value);
    available(node);
    requireShape((node.status === "available") === (node.value !== null));
    const unit = match(node.unit, units);
    const amount = optional(node.value, exact);
    if (amount !== null) {
      const decimal = new Decimal(amount);
      requireShape(
        unit !== "unknown" &&
          (unit !== "months" || decimal.gte(0)) &&
          (unit !== "count" || (decimal.isInteger() && decimal.gte(0))),
      );
    }
    return {
      ...item(node),
      label: text(node.label),
      description: text(node.description),
      unit,
      value: amount,
      status: node.status,
      reason: node.reason,
    };
  };
  const chart = (value) => {
    const node = object(value);
    available(node);
    const labels = list(node.labels, text);
    const chartType = choice(node.chart_type, [
      "bar",
      "line",
      "area",
      "pie",
      "donut",
    ]);
    const series = list(node.series, (value) => {
      const line = object(value);
      const data = list(line.data, (v) => optional(v, exact));
      const percentages = optional(line.percentages, (v) =>
        list(v, (pct) => optional(pct, percent)),
      );
      requireShape(data.length === labels.length);
      requireShape(
        percentages === null ||
          (percentages.length === labels.length &&
            percentages.every((v, i) => (v === null) === (data[i] === null))),
      );
      if (["donut", "pie"].includes(chartType))
        requireShape(data.every((v) => v === null || new Decimal(v).gte(0)));
      return {
        key: match(line.key, identifier),
        label: text(line.label),
        data,
        percentages,
      };
    });
    unique(series.map(({ key }) => key));
    requireShape(
      node.status === "available"
        ? labels.length > 0 && series.length > 0
        : !labels.length && !series.length,
    );
    return {
      ...item(node),
      title: text(node.title),
      chart_type: chartType,
      unit: match(node.unit, units),
      status: node.status,
      reason: node.reason,
      labels,
      series,
    };
  };

  function table(value) {
    const node = object(value);
    available(node);
    const columns = list(node.columns, (value) => {
      const col = object(value);
      const type = choice(col.type, [
        "string",
        "number",
        "currency",
        "percent",
        "boolean",
        "date",
      ]);
      const key = text(col.key);
      requireShape(key !== "source_refs");
      return {
        key,
        label: text(col.label),
        type,
        unit:
          type === "currency"
            ? match(col.unit, currency)
            : optional(col.unit, (unit) => match(unit, units)),
      };
    });
    unique(columns.map(({ key }) => key));
    requireShape(columns.length > 0);
    const rows = list(node.rows, (value) => {
      const row = object(value);
      requireShape(
        Object.keys(row).filter((key) => key !== "source_refs").length ===
          columns.length,
      );
      const values = Object.fromEntries(
        columns.map(({ key, type }) => {
          requireShape(Object.hasOwn(row, key));
          const validators = {
            string: (value) => {
              requireShape(typeof value === "string");
              return value;
            },
            boolean: (value) => choice(value, [true, false]),
            date: isoDate,
            currency: exact,
            number: exact,
            percent,
          };
          return [key, optional(row[key], validators[type])];
        }),
      );
      if (Object.hasOwn(row, "source_refs"))
        values.source_refs = refs(row.source_refs);
      return values;
    });
    requireShape(node.status === "available" || rows.length === 0);
    return {
      ...item(node),
      title: text(node.title),
      status: node.status,
      reason: node.reason,
      columns,
      rows,
    };
  }

  const namedList = (value, validator) => {
    const entries = list(value, validator);
    unique(entries.map(({ id }) => id));
    return entries;
  };
  const findings = (entries) =>
    namedList(entries, (value) => {
      const node = object(value);
      return {
        id: match(node.id, identifier),
        title: text(node.title),
        explanation: text(node.explanation),
        importance: choice(node.importance, [
          "critical",
          "high",
          "medium",
          "low",
          "info",
        ]),
        category: optional(node.category, text),
        supporting_metrics: list(node.supporting_metrics, (value) => {
          const metric = object(value);
          return {
            label: text(metric.label),
            value: exact(metric.value),
            unit: match(metric.unit, units),
          };
        }),
        ...evidence(node),
      };
    });
  const recommendations = (entries) =>
    namedList(entries, (value) => {
      const node = object(value);
      return {
        id: match(node.id, identifier),
        title: text(node.title),
        action: text(node.action),
        reasoning: text(node.reasoning),
        priority: choice(node.priority, ["high", "medium", "low"]),
        potential_impact: optional(node.potential_impact, (value) => {
          const impact = object(value);
          return {
            value: exact(impact.value),
            unit: match(impact.unit, units),
            basis: text(impact.basis),
          };
        }),
        ...evidence(node),
      };
    });
  return {
    refs,
    evidence,
    metric,
    chart,
    table,
    namedList,
    findings,
    recommendations,
  };
}

export function decodeSummary(raw, expected) {
  const payload = object(parse(raw));
  requireShape(payload.version === "2.0");
  const workspaceId = match(payload.workspace_id, uid);
  const documentId = match(payload.document_id, uid);
  const documentType = choice(payload.document_type, [
    "bank_statement",
    "balance_sheet",
  ]);
  requireShape(
    !expected ||
      (workspaceId === expected.workspaceId &&
        documentId === expected.documentId &&
        (!expected.documentType || documentType === expected.documentType)),
  );
  match(payload.currency, currency);
  match(
    payload.generated_at,
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$/,
  );
  requireShape(Number.isFinite(Date.parse(payload.generated_at)));

  const {
    evidence,
    metric,
    chart,
    table,
    namedList,
    findings,
    recommendations,
  } = financialValidators(documentId);
  const keys =
    documentType === "bank_statement" ? bankSections : balanceSections;
  const sections = object(payload.sections);
  requireShape(Object.keys(sections).length === keys.length);
  const assessment = object(payload.executive_assessment);
  return {
    version: payload.version,
    workspace_id: workspaceId,
    document_id: documentId,
    document_type: documentType,
    generated_at: payload.generated_at,
    currency: payload.currency,
    executive_assessment: {
      headline: text(assessment.headline),
      narrative: text(assessment.narrative),
      health_basis: text(assessment.health_basis),
      overall_health: choice(assessment.overall_health, [
        "strong",
        "stable",
        "caution",
        "critical",
        "unreliable",
      ]),
      ...evidence(assessment),
    },
    metrics: namedList(payload.metrics, metric),
    sections: Object.fromEntries(
      keys.map((key) => {
        const section = object(sections[key]);
        available(section, [...statuses, "partial"]);
        return [
          key,
          {
            status: section.status,
            reason: section.reason,
            methodology: optional(section.methodology, text),
            limitations: list(section.limitations, text),
            metrics: namedList(section.metrics, metric),
            charts: namedList(section.charts, chart),
            tables: namedList(section.tables, table),
            ...(key === "position_and_reconciliation" && {
              reconciled: choice(section.reconciled, [null, false, true]),
            }),
          },
        ];
      }),
    ),
    findings: findings(payload.findings),
    recommendations: recommendations(payload.recommendations),
    limitations: list(payload.limitations, text),
    disclaimer: text(payload.disclaimer),
    ...evidence(payload),
  };
}

const anyString = (value) => {
  requireShape(typeof value === "string");
  return value;
};
const strings = (value) => list(value, anyString);

function scenarioBlock(node, refs) {
  const amounts = (value, keys, withEvidence) => {
    const entries = list(value, (value) => {
      const amount = object(value);
      return {
        key: choice(amount.key, keys),
        label: text(amount.label),
        value: exact(amount.value),
        unit: match(amount.unit, currency),
        calculation_id: text(amount.calculation_id),
        ...(withEvidence && { source_refs: refs(amount.source_refs) }),
      };
    });
    unique(entries.map(({ key }) => key));
    requireShape(entries.length === keys.length);
    return entries;
  };
  const verifiedInputs = amounts(
    node.verified_inputs,
    ["target_spend", "current_total_debit", "current_net_cash_flow"],
    true,
  );
  const results = amounts(node.results, [
    "estimated_savings",
    "projected_total_debit",
    "projected_net_cash_flow",
  ]);
  requireShape(
    new Set([...verifiedInputs, ...results].map(({ unit }) => unit)).size === 1,
  );
  const parameters = list(node.parameters, (value) => {
    const param = object(value);
    return {
      key: text(param.key),
      label: text(param.label),
      type: choice(param.type, ["number"]),
      unit: optional(param.unit, (unit) => match(unit, units)),
      min: optional(param.min, exact),
      max: optional(param.max, exact),
      step: optional(param.step, exact),
      default: exact(param.default),
      current_value: exact(param.current_value),
    };
  });
  const period = optional(node.period, (value) => {
    const dates = object(value);
    const start = isoDate(dates.start);
    const end = isoDate(dates.end);
    requireShape(start <= end);
    return { start, end };
  });
  return {
    title: text(node.title),
    description: text(node.description),
    scenario_id: text(node.scenario_id),
    operation: text(node.operation),
    target_label: text(node.target_label),
    period,
    assumptions: strings(node.assumptions),
    verified_inputs: verifiedInputs,
    parameters,
    formulas: strings(node.formulas),
    results,
    source_refs: refs(node.source_refs),
  };
}

export function decodeChat(raw, { documentId }) {
  return validateChat(parse(raw), documentId);
}

export function validateChat(value, documentId) {
  const payload = object(value);
  match(documentId, uid);
  requireShape(payload.version === "2.0");
  const {
    refs,
    evidence,
    metric,
    chart,
    table,
    namedList,
    findings,
    recommendations,
  } = financialValidators(documentId);
  const blocks = namedList(payload.blocks, (value) => {
    const node = object(value);
    const base = { id: match(node.id, identifier), type: node.type };
    switch (node.type) {
      case "text":
        return { ...base, markdown: text(node.markdown) };
      case "metrics":
        return {
          ...base,
          title: optional(node.title, text),
          items: namedList(node.items, metric),
        };
      case "chart":
        return { ...base, chart: chart(node.chart) };
      case "table":
        return { ...base, table: table(node.table) };
      case "transactions": {
        const total = integer(node.total_count, 0);
        const items = list(node.items, (value) => {
          const item = object(value);
          const amount = exact(item.amount);
          requireShape(new Decimal(amount).gte(0));
          return {
            date: isoDate(item.date),
            description: anyString(item.description),
            amount,
            direction: choice(item.direction, ["credit", "debit"]),
            category: optional(item.category, anyString),
            flags: strings(item.flags),
            source_ref: optional(item.source_ref, (ref) => refs([ref])[0]),
          };
        });
        requireShape(items.length <= Math.min(25, total));
        return {
          ...base,
          title: text(node.title),
          currency: match(node.currency, currency),
          total_count: total,
          items,
          calculation_id: text(node.calculation_id),
        };
      }
      case "scenario":
        return { ...base, ...scenarioBlock(node, refs) };
      case "findings":
        return { ...base, items: findings(node.items) };
      case "recommendations":
        return { ...base, items: recommendations(node.items) };
      case "unavailable":
        return {
          ...base,
          topic: text(node.topic),
          status: choice(node.status, ["unavailable"]),
          reason: text(node.reason),
          limitations: strings(node.limitations),
        };
      default:
        requireShape(false);
    }
  });
  requireShape(blocks.length > 0);
  return {
    version: payload.version,
    text: text(payload.text),
    blocks,
    suggestions: list(payload.suggestions, (value) => {
      const suggestion = object(value);
      return {
        label: text(suggestion.label),
        prompt: text(suggestion.prompt),
        action_type: choice(suggestion.action_type, [
          "query",
          "scenario",
          "drilldown",
        ]),
      };
    }),
    limitations: strings(payload.limitations),
    disclaimer: anyString(payload.disclaimer),
    ...evidence(payload),
  };
}
