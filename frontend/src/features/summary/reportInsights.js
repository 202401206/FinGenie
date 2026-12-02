import { formatDate } from "../../utils/formatters.js";

const categoryLabels = {
  food: "Food",
  housing: "Housing",
  transport: "Transport",
  shopping: "Shopping",
  utilities: "Utilities",
  education: "Education",
  entertainment: "Entertainment",
  cash_withdrawal: "Cash withdrawals",
  transfers: "Transfers",
  other: "Other or unclassified",
};

export function formatReportMoney(amount, currency, compact = false) {
  if (!Number.isFinite(amount)) return "—";
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const options = /^[A-Z]{3}$/.test(currency ?? "")
    ? {
        style: "currency",
        currency,
        currencyDisplay: currency === "INR" ? "narrowSymbol" : "code",
      }
    : { maximumFractionDigits: 2 };
  return new Intl.NumberFormat(locale, {
    ...options,
    minimumFractionDigits: 0,
    ...(compact ? { notation: "compact", maximumFractionDigits: 2 } : {}),
  }).format(amount);
}

const ratioFormat = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 4,
});
const percentFormat = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function formatReportRatio(value) {
  return `${ratioFormat.format(value)}×`;
}

export function isAvailable(metric) {
  return metric?.status === "available" && Number.isFinite(metric.value);
}

function getSeries(data, chartKey, seriesKey) {
  const chart = data.charts?.find(
    (item) =>
      item.key === chartKey &&
      item.status === "available" &&
      item.unit === data.analysis.currency,
  );
  return chart?.series.find((series) => series.key === seriesKey)?.points ?? [];
}

function closeEnough(left, right) {
  return (
    Math.abs(left - right) <=
    Number.EPSILON * Math.max(Math.abs(left), Math.abs(right)) * 16
  );
}

function getMonthlyTrend(data, money) {
  const { period_start: start, period_end: end } = data.metadata ?? {};
  if (!start || !end) return null;
  const months = getSeries(data, "monthly_flows", "net_flow")
    .filter(
      ({ label, value }) =>
        /^\d{4}-(0[1-9]|1[0-2])$/.test(label) && Number.isFinite(value),
    )
    .map((point) => {
      const [year, month] = point.label.split("-").map(Number);
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      return {
        ...point,
        index: year * 12 + month,
        complete:
          start <= `${point.label}-01` && end >= `${point.label}-${lastDay}`,
      };
    })
    .filter((point) => point.complete)
    .sort((a, b) => a.index - b.index);
  // Use the latest three consecutive, fully covered months with observed values.
  for (let i = months.length - 1; i >= 2; i -= 1) {
    const points = months.slice(i - 2, i + 1);
    const [first, middle, last] = points;
    if (middle.index - first.index !== 1 || last.index - middle.index !== 1)
      continue;
    const direction =
      first.value === last.value
        ? "The first and last months had the same net flow."
        : `Net flow ended ${last.value > first.value ? "higher" : "lower"} than it began.`;
    const pattern =
      first.value < middle.value && middle.value < last.value
        ? "Net flow rose in each month."
        : first.value > middle.value && middle.value > last.value
          ? "Net flow fell in each month."
          : direction;
    return {
      key: "trend",
      title: "Monthly cash flow",
      text: pattern,
      groups: [
        {
          rows: points.map((point) => ({
            label: formatDate(`${point.label}-01`).slice(3),
            value: money(point.value),
          })),
        },
      ],
      sources: points,
      method:
        "Compares the dashboard’s monthly net flow (credits minus debits) for the latest three consecutive, fully covered months with observed values. Missing months are excluded.",
    };
  }
  return null;
}

