import { compareExact, formatExact } from "../ai-v2/decimal.js";
import { scenarioModel, scenarioPercent } from "../ai-v2/scenario.js";
import { demoLedger } from "./demoDocuments.js";

const normalize = (value) =>
  value
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/(?<=\p{L})[-–—](?=\p{L})/gu, " ")
    .replace(/−/g, "-")
    .trim();
const greeting =
  /^(?:(?:hi|hello|hey)(?: there| fingenie)?|good (?:morning|afternoon|evening))[!. ]*$/;
const gratitude = /^(?:thanks|thank you|great|got it|that helps)[!. ]*$/;
const followUp =
  /^(?:why\b|how so\b|what (?:about|if)\b|and\b|can you (?:explain|show me) (?:that|those|them)\b)|\b(?:those|that|them|it)\b/;
const reduction = /\b(?:cut|reduc\w*|lower|decreas\w*|trim|spend less|save)\b/;
const positiveScenario = /\b(?:increase|raise|spend more|double|grow|growth)\b/;
const cancel = /\b(?:cancel|drop|stop paying|remove)\b/;

const bankPrompts = [
  ["Spending breakdown", "Where did my money go?"],
  ["Cash flow", "How much came in and went out?"],
  ["Recurring payments", "What payments repeat?"],
  ["What-if scenario", "What if I cut spending by 20%?"],
];
const balancePrompts = [
  ["Reconciliation", "Does this balance sheet reconcile?"],
  ["Financial position", "Show me assets, liabilities, and equity."],
  ["Liquidity", "How strong is liquidity?"],
];

export function demoPrompts(documentType) {
  return documentType === "bank_statement" ? bankPrompts : balancePrompts;
}

function suggestions(entries) {
  return entries.map(([label, prompt, action_type = "query"]) => ({
    label,
    prompt,
    action_type,
  }));
}

function answer(text, blocks = [], next = [], limitations = []) {
  return {
    version: "2.0",
    text,
    blocks: blocks.length
      ? blocks
      : [{ type: "text", id: "demo-answer", markdown: text }],
    suggestions: suggestions(next),
    limitations,
    disclaimer: "",
    calculation_ids: [],
    source_refs: [],
  };
}

function unavailable(text, next, topic, reason) {
  return answer(
    text,
    reason
      ? [
          {
            type: "unavailable",
            id: "demo-unavailable",
            status: "unavailable",
            topic,
            reason,
            limitations: [],
          },
        ]
      : [],
    next,
  );
}

const exhibits = (section) => [
  ...section.charts.map((chart) => ({ type: "chart", id: chart.id, chart })),
  ...section.tables.map((table) => ({ type: "table", id: table.id, table })),
];

function metricAnswer(text, metrics, next) {
  return answer(
    text,
    metrics.length > 1
      ? [{ type: "metrics", id: "demo-metrics", title: null, items: metrics }]
      : [],
    next,
  );
}

function singleMetric(metric, explanation, next) {
  if (metric.status !== "available")
    return unavailable(explanation, next, metric.label, metric.reason);
  return {
    ...answer(explanation, [], next),
    source_refs: metric.source_refs,
    calculation_ids: [metric.calculation_id],
  };
}

function matchingCategories(question, rows) {
  return rows.filter(({ category }) => {
    const name = normalize(category);
    const words = question.match(/\p{L}+/gu) ?? [];
    return (
      (" " + question.replace(/[^\p{L} ]/gu, " ") + " ").includes(
        " " + name + " ",
      ) ||
      (name === "food and groceries" &&
        words.some((word) =>
          ["food", "grocery", "groceries"].includes(word),
        )) ||
      (name !== "other" && words.includes(name))
    );
  });
}

function topCategory(rows) {
  return rows.reduce(
    (top, row) =>
      !top || compareExact(row.amount, top.amount) > 0 ? row : top,
    null,
  );
}

