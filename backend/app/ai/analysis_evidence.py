"""Adapt the bank analysis reports into scoped facts from one saved document."""

import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

MONTHLY = "bank.monthly_cash_flow.v1"
DUPLICATES = "bank.duplicate_transactions.v1"
RECURRING = "bank.recurring_transactions.v1"
SPENDING = "bank.spending_categories.v1"
UNUSUAL = "bank.unusual_transactions.v1"

_CATEGORIES = {
    "Food and Groceries",
    "Shopping",
    "Travel and Transport",
    "Bills and Utilities",
    "Healthcare",
    "Entertainment",
    "Other",
}
_TOP_LEVEL = {
    MONTHLY: (),
    DUPLICATES: (
        ("duplicate_groups_count", "Potential duplicate groups", "count"),
        (
            "duplicate_transactions_count",
            "Transactions in potential duplicate groups",
            "count",
        ),
    ),
    RECURRING: (
        ("recurring_streams_count", "Recurring streams detected", "count"),
        ("recurring_transactions_count", "Transactions in recurring streams", "count"),
    ),
    SPENDING: (("total_spending", "Total categorized debit outflow", "money"),),
    UNUSUAL: (
        ("unusual_transactions_count", "Transactions flagged for review", "count"),
    ),
}


@dataclass(frozen=True)
class AnalysisSourceRef:
    document_id: str
    sheet_name: str | None
    source_rows: tuple[int, ...]
    field_paths: tuple[str, ...]


@dataclass(frozen=True)
class AnalysisFact:
    """A single verified value and the source rows for that value."""

    key: str
    label: str
    value: str
    unit: str
    source_refs: tuple[AnalysisSourceRef, ...]

    @property
    def line(self) -> str:
        if self.unit == "percent":
            display = self.value + "%"
        elif self.unit in ("count", "date"):
            display = self.value
        else:
            display = f"{self.unit} {self.value}"
        return f"{self.label}: {display}."


@dataclass(frozen=True)
class AnalysisEvidence:
    """Facts for a single report invocation on one verified document."""

    calculation_id: str
    document_id: str
    period_start: str
    period_end: str
    facts: tuple[AnalysisFact, ...]

    def claim(self, fact: AnalysisFact) -> dict[str, str]:
        """Return the exact fields used by structured verification."""
        return {
            "calculation_id": self.calculation_id,
            "document_id": self.document_id,
            "period_start": self.period_start,
            "period_end": self.period_end,
            "key": fact.key,
            "value": fact.value,
            "unit": fact.unit,
        }


def _iso_date(value: object) -> str | None:
    if type(value) is date:
        return value.isoformat()
    if not isinstance(value, str):
        return None
    try:
        canonical = date.fromisoformat(value).isoformat()
    except ValueError:
        return None
    return canonical if canonical == value else None


def _month(value: object) -> str | None:
    if isinstance(value, str) and len(value) == 7 and _iso_date(value + "-01"):
        return value
    return None


def _records(report: dict[str, Any], field: str) -> Iterator[dict[str, Any]]:
    rows = report.get(field)
    if isinstance(rows, list):
        yield from (row for row in rows if isinstance(row, dict))


def _source_refs(
    row: dict[str, Any], document_id: str
) -> tuple[AnalysisSourceRef, ...] | None:
    refs = row.get("source_refs", [])
    if not isinstance(refs, list):
        return None
    validated = []
    for ref in refs:
        if not isinstance(ref, dict) or str(ref.get("document_id")) != document_id:
            return None
        rows, paths, sheet = (
            ref.get("source_rows"),
            ref.get("field_paths", []),
            ref.get("sheet_name"),
        )
        if (
            not isinstance(rows, list)
            or any(type(value) is not int or value < 1 for value in rows)
            or not isinstance(paths, list)
            or any(not isinstance(path, str) for path in paths)
            or (sheet is not None and not isinstance(sheet, str))
        ):
            return None
        validated.append(
            AnalysisSourceRef(document_id, sheet, tuple(rows), tuple(paths))
        )
    return tuple(validated)


def _value_text(value: object, unit: str) -> str | None:
    if unit == "date":
        return _iso_date(value)
    if unit == "count":
        return str(value) if type(value) is int and 0 <= value < 10**18 else None
    if type(value) not in (Decimal, int):
        return None
    number = Decimal(value)
    if not number.is_finite() or (unit == "percent" and not 0 <= number <= 100):
        return None
    # Bound the fixed-point representation before expanding a Decimal exponent.
    if number.adjusted() > 127 or number.as_tuple().exponent < -127:
        return None
    text = format(number, "f")
    return text if len(text) <= 128 else None