function bankInsights(data, getMetric, money) {
  const currency = data.analysis.currency;
  const deposits = getMetric("total_credit");
  const withdrawals = getMetric("total_debit");
  const flow = getMetric("net_cash_flow");
  const opening = getMetric("opening_balance");
  const closing = getMetric("closing_balance");
  const average = getMetric("average_balance");
  const insights = [];

  if (
    deposits &&
    withdrawals &&
    deposits.value >= 0 &&
    withdrawals.value >= 0
  ) {
    const ratio = deposits.value / withdrawals.value;
    const comparison =
      withdrawals.value === 0
        ? " The statement recorded no withdrawals."
        : Number.isFinite(ratio) && (ratio === 0 || ratio >= 0.0001)
          ? ` Deposits were ${formatReportRatio(ratio)} withdrawals.`
          : "";
    const net = flow ? ` Net cash flow was ${money(flow.value)}.` : "";
    insights.push({
      key: "movement",
      title: "Deposits and withdrawals",
      text: `The statement recorded ${money(deposits.value)} in deposits and ${money(withdrawals.value)} in withdrawals.${comparison}${net}`,
      sources: [deposits, withdrawals, flow].filter(Boolean),
      method:
        "Uses the statement credit, debit and net flow totals. Deposit coverage divides credits by debits when debits are positive. Account movements can include transfers, refunds and borrowings.",
    });
  }

  if (opening || closing || average) {
    let endComparison = "";
    if (opening && closing) {
      const direction =
        closing.value === opening.value
          ? "matched"
          : closing.value > opening.value
            ? "was above"
            : "was below";
      endComparison = `The closing balance ${direction} the opening balance.`;
    } else if (closing) {
      endComparison =
        closing.value < 0
          ? "The account closed with a negative balance."
          : "Closing balance is the statement’s end position.";
    } else if (opening) {
      endComparison = "Opening balance is the statement’s starting position.";
    }
    const averageComparison =
      average && closing
        ? `The daily average ${average.value === closing.value ? "matched" : average.value > closing.value ? "was above" : "was below"} the closing balance.`
        : average
          ? "The daily average weights each verified balance by the days it applied."
          : "";
    const balances = [
      ["Opening", opening],
      ["Closing", closing],
      ["Daily average", average],
    ].filter(([, metric]) => metric);
    insights.push({
      key: "balances",
      title: "Balance through the period",
      text: [endComparison, averageComparison].filter(Boolean).join(" "),
      groups: [
        {
          rows: balances.map(([label, metric]) => ({
            label,
            value: money(metric.value),
          })),
        },
      ],
      sources: balances.map(([, metric]) => metric),
      method:
        "Opening and closing balances are the statement endpoints. The dashboard’s daily average uses verified end-of-day balances across the inclusive statement period, carrying balances forward between transactions.",
    });
  }

  const categories = getSeries(data, "debit_categories", "debit")
    .filter(
      ({ label, value }) =>
        typeof label === "string" && Number.isFinite(value) && value > 0,
    )
    .sort((a, b) => b.value - a.value);
  if (categories.length) {
    const total = withdrawals?.value;
    const categoryTotal = categories.reduce(
      (sum, point) => sum + point.value,
      0,
    );
    const canCompare = total > 0 && closeEnough(categoryTotal, total);
    const largest = categories[0];
    const name = (label) =>
      Object.hasOwn(categoryLabels, label) ? categoryLabels[label] : label;
    const concentration = canCompare
      ? ` That represents ${percentFormat.format(largest.value / total)} of recorded withdrawals.`
      : "";
    const tied = categories[1]?.value === largest.value;
    insights.push({
      key: "categories",
      title: "Spending concentration",
      text: `${name(largest.label)} ${tied ? "was tied for the largest category" : "was the largest category"} at ${money(largest.value)}.${concentration}`,
      note: "Approximate categories inferred from transaction descriptions. Withdrawals can include transfers and cash movements.",
      groups: [
        {
          rows: categories.map((point) => ({
            label: name(point.label),
            value: money(point.value),
            share: canCompare ? point.value / total : undefined,
          })),
        },
      ],
      sources: [...categories, ...(canCompare ? [withdrawals] : [])],
      method:
        "Uses the dashboard’s keyword-based debit categories. A share is the category amount divided by total recorded withdrawals and is shown when the category breakdown reconciles to that total.",
    });
  }

  const ranks = [
    {
      label: "Largest inflows",
      direction: "inflow",
      movement: "deposits",
      entries: data.largest_inflows ?? [],
      total: deposits,
    },
    {
      label: "Largest outflows",
      direction: "outflow",
      movement: "withdrawals",
      entries: data.largest_outflows ?? [],
      total: withdrawals,
    },
  ]
    .map((group) => ({
      ...group,
      entries: group.entries.filter(
        (entry) =>
          entry.unit === currency &&
          Number.isFinite(entry.amount) &&
          entry.amount > 0,
      ),
    }))
    .filter(({ entries }) => entries.length > 0);
  if (ranks.length) {
    const concentration = ranks
      .map(({ direction, movement, entries, total }) =>
        total?.value >= entries[0].amount
          ? `The largest ${direction} accounted for ${percentFormat.format(entries[0].amount / total.value)} of ${movement}.`
          : "",
      )
      .filter(Boolean)
      .join(" ");
    insights.push({
      key: "transactions",
      title: "Major inflows and outflows",
      text:
        concentration ||
        "The largest recorded transactions are listed by amount.",
      groups: ranks.map(({ label, entries }) => ({
        label,
        rows: entries.map((entry) => ({
          label: entry.description || "Transaction",
          detail: formatDate(entry.date),
          value: money(entry.amount),
        })),
      })),
      sources: ranks.flatMap(({ entries, total }) => [
        ...entries,
        ...(total ? [total] : []),
      ]),
      method:
        "Uses the API’s ranked positive credits and debits. The largest entry’s share is measured against the corresponding statement total.",
    });
  }

  const trend = getMonthlyTrend(data, money);
  if (trend) insights.push(trend);
  return {
    items: insights,
    note:
      !trend && insights.length
        ? "Monthly trend requires three consecutive, fully covered months with reported net flow."
        : null,
  };
}