function transactionExhibit(report, rows, title, id = "demo-transactions") {
  return {
    type: "transactions",
    id,
    title,
    currency: report.currency,
    total_count: rows.length,
    calculation_id: "bank.query_transactions.v1",
    items: rows.slice(0, 25).map((row) => ({
      date: row.date,
      description: row.description,
      amount: String(row.debit || row.credit),
      direction: row.debit ? "debit" : "credit",
      category: null,
      flags: [],
      source_ref: {
        document_id: row.document_id,
        sheet_name: null,
        source_rows: [row.source_row],
        field_paths: [],
      },
    })),
  };
}

function scenario(report, document, target, percent, type) {
  const recurring = type === "recurring_debits";
  const debit = report.metrics.find(({ id }) => id === "total_debit");
  const net = report.metrics.find(({ id }) => id === "net_cash_flow");
  const operation = recurring
    ? "cancel_recurring_debits_v1"
    : "reduce_debits_percent_v1";
  const calculationId = "bank.simulate_scenario.v2";
  const input = (key, metric, value = metric.value) => ({
    key,
    label: metric.label,
    unit: report.currency,
    value,
    calculation_id: metric.calculation_id,
    source_refs: metric.source_refs,
  });
  const block = {
    type: "scenario",
    id: "demo-scenario",
    title: recurring
      ? "Recurring payment scenario"
      : "Spending reduction scenario",
    description: "Estimate the effect over the recorded period.",
    scenario_id: type,
    operation,
    target_label: target.label,
    period: { start: document.period_start, end: document.period_end },
    assumptions: [
      "All other recorded cash flows stay fixed.",
      "This is a conditional estimate for the same period.",
    ],
    verified_inputs: [
      input("target_spend", target),
      input("current_total_debit", debit),
      input("current_net_cash_flow", net),
    ],
    parameters: recurring
      ? []
      : [
          {
            key: "reduce_percent",
            label: "Reduction",
            type: "number",
            unit: "percent",
            min: "0",
            max: "100",
            step: "0.01",
            default: percent,
            current_value: percent,
          },
        ],
    formulas: [],
    source_refs: [],
    results: [
      ["estimated_savings", "Estimated debit reduction"],
      ["projected_total_debit", "Projected total debits"],
      ["projected_net_cash_flow", "Projected net cash flow"],
    ].map(([key, label]) => ({
      key,
      label,
      unit: report.currency,
      calculation_id: calculationId,
    })),
  };
  const model = scenarioModel(block);
  if (!model) return null;
  const results = model.calculate(model.initial);
  return {
    ...block,
    results: block.results.map((entry) => ({
      ...entry,
      value: results[entry.key],
    })),
  };
}

