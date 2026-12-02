"""Render financial figures with their server-owned units, labels, and periods."""

from decimal import Decimal, InvalidOperation

from app.ai.claim_guard import LABELS
from app.ai.tools import ToolResult

REPORT_TOOLS = {
    "bank_category_transactions",
    "bank_monthly_cash_flow",
    "bank_compare_months",
    "bank_projections",
    "bank_query_transactions",
    "bank_simulate_scenario",
    "financial_calculator",
    "workspace_full_audit",
}

_MONEY_METRICS = {
    "total_credit": "Total credits",
    "total_debit": "Total debits",
    "net_cash_flow": "Net cash flow",
    "closing_balance": "Closing balance",
}

_SCENARIO_METRICS = {
    "estimated_savings": "Estimated savings",
    "current_total_debit": "Current total debits",
    "projected_total_debit": "Projected total debits",
    "current_net_cash_flow": "Current net cash flow",
    "projected_net_cash_flow": "Projected net cash flow",
}


def _number(value: object, unit: str = "") -> str:
    try:
        number = Decimal(str(value))
    except InvalidOperation:
        return "Unavailable"
    if not number.is_finite():
        return "Unavailable"
    text = format(number, "f")
    if unit == "percent":
        return f"{text}%"
    return f"{unit} {text}" if unit and unit not in {"count", "ratio"} else text


def _metrics(report: dict, labels: dict[str, str], unit: str) -> list[str]:
    return [
        f"{label}: {_number(report.get(key), unit)}." for key, label in labels.items()
    ]


def render_report(result: ToolResult) -> str:
    """Use values produced by the tool, with each value bound to its meaning."""
    report = result.report or {}
    unit = result.unit
    if result.name == "bank_query_transactions":
        count = report["match_count"]
        transactions = report["transactions"]
        filters = report.get("filters", {})
        applied_filters = [
            f"{key.replace('_', ' ')}: {value}"
            for key, value in filters.items()
            if value is not None and value != ""
        ]
        lines = (
            [f"Search filters: {', '.join(applied_filters)}."]
            if applied_filters
            else []
        )
        if not count:
            lines.append("No matching transactions were found for these filters.")
            return "\n".join(lines)
        lines.extend(
            [
                f"Matching transactions: {count}.",
                f"Total matching amount: {_number(result.value, unit)}.",
            ]
        )
        if count > len(transactions):
            lines.append(
                f"Showing {len(transactions)} of {count} matching transactions."
            )
        for row in transactions:
            description = " ".join(row["description"].split())
            lines.append(
                f"- {row['date']} · {description} · {row['direction']}: "
                f"{_number(row['amount'], unit)}"
            )
        return "\n".join(lines)

    if result.name == "financial_calculator":
        return (
            f"Arithmetic result for `{report['expression']}`: {_number(result.value, unit)}. "
            "This calculation uses the inputs in the expression."
        )

    if result.name == "bank_projections":
        lines = [
            f"Projected balance for {row['month']}: "
            f"{_number(row['expected_balance'], unit)}."
            for row in report["points"]
        ]
        runway = report["runway"]
        if runway["status"] == "available":
            lines.append(f"Estimated cash runway: {_number(runway['value'])} months.")
        else:
            lines.append("Estimated cash runway is unavailable.")
        return "\n".join(lines)

    if result.name == "bank_compare_months":
        lines = []
        for month in (report["month_a"], report["month_b"]):
            lines.append(f"**{month['month']}**")
            labels = {k: v for k, v in _MONEY_METRICS.items() if k != "closing_balance"}
            lines.extend(_metrics(month, labels, unit))
        lines.extend(
            _metrics(
                report,
                {
                    "credit_difference": "Change in credits",
                    "debit_difference": "Change in debits",
                    "net_cash_flow_difference": "Change in net cash flow",
                },
                unit,
            )
        )
        return "\n".join(lines)

    if result.name == "workspace_full_audit":
        if "kpis" not in report:
            return "\n".join(
                [
                    *_metrics(
                        report,
                        {
                            "working_capital": "Working capital",
                            "balance_difference": "Balance difference",
                        },
                        unit,
                    ),
                    f"Current ratio: {_number(report.get('current_ratio'))}.",
                ]
            )
        kpis = report["kpis"]
        lines = _metrics(kpis, _MONEY_METRICS, unit)
        if kpis.get("savings_rate_percent") is not None:
            lines.append(
                f"Savings rate: {_number(kpis['savings_rate_percent'], 'percent')}."
            )
        for row in report["spending_categories"]:
            lines.append(
                f"Debit outflow for {row['category']}: {_number(row['amount'], unit)} "
                f"({_number(row['percentage'], 'percent')} of categorized spending)."
            )
        lines.extend(
            _metrics(
                report,
                {
                    "duplicates_count": "Potential duplicate groups",
                    "recurring_streams_count": "Recurring streams",
                    "unusual_count": "Flagged transactions",
                },
                "count",
            )
        )
        for row in report["duplicate_groups"]:
            lines.append(
                f"Potential duplicate on {row['period']}: "
                f"{row['direction']} of {_number(row['amount'], unit)}."
            )
        for row in report["recurring_streams"]:
            lines.append(
                f"Recurring stream ({row['cadence']}): "
                f"{_number(row['total_amount'], unit)} across "
                f"{_number(row['occurrence_count'])} transactions."
            )
        for row in report["unusual_transactions"]:
            lines.append(f"Flagged transaction amount: {_number(row['amount'], unit)}.")
        projections = report["projections"]
        if projections["status"] == "available":
            lines.extend(
                f"Projected balance for {row['month']}: {_number(row['expected_balance'], unit)}."
                for row in projections["projected_balances"]
            )
            runway = projections.get("cash_runway") or {}
            if runway.get("status") == "available":
                lines.append(
                    f"Estimated cash runway: {_number(runway['value'])} months."
                )
        return "\n".join(lines)

    if result.name == "bank_simulate_scenario":
        lines = ["Scenario simulation"]
        if report.get("cancel_keyword"):
            lines.append(
                f"Assumption: remove debits matching {report['cancel_keyword']}."
            )
        if report.get("reduce_category"):
            lines.append(
                f"Assumption: reduce {report['reduce_category']} spending by "
                f"{_number(report['reduce_percent'], 'percent')}."
            )
        return "\n".join([*lines, *_metrics(report, _SCENARIO_METRICS, unit)])

    if result.name == "bank_category_transactions":
        return (
            "\n".join(
                f"Debit outflow for {row['category']}: {_number(row['amount'], unit)}. "
                f"Share of categorized spending: {_number(row['percentage'], 'percent')}."
                for row in report["categories"]
            )
            or "No matching spending categories were found."
        )

    label = LABELS.get(result.name, "Calculated result")
    return f"{label}: {_number(result.value, unit)}."