function balanceInsights(data, getMetric, money) {
  const workingCapital = getMetric("working_capital");
  const currentRatio = getMetric("current_ratio", "ratio");
  const debtToEquity = getMetric("debt_to_equity", "ratio");
  const difference = getMetric("balance_difference");
  const totals = getSeries(data, "reported_totals", "reported");
  const components = getSeries(data, "balance_components", "components");
  const point = (points, label) =>
    points.find((item) => item.label === label && Number.isFinite(item.value));
  const assets = point(totals, "assets");
  const equity = point(totals, "equity");
  const currentAssets = point(components, "assets_current");
  const otherAssets = point(components, "assets_non_current");
  const insights = [];

  if (workingCapital || currentRatio) {
    const liquidity = currentRatio
      ? `The current ratio was ${formatReportRatio(currentRatio.value)}.`
      : "";
    const coverage = workingCapital
      ? `Working capital was ${money(workingCapital.value)}. ${
          workingCapital.value > 0
            ? "Current assets exceeded current liabilities."
            : workingCapital.value < 0
              ? "Current liabilities exceeded current assets."
              : "Current assets matched current liabilities."
        }`
      : "";
    insights.push({
      key: "liquidity",
      title: "Short-term liquidity",
      text: [liquidity, coverage].filter(Boolean).join(" "),
      sources: [workingCapital, currentRatio].filter(Boolean),
      method:
        "The dashboard divides current assets by current liabilities for the current ratio and subtracts current liabilities from current assets for working capital.",
    });
  }

  if (debtToEquity) {
    insights.push({
      key: "leverage",
      title: "Borrowings and equity",
      text: `Debt-to-equity was ${formatReportRatio(debtToEquity.value)}.${
        equity?.value < 0
          ? " Reported equity was negative, which limits how the ratio can be interpreted."
          : equity?.value > 0 && debtToEquity.value >= 0
            ? ` Classified borrowings were ${percentFormat.format(debtToEquity.value)} of reported equity.`
            : ""
      }`,
      sources: [debtToEquity, equity].filter(Boolean),
      method:
        "The dashboard divides classified short- and long-term borrowings by reported equity. The numerator covers borrowings only.",
    });
  }

  if (assets?.value > 0 && currentAssets && otherAssets) {
    const canCompare =
      currentAssets.value >= 0 &&
      otherAssets.value >= 0 &&
      closeEnough(currentAssets.value + otherAssets.value, assets.value);
    insights.push({
      key: "composition",
      title: "Asset composition",
      text: canCompare
        ? `Current assets accounted for ${percentFormat.format(currentAssets.value / assets.value)} of ${money(assets.value)} in reported assets. Non-current assets accounted for ${percentFormat.format(otherAssets.value / assets.value)}.`
        : `Reported assets were ${money(assets.value)}. The available components are shown below.`,
      groups: [
        {
          rows: [
            {
              label: "Current assets",
              value: money(currentAssets.value),
              share: canCompare
                ? currentAssets.value / assets.value
                : undefined,
            },
            {
              label: "Non-current assets",
              value: money(otherAssets.value),
              share: canCompare ? otherAssets.value / assets.value : undefined,
            },
          ],
        },
      ],
      sources: [assets, currentAssets, otherAssets],
      method:
        "Compares the dashboard’s classified current and non-current assets with reported total assets. All amounts are already in base currency.",
    });
  }

  if (difference && difference.value === 0) {
    insights.push({
      key: "reconciliation",
      title: "Balance sheet reconciliation",
      text: "Reported assets matched liabilities plus equity. The reconciliation difference was zero.",
      sources: [difference],
      method:
        "Uses the dashboard’s balance difference, calculated as reported assets minus reported liabilities and equity.",
    });
  }
  return { items: insights };
}

export function buildReportInsights(data) {
  const { analysis } = data;
  if (
    analysis.reliability !== "valid" ||
    !/^[A-Z]{3}$/.test(analysis.currency ?? "")
  ) {
    return {
      items: [],
      note: "Financial interpretations require reliable analysis and a confirmed currency.",
    };
  }

  const getMetric = (key, unit = analysis.currency) =>
    analysis.metrics.find(
      (metric) =>
        metric.key === key && metric.unit === unit && isAvailable(metric),
    );
  const money = (value) => formatReportMoney(value, analysis.currency);
  return data.document_type === "balance_sheet"
    ? balanceInsights(data, getMetric, money)
    : bankInsights(data, getMetric, money);
}

export function formatShare(share) {
  return percentFormat.format(share);
}