function bankAnswer(sample, document, report, q, context, next) {
  const {
    cash_flow_trends: flow,
    spending_analysis: spending,
    recurring_payments: recurring,
    anomalies_and_duplicates: flags,
    projections_and_runway: outlook,
  } = report.sections;
  const categories = spending.tables.find(
    ({ id }) => id === "category_breakdown",
  );
  const rows = categories?.rows ?? [];
  const named = matchingCategories(q, rows);
  const top = topCategory(rows);
  const mentionedPrevious = matchingCategories(context.reply, rows);
  const previousScenario = context.scenario ?? context.question;
  const priorCategories = matchingCategories(context.question, rows);
  const topRequested =
    /\b(?:top|largest|biggest|most expensive) (?:spending )?categor/.test(q);
  const category = topRequested ? top : named[0];
  const recurringTable = recurring.tables[0];
  const percentMatch = [
    ...q.matchAll(
      /(?<![\w.,])((?:(?:minus|negative)\s+)?[+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:%|percent\b|per\s+cent\b)/g,
    ),
  ];
  const followScenario =
    percentMatch.length &&
    !reduction.test(q) &&
    followUp.test(q) &&
    reduction.test(previousScenario);
  const wantsReduction = reduction.test(q) || followScenario;
  if (
    wantsReduction ||
    cancel.test(q) ||
    (percentMatch.length && positiveScenario.test(q))
  ) {
    const sourcing = (row, value, label, table) => ({
      value: row[value],
      label,
      source_refs: row.source_refs ?? table.source_refs,
      calculation_id: table.calculation_id,
    });
    if (
      positiveScenario.test(q) ||
      /\b(?:income|credits|deposit|increase)\b/.test(q)
    )
      return unavailable(
        "I can model lower recorded debits or a canceled recurring payment. Changes to income or deposits are outside this sample model.",
        next,
      );
    const isCancel = cancel.test(q);
    if (isCancel && (percentMatch.length || wantsReduction))
      return unavailable(
        "Try one change at a time: a percentage reduction or cancellation of a named recurring payment.",
        next,
      );
    let target;
    let type;
    let percent;
    if (isCancel) {
      const matches = (recurringTable?.rows ?? []).filter(({ description }) => {
        const name = normalize(description).replace(/^synthetic /, "");
        return (
          q.includes(name) ||
          (name.includes("streaming") && /\bstreaming\b/.test(q))
        );
      });
      if (matches.length !== 1)
        return unavailable(
          "Which recurring payment should I model? Ask to see recurring payments, then name one shown in the sample.",
          next,
        );
      target = sourcing(
        matches[0],
        "total_amount",
        matches[0].description,
        recurringTable,
      );
      type = "recurring_debits";
    } else {
      if (percentMatch.length !== 1 || !scenarioPercent(percentMatch[0][1]))
        return unavailable(
          "How much should I reduce the debits by? Enter one percentage from 0 to 100, with up to two decimal places.",
          next,
        );
      percent = percentMatch[0][1];
      const inherited = followScenario
        ? (matchingCategories(previousScenario, rows)[0] ??
          (/\b(?:top|largest|biggest)\b/.test(previousScenario) ? top : null))
        : null;
      const referenced =
        followUp.test(q) && /\b(?:that|this|it)\b/.test(q)
          ? (priorCategories[0] ?? mentionedPrevious[0])
          : null;
      const selected = category ?? inherited ?? referenced;
      const all =
        /\b(?:all|overall|total)?\s*(?:my )?(?:spend(?:ing)?|debits?|expenses?|outflows?)\b/.test(
          q,
        ) && !/\b(?:on|for|in)\s+\p{L}|\bcategor\w*/u.test(q);
      if (
        named.length > 1 ||
        (!selected &&
          !all &&
          !(
            followScenario &&
            /\b(?:spending|debits?|expenses?)\b/.test(previousScenario)
          ))
      )
        return unavailable(
          `Which recorded debits should I reduce? Try all spending or ${rows.map(({ category }) => category).join(" or ") || "a category in the report"}.`,
          next,
        );
      target = selected
        ? sourcing(selected, "amount", selected.category, categories)
        : report.metrics.find(({ id }) => id === "total_debit");
      type = selected ? "category_debits" : "total_debits";
    }
    const block = scenario(report, document, target, percent, type);
    return block
      ? answer(
          isCancel
            ? `Here’s what canceling ${target.label} would change in this period.`
            : `Here’s what a ${percent}% reduction in ${type === "total_debits" ? "recorded debits" : target.label} would change.`,
          [block],
          [["Back to spending", "Show my spending categories"]],
        )
      : unavailable(
          "There aren’t enough verified inputs to calculate that scenario for this sample.",
          next,
        );
  }

  const contextSpending = /\b(?:spend\w*|categor\w*|money go|merchant)\b/.test(
    context.question,
  );
  const wantsDetails =
    /\b(?:why|transactions?|entries|what makes?|break it down)\b/.test(q);
  const contextualCategory =
    wantsDetails &&
    followUp.test(q) &&
    (priorCategories[0] ??
      mentionedPrevious[0] ??
      (contextSpending ? top : null));
  if (named.length > 1 && !/\b(?:show|breakdown|categories)\b/.test(q))
    return unavailable(
      "I can show one category in detail or display the full spending breakdown. Which would you like?",
      next,
    );
  if ((category && !topRequested) || contextualCategory) {
    const selected = category ?? contextualCategory;
    const ledger = demoLedger(sample);
    const sourceRows = new Set(
      selected.source_refs?.flatMap(({ source_rows }) => source_rows),
    );
    const entries = ledger.filter(({ source_row }) =>
      sourceRows.has(source_row),
    );
    return {
      ...answer(
        `${selected.category} accounts for ${formatExact(selected.amount, report.currency)} across ${selected.transaction_count} recorded debits (${formatExact(selected.percentage, "percent")} of categorized spending).`,
        entries.length
          ? [
              transactionExhibit(
                report,
                entries,
                `${selected.category} transactions`,
              ),
            ]
          : [],
        [
          [
            "Model a reduction",
            `What if I reduce ${selected.category} by 15%?`,
            "scenario",
          ],
          ["All categories", "Show all spending categories"],
        ],
      ),
      source_refs: selected.source_refs ?? categories.source_refs,
      calculation_ids: [categories.calculation_id],
    };
  }
  if (/\b(?:repeat\w*|recurr\w*|subscriptions?|regular payments?)\b/.test(q))
    return answer(
      recurringTable?.rows.length
        ? "These are the repeating payment patterns found in this statement."
        : "This statement did not establish a recurring payment pattern.",
      exhibits(recurring),
      next,
    );
  if (/\b(?:unusual|anomal\w*|duplicat\w*|double charg\w*|flag\w*)\b/.test(q))
    return answer(
      "These are entries worth reviewing. A flag alone does not establish an error.",
      [...exhibits(flags), ...insights(report)],
      next,
    );
  if (
    /\b(?:projection|projected|forecast\w*|outlook|runway|next month)\b/.test(q)
  ) {
    if (outlook.status === "unavailable")
      return unavailable(
        "This sample cannot support a balance outlook.",
        next,
        "Balance outlook",
        outlook.reason,
      );
    return answer(
      "The balance outlook is conditional on the recorded cash-flow pattern continuing.",
      [
        ...exhibits(outlook),
        {
          type: "metrics",
          id: "runway-metrics",
          title: null,
          items: outlook.metrics,
        },
      ],
      next,
    );
  }
  if (/\b(?:merchant\w*|seller\w*|retailer\w*)\b/.test(q))
    return answer(
      "Here are the merchants ranked by recorded debits.",
      exhibits({
        charts: [],
        tables: spending.tables.filter(
          ({ id }) => id === "merchant_concentration",
        ),
      }),
      next,
    );
  if (
    topRequested ||
    /\b(?:categories|categorize|breakdown|break down|where did.*money go|what did.*spend on|spend.*most|biggest expenses)\b/.test(
      q,
    )
  )
    return answer(
      top
        ? `The largest spending category was ${top.category} at ${formatExact(top.amount, report.currency)} (${formatExact(top.percentage, "percent")} of categorized debits).`
        : "This sample has no categorized debits.",
      exhibits(spending),
      top
        ? [
            [
              `See ${top.category} entries`,
              `Show transactions for ${top.category}`,
              "drilldown",
            ],
            ...next.slice(1, 3),
          ]
        : next,
    );
  if (
    !category &&
    /\b(?:spend\w*|spent|expenses?)\b.*\b(?:on|for)\b/.test(q) &&
    !/\b(?:period|statement|sample|document|month|quarter|much|all)\b.*$/.test(
      q.split(/\b(?:on|for)\b/).at(-1),
    )
  ) {
    return unavailable(
      "I couldn’t identify that spending category in this sample. Ask for the spending breakdown to see the recorded categories.",
      next,
    );
  }
  if (
    /\b(?:last|this|previous) month\b/.test(q) &&
    !/\b(?:statement|sample)\b/.test(q)
  ) {
    return unavailable(
      "This sample has a fixed reporting period. Ask for monthly cash flow to see the months it actually covers.",
      next,
    );
  }
  if (/\b(?:month\w*|trend\w*|over time)\b/.test(q))
    return answer(
      "This is how recorded credits, debits, and net flow changed across the observed months.",
      exhibits(flow),
      next,
      flow.limitations,
    );
  if (/\b(?:transactions?|ledger|entries|purchases)\b/.test(q)) {
    const ledger = demoLedger(sample);
    return answer(
      "Here are the recorded transactions in this document.",
      [transactionExhibit(report, ledger, "Statement transactions")],
      next,
    );
  }
  const indicators = [
    [
      /\b(?:credits?|deposits?|inflows?|income|money (?:came )?in|receiv\w*|money (?:did i )?get|paid in)\b/,
      "total_credit",
      "Recorded credits",
    ],
    [
      /\b(?:debits?|spend\w*|spent|withdrawals?|outflows?|expenses?|money (?:went )?out|paid out)\b/,
      "total_debit",
      "Recorded debits",
    ],
    [
      /\b(?:net cash flow|cash flow|difference|cashflow)\b/,
      "net_cash_flow",
      "Net cash flow",
    ],
    [
      /\b(?:closing balance|ending balance|end balance|balance|left over|left at the end)\b/,
      "closing_balance",
      "Closing balance",
    ],
    [/\b(?:savings rate)\b/, "savings_rate", "Savings rate"],
  ];
  const requested = indicators.filter(([pattern]) => pattern.test(q));
  if (!requested.length && /^why\b/.test(q)) {
    const previous = indicators.filter(([pattern]) =>
      pattern.test(context.question),
    );
    if (previous.length === 1 && previous[0][1] === "net_cash_flow") {
      const values = report.metrics.filter(({ id }) =>
        ["total_credit", "total_debit"].includes(id),
      );
      return metricAnswer(
        "Net cash flow is recorded credits minus recorded debits for this statement.",
        values,
        next,
      );
    }
  }
  if (requested.length === 1) {
    const [, id, label] = requested[0];
    const metric = report.metrics.find((entry) => entry.id === id);
    return singleMetric(
      metric,
      metric.value === null
        ? `The statement cannot establish a ${label.toLowerCase()}.`
        : `${label} ${id === "net_cash_flow" || id === "closing_balance" ? "was" : "totaled"} ${formatExact(metric.value, metric.unit)} for this statement.`,
      next,
    );
  }
  if (
    requested.length ||
    /\b(?:overview|summary|summariz\w*|highlights?)\b/.test(q)
  ) {
    const ids = requested.map(([, id]) => id);
    return metricAnswer(
      "Here’s the cash activity recorded on this statement.",
      report.metrics.filter((entry) =>
        ids.length ? ids.includes(entry.id) : entry.status === "available",
      ),
      next,
    );
  }
}

function insights(report) {
  return [
    ...(report.findings.length
      ? [{ type: "findings", id: "demo-findings", items: report.findings }]
      : []),
    ...(report.recommendations.length
      ? [
          {
            type: "recommendations",
            id: "demo-recommendations",
            items: report.recommendations,
          },
        ]
      : []),
  ];
}

function balanceAnswer(report, q, context, next) {
  const {
    position_and_reconciliation: position,
    asset_liability_composition: structure,
    liquidity_and_leverage: liquidity,
  } = report.sections;
  const difference = report.metrics.find(
    ({ id }) => id === "balance_difference",
  );
  let topic = q;
  if (
    followUp.test(q) &&
    /\b(?:why|explain|how so)\b/.test(q) &&
    !/\b(?:ratio|working capital|reconcil\w*|balanced|assets|liabilit\w*|equity)\b/.test(
      q,
    )
  )
    topic = context.question;
  if (
    /\b(?:reconcil\w*|balanced|balance difference|balance check|tie out|assets equal|add up)\b/.test(
      topic,
    ) ||
    /^does (it|this) balance\b/.test(topic)
  ) {
    if (position.reconciled === null)
      return unavailable(
        "I couldn’t establish reconciliation for this sample.",
        next,
        "Reconciliation",
        position.reason,
      );
    return answer(
      position.reconciled
        ? "This sample reconciles. Reported assets equal liabilities plus equity."
        : `This sample does not reconcile. Reported assets differ from liabilities plus equity by ${formatExact(difference.value, difference.unit)}.`,
      exhibits(position),
      next,
    );
  }
  const indicators = [
    [
      /\bworking capital\b/,
      "working_capital",
      "Working capital is current assets less current liabilities.",
    ],
    [
      /\bcurrent ratio\b/,
      "current_ratio",
      "The current ratio compares current assets with current liabilities.",
    ],
    [
      /\b(?:debt to equity|leverage)\b/,
      "debt_to_equity",
      "This ratio compares recorded debt with reported equity.",
    ],
  ];
  const requested = indicators.filter(([pattern]) => pattern.test(topic));
  if (requested.length === 1) {
    const [, id, basis] = requested[0];
    const metric = report.metrics.find((entry) => entry.id === id);
    return singleMetric(
      metric,
      metric.value === null
        ? "This sample does not support that calculation."
        : `The reported ${metric.label.toLowerCase()} is ${formatExact(metric.value, metric.unit)}. ${basis}`,
      next,
    );
  }
  if (
    requested.length ||
    /\b(?:liquid\w*|short term obligations?)\b/.test(topic)
  ) {
    if (liquidity.status === "unavailable")
      return unavailable(
        "I can show the reconciliation diagnostic for this sample.",
        next,
        "Liquidity and leverage",
        liquidity.reason,
      );
    return metricAnswer(
      "These figures describe short-term liquidity and leverage for the reporting date.",
      liquidity.metrics,
      next,
    );
  }
  if (
    /\b(?:assets?|liabilit\w*|equity|financial position|structure|balance sheet|overview|summary|summariz\w*)\b/.test(
      topic,
    )
  ) {
    const matches = position.tables[0]?.rows.filter(
      ({ section }) =>
        section !== "Balance Difference" &&
        normalize(section)
          .replace("total ", "")
          .split(/\s+/)
          .every((name) => q.includes(name)),
    );
    if (
      matches?.length === 1 &&
      !/\b(?:structure|composition|breakdown|break down|classified)\b/.test(q)
    ) {
      const item = matches[0];
      return {
        ...answer(
          `${item.section} were reported at ${formatExact(item.amount, report.currency)}.`,
          [],
          next,
        ),
        source_refs: item.source_refs ?? [],
      };
    }
    return answer(
      "Here is the reported financial position at the sample’s reporting date.",
      [...exhibits(position), ...exhibits(structure)],
      next,
      structure.limitations,
    );
  }
}

export function buildDemoAnswer(
  sample,
  document,
  report,
  message,
  history = [],
) {
  const q = normalize(message);
  const prompts = demoPrompts(report.document_type);
  const latest = normalize(history.at(-1)?.content ?? "");
  const previousScenario = latest.startsWith("heres what a ")
    ? history.findLast(
        ({ role, content }) =>
          role === "user" && reduction.test(normalize(content)),
      )?.content
    : null;
  const context = {
    question: normalize(history.at(-2)?.content ?? ""),
    reply: latest,
    scenario: previousScenario ? normalize(previousScenario) : null,
  };
  if (greeting.test(q))
    return answer(
      `Hi! Ask me about this sample ${report.document_type === "bank_statement" ? "statement’s cash flow or spending" : "balance sheet’s financial position or reconciliation"}.`,
      [],
      prompts,
    );
  if (gratitude.test(q))
    return answer(
      "You’re welcome. I’m here if you want to explore another part of this document.",
      [],
      prompts.slice(0, 2),
    );
  if (
    /\b(?:credit scores?|stock prices?|crypto\w*|tax rules?|exchange rates?)\b/.test(
      q,
    )
  )
    return unavailable(
      "That information isn’t in this sample document. I can help with the figures it actually records.",
      prompts,
    );
  if (
    /\b(?:recommend\w*|findings|what should i review|what stands out)\b/.test(q)
  )
    return answer(
      "These are the items the sample report highlights for review.",
      insights(report),
      prompts,
    );
  const result =
    report.document_type === "bank_statement"
      ? bankAnswer(sample, document, report, q, context, prompts)
      : balanceAnswer(report, q, context, prompts);
  return (
    result ??
    unavailable(
      report.document_type === "bank_statement"
        ? "I couldn’t match that to the sample statement. Try asking about a recorded amount, spending category, or recurring payment."
        : "I couldn’t match that to the sample balance sheet. I can explain its reported assets, liabilities, equity, liquidity, or reconciliation.",
      prompts,
    )
  );
}