def build_analysis_evidence(
    report: dict[str, Any],
    *,
    document_id: str | UUID,
    period_start: str | date,
    period_end: str | date,
) -> AnalysisEvidence:
    """Read supported fields from a trusted calculation result, before JSON conversion.

    The caller supplies context from the saved document. Raw model text, raw
    narrations, unrecognized fields, and unavailable reports supply no facts.
    """

    start, end = _iso_date(period_start), _iso_date(period_end)
    if isinstance(document_id, UUID):
        document_id = str(document_id)
    if (
        not isinstance(document_id, str)
        or not document_id.strip()
        or start is None
        or end is None
        or start > end
    ):
        raise ValueError(
            "Analysis evidence requires a document and ordered reporting dates."
        )

    calculation_id = report.get("calculation_id")
    if not isinstance(calculation_id, str) or calculation_id not in _TOP_LEVEL:
        raise ValueError("Unsupported bank analysis calculation.")

    facts: dict[str, AnalysisFact] = {}
    seen: set[str] = set()
    currency = report.get("currency")

    def add(
        row: dict[str, Any],
        fields: tuple[tuple[str, str, str], ...],
        scope: str = "",
        label_suffix: str = "",
    ) -> None:
        source_refs = _source_refs(row, document_id)
        if source_refs is None or row.get("status", "available") != "available":
            return
        for field, label, kind in fields:
            unit = currency if kind == "money" else kind
            if kind == "money" and (
                not isinstance(unit, str) or not re.fullmatch(r"[A-Z]{3}", unit)
            ):
                continue
            key = f"{scope}/{field}" if scope else field
            if key in seen:
                # Repeated scopes are ambiguous, even when values match.
                facts.pop(key, None)
                continue
            seen.add(key)
            value = _value_text(row.get(field), unit)
            if value is not None:
                facts[key] = AnalysisFact(
                    key, label + label_suffix, value, unit, source_refs
                )

    if report.get("status") != "available":
        return AnalysisEvidence(calculation_id, document_id, start, end, ())

    add(report, _TOP_LEVEL[calculation_id])
    if calculation_id == MONTHLY:
        for row in _records(report, "months"):
            month = _month(row.get("month"))
            if month is not None and start[:7] <= month <= end[:7]:
                add(
                    row,
                    (
                        ("total_credit", "Total credits", "money"),
                        ("total_debit", "Total debits", "money"),
                        ("net_cash_flow", "Net cash flow", "money"),
                        ("transaction_count", "Transaction count", "count"),
                    ),
                    month,
                    f" for {month}",
                )
        for row in _records(report, "month_over_month_changes"):
            previous, current = (
                _month(row.get("from_month")),
                _month(row.get("to_month")),
            )
            if previous and current and start[:7] <= previous < current <= end[:7]:
                add(
                    row,
                    (
                        ("credit_change", "Credit change", "money"),
                        ("debit_change", "Debit change", "money"),
                        ("net_cash_flow_change", "Net cash flow change", "money"),
                    ),
                    f"{previous}/{current}",
                    f" from {previous} to {current}",
                )
        coverage = report.get("period_covered")
        average = report.get("average_monthly_expenses")
        if isinstance(coverage, dict) and isinstance(average, dict):
            first = _month(coverage.get("start_month"))
            last = _month(coverage.get("end_month"))
            if first and last and start[:7] <= first <= last <= end[:7]:
                add(
                    average,
                    (("value", "Average debits per reported month", "money"),),
                    f"{first}/{last}/average",
                    f" from {first} to {last}",
                )
        for key, label in (
            ("highest_income_month", "Highest monthly credit total"),
            ("highest_expense_month", "Highest monthly debit total"),
        ):
            row = report.get(key)
            month = _month(row.get("month")) if isinstance(row, dict) else None
            if month is not None and start[:7] <= month <= end[:7]:
                add(
                    row,
                    (("amount", label, "money"),),
                    f"{month}/{key}",
                    f" for {month}",
                )
    elif calculation_id == SPENDING:
        for row in _records(report, "categories"):
            category = row.get("category")
            if isinstance(category, str) and category in _CATEGORIES:
                add(
                    row,
                    (
                        ("amount", "Debit outflow", "money"),
                        ("percentage", "Share of categorized debit outflow", "percent"),
                        ("transaction_count", "Debit transaction count", "count"),
                    ),
                    category,
                    f" for {category}",
                )
    elif calculation_id == DUPLICATES:
        for row in _records(report, "duplicate_groups"):
            group = row.get("group_id")
            if isinstance(group, str) and re.fullmatch(
                r"dup-group-[1-9][0-9]{0,8}", group
            ):
                add(
                    row,
                    (
                        ("amount", "Amount per matching transaction", "money"),
                        ("date", "Transaction date", "date"),
                    ),
                    group,
                    f" in potential duplicate group {group.removeprefix('dup-group-')}",
                )
    elif calculation_id == RECURRING:
        for row in _records(report, "recurring_streams"):
            stream = row.get("stream_id")
            if isinstance(stream, str) and re.fullmatch(
                r"rec-stream-[1-9][0-9]{0,8}", stream
            ):
                add(
                    row,
                    (
                        ("occurrence_count", "Occurrences", "count"),
                        ("average_amount", "Average amount", "money"),
                        ("total_amount", "Total amount", "money"),
                        ("expected_next_date", "Expected next date", "date"),
                    ),
                    stream,
                    f" for recurring stream {stream.removeprefix('rec-stream-')}",
                )
    elif calculation_id == UNUSUAL:
        for row in _records(report, "unusual_transactions"):
            index = row.get("transaction_index")
            if type(index) is int and 0 <= index < 10**9:
                add(
                    row,
                    (
                        ("amount", "Flagged transaction amount", "money"),
                        ("date", "Flagged transaction date", "date"),
                    ),
                    f"transaction-{index}",
                    f" for statement transaction {index + 1}",
                )

    return AnalysisEvidence(
        calculation_id, document_id, start, end, tuple(facts.values())
    )
