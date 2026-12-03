"""Recurring transaction detector for bank statements.

Pure Python module implementing deterministic recurring transaction detection
(e.g. subscriptions, salaries, rent, utility bills) supporting fixed and variable
amounts, multiple cadences, median-anchored tolerance, and calendar-aware next-date
projections.
No database, HTTP, Supabase, environment-secret, or LLM dependencies.

Cadence Classification and Ambiguity Handling:
- Evaluates candidate transaction sequences against approved intervals:
  - Weekly: ~7 days (window: 5-9 days)
  - Bi-weekly: ~14 days (window: 11-17 days)
  - Monthly: ~28-31 days (requires 1-calendar-month transition with 25-35 days and day +/- 5 days or month-end, allowing 1 skipped month with 2-calendar-month transition and 52-70 days)
  - Quarterly: ~90 days (requires 3-calendar-month transition with 80-100 days and day +/- 5 days or month-end, allowing 1 skipped quarter with 6-calendar-month transition and 160-200 days)
  - Annual: ~365 days (requires 1-calendar-year / 12-month transition with 350-380 days and day +/- 5 days or leap-year/month-end, allowing 1 skipped year with 2-calendar-year / 24-month transition and 700-760 days)
- Weekly and bi-weekly require consecutive intervals to prevent interval collision
  with bi-weekly (14 days) and monthly (28-31 days) cadences under priority ordering.
- If a sequence could plausibly conform to multiple cadences, classification resolves
  in deterministic priority order:
  1. weekly
  2. bi_weekly
  3. monthly
  4. quarterly
  5. annual
  Shorter cadences take precedence because higher-frequency rhythms cannot be explained
  by longer period cadences.
"""

from __future__ import annotations

import calendar
import math
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from app.analysis.bank_kpis import (
    STATUS_AVAILABLE,
    STATUS_UNAVAILABLE,
    WARNING_MISSING_CURRENCY,
    _build_source_ref,
    _get_source_metadata,
    _is_valid_currency,
    _is_valid_source_row,
    _parse_transaction_date,
    _to_decimal,
)
from app.analysis.duplicate_detector import (
    _calculate_similarity,
    _is_valid_similarity_threshold,
    _normalize_description,
)

CALCULATION_ID_RECURRING_DETECTOR = "bank.recurring_transactions.v1"
DEFAULT_SIMILARITY_THRESHOLD = 0.85
DEFAULT_MIN_OCCURRENCES = 3
DEFAULT_AMOUNT_TOLERANCE = Decimal("0.10")
CADENCE_PRIORITY = ("weekly", "bi_weekly", "monthly", "quarterly", "annual")


def _is_valid_amount_tolerance(val: Any) -> bool:
    """Validate that amount tolerance is a finite number between 0.0 and 1.0.

    Rejects booleans, non-finite values (NaN, Inf), non-numerics, and out-of-range values.
    """
    if isinstance(val, bool):
        return False
    if isinstance(val, (int, float)):
        if math.isnan(val) or math.isinf(val):
            return False
        return 0.0 <= float(val) <= 1.0
    if isinstance(val, Decimal):
        if val.is_nan() or val.is_infinite():
            return False
        return Decimal("0.0") <= val <= Decimal("1.0")
    return False


def _is_valid_min_occurrences(val: Any) -> bool:
    """Validate that min_occurrences is an integer >= 2 (rejects booleans)."""
    if isinstance(val, bool) or not isinstance(val, int):
        return False
    return val >= 2


def _advance_months(d: date, months_to_add: int, anchor_day: int | None = None) -> date:
    """Advance date by N calendar months with month-end and leap-year clamping."""
    target_day = anchor_day if anchor_day is not None else d.day
    total_months = d.year * 12 + (d.month - 1) + months_to_add
    target_year = total_months // 12
    target_month = (total_months % 12) + 1
    max_days_in_month = calendar.monthrange(target_year, target_month)[1]
    final_day = min(target_day, max_days_in_month)
    return date(target_year, target_month, final_day)


def _advance_date_by_cadence(
    latest_date: date, cadence: str, anchor_day: int | None = None
) -> date:
    """Calculate expected next transaction date deterministically based on cadence."""
    if cadence == "weekly":
        return latest_date + timedelta(days=7)
    if cadence == "bi_weekly":
        return latest_date + timedelta(days=14)
    if cadence == "monthly":
        return _advance_months(latest_date, 1, anchor_day)
    if cadence == "quarterly":
        return _advance_months(latest_date, 3, anchor_day)
    if cadence == "annual":
        return _advance_months(latest_date, 12, anchor_day)
    return latest_date + timedelta(days=30)


def _is_valid_cadence_step(d1: date, d2: date, cadence: str) -> bool:
    """Check if the transition between d1 and d2 conforms to the cadence.

    Allows for weekend/holiday posting variation and 1 skipped occurrence.
    Requires appropriate calendar transitions for monthly, quarterly, and annual cadences.
    """
    dt = (d2 - d1).days
    if dt <= 0:
        return False

    m_diff = (d2.year - d1.year) * 12 + (d2.month - d1.month)
    day_diff = abs(d2.day - d1.day)
    is_month_end_pair = d1.day >= 28 and d2.day >= 28

    if cadence == "weekly":
        return 5 <= dt <= 9

    if cadence == "bi_weekly":
        return 11 <= dt <= 17

    if cadence == "monthly":
        # Regular monthly: exactly 1 calendar month transition
        if m_diff == 1 and (day_diff <= 5 or is_month_end_pair):
            return 25 <= dt <= 35
        # Skipped monthly: exactly 2 calendar months transition
        if m_diff == 2 and (day_diff <= 5 or is_month_end_pair):
            return 52 <= dt <= 70
        return False

    if cadence == "quarterly":
        # Regular quarterly: exactly 3 calendar months transition
        if m_diff == 3 and (day_diff <= 5 or is_month_end_pair):
            return 80 <= dt <= 100
        # Skipped quarterly: exactly 6 calendar months transition
        if m_diff == 6 and (day_diff <= 5 or is_month_end_pair):
            return 160 <= dt <= 200
        return False

    if cadence == "annual":
        is_feb_leap = (
            d1.month == 2
            and d1.day in (28, 29)
            and d2.month == 2
            and d2.day in (28, 29)
        )
        is_valid_annual_day = day_diff <= 5 or is_feb_leap or is_month_end_pair
        # Regular annual: exactly 1 calendar year (12 calendar months) transition
        if m_diff == 12 and is_valid_annual_day:
            return 350 <= dt <= 380
        # Skipped annual: exactly 2 calendar years (24 calendar months) transition
        if m_diff == 24 and is_valid_annual_day:
            return 700 <= dt <= 760
        return False

    return False


def _is_amount_compatible(
    existing_amounts: list[Decimal], new_amount: Decimal, tolerance: Decimal
) -> bool:
    """Verify that every amount including the new amount is within tolerance of the resulting median."""
    test_amounts = sorted(existing_amounts + [new_amount])
    n = len(test_amounts)
    median = (
        test_amounts[n // 2]
        if n % 2 == 1
        else (test_amounts[n // 2 - 1] + test_amounts[n // 2]) / Decimal("2")
    )
    max_delta = median * tolerance
    return all(abs(a - median) <= max_delta for a in test_amounts)


@dataclass
class _CandidateTransaction:
    index: int
    date: date
    date_str: str
    direction: str
    amount: Decimal
    raw_description: str
    norm_description: str
    source_row: int | None


def detect_recurring_transactions(
    statement_data: dict[str, Any],
    *,
    similarity_threshold: float = DEFAULT_SIMILARITY_THRESHOLD,
    min_occurrences: int = DEFAULT_MIN_OCCURRENCES,
    amount_tolerance: Decimal | float = DEFAULT_AMOUNT_TOLERANCE,
    checkpoint: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """Detect recurring transaction streams (subscriptions, salaries, rent, utility bills).

    A sequence of transactions forms a recurring stream when:
    - Transactions share the same direction (credit vs debit).
    - Normalized descriptions have pairwise similarity >= similarity_threshold (default 0.85).
    - Monetary amounts are within amount_tolerance (default 10%) of the group's median amount.
    - Transactions occur on distinct calendar dates matching an approved cadence.
    - The sequence has at least min_occurrences distinct periods (default 3).

    Invalid transactions are excluded with diagnostic warnings.
    Deterministic clique grouping prevents transitive chaining.
    """
    raw_currency = (
        statement_data.get("currency") if isinstance(statement_data, dict) else None
    )
    currency = raw_currency if _is_valid_currency(raw_currency) else None
    doc_id, sheet_name = (
        _get_source_metadata(statement_data)
        if isinstance(statement_data, dict)
        else (None, None)
    )
    empty_refs = _build_source_ref(doc_id, sheet_name, [], [])

    if not isinstance(statement_data, dict) or "transactions" not in statement_data:
        reason = "Missing required 'transactions' in statement data."
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_RECURRING_DETECTOR,
            "total_transactions_evaluated": 0,
            "recurring_streams_count": 0,
            "recurring_transactions_count": 0,
            "recurring_streams": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    raw_transactions = statement_data.get("transactions")
    if raw_transactions is None or not isinstance(raw_transactions, list):
        reason = "'transactions' must be a non-null list."
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_RECURRING_DETECTOR,
            "total_transactions_evaluated": 0,
            "recurring_streams_count": 0,
            "recurring_transactions_count": 0,
            "recurring_streams": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    total_transactions_evaluated = len(raw_transactions)

    # Validate parameters
    if not _is_valid_similarity_threshold(similarity_threshold):
        reason = (
            f"Invalid similarity_threshold: {similarity_threshold!r}. "
            "Threshold must be a finite number between 0.0 and 1.0."
        )
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_RECURRING_DETECTOR,
            "total_transactions_evaluated": total_transactions_evaluated,
            "recurring_streams_count": 0,
            "recurring_transactions_count": 0,
            "recurring_streams": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    if not _is_valid_min_occurrences(min_occurrences):
        reason = (
            f"Invalid min_occurrences: {min_occurrences!r}. Must be an integer >= 2."
        )
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_RECURRING_DETECTOR,
            "total_transactions_evaluated": total_transactions_evaluated,
            "recurring_streams_count": 0,
            "recurring_transactions_count": 0,
            "recurring_streams": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    if not _is_valid_amount_tolerance(amount_tolerance):
        reason = (
            f"Invalid amount_tolerance: {amount_tolerance!r}. "
            "Tolerance must be a finite number between 0.0 and 1.0."
        )
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_RECURRING_DETECTOR,
            "total_transactions_evaluated": total_transactions_evaluated,
            "recurring_streams_count": 0,
            "recurring_transactions_count": 0,
            "recurring_streams": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    threshold_float = float(similarity_threshold)
    tolerance_decimal = (
        amount_tolerance
        if isinstance(amount_tolerance, Decimal)
        else Decimal(str(amount_tolerance))
    )

    warnings: list[str] = []
    candidates: list[_CandidateTransaction] = []

    for idx, tx in enumerate(raw_transactions):
        if not isinstance(tx, dict):
            warnings.append(f"Transaction at index {idx} must be a dictionary.")
            continue

        source_row: int | None = None
        if "source_row" in tx and tx["source_row"] is not None:
            if not _is_valid_source_row(tx["source_row"]):
                warnings.append(
                    f"Transaction at index {idx} has invalid source_row: {tx['source_row']!r} "
                    "(must be a positive integer >= 1)."
                )
                continue
            source_row = tx["source_row"]

        # Date validation
        if "date" not in tx or tx["date"] is None:
            warnings.append(
                f"Transaction at index {idx} is missing required 'date' field."
            )
            continue
        parsed_date = _parse_transaction_date(tx["date"])
        if parsed_date is None:
            warnings.append(
                f"Transaction at index {idx} has invalid date: {tx['date']!r}."
            )
            continue
        date_str = parsed_date.isoformat()

        # Description validation
        if "description" not in tx or tx["description"] is None:
            warnings.append(
                f"Transaction at index {idx} is missing required 'description' field."
            )
            continue
        raw_desc = tx["description"]
        if not isinstance(raw_desc, str) or not raw_desc.strip():
            warnings.append(
                f"Transaction at index {idx} has invalid description: {raw_desc!r}."
            )
            continue
        norm_desc = _normalize_description(raw_desc)
        if not norm_desc:
            warnings.append(
                f"Transaction at index {idx} description contains no alphanumeric characters: {raw_desc!r}."
            )
            continue

        # Credit validation
        if "credit" not in tx or tx["credit"] is None:
            warnings.append(
                f"Transaction at index {idx} is missing required 'credit' field."
            )
            continue
        try:
            credit_amount = _to_decimal(tx["credit"])
        except (InvalidOperation, TypeError):
            warnings.append(
                f"Transaction at index {idx} has invalid non-numeric credit: {tx['credit']!r}."
            )
            continue
        if credit_amount < Decimal("0"):
            warnings.append(
                f"Transaction at index {idx} has negative credit magnitude: {tx['credit']}."
            )
            continue

        # Debit validation
        if "debit" not in tx or tx["debit"] is None:
            warnings.append(
                f"Transaction at index {idx} is missing required 'debit' field."
            )
            continue
        try:
            debit_amount = _to_decimal(tx["debit"])
        except (InvalidOperation, TypeError):
            warnings.append(
                f"Transaction at index {idx} has invalid non-numeric debit: {tx['debit']!r}."
            )
            continue
        if debit_amount < Decimal("0"):
            warnings.append(
                f"Transaction at index {idx} has negative debit magnitude: {tx['debit']}."
            )
            continue

        # Direction determination
        if credit_amount == Decimal("0") and debit_amount == Decimal("0"):
            warnings.append(
                f"Transaction at index {idx} has zero credit and debit (zero-value transaction)."
            )
            continue
        if credit_amount > Decimal("0") and debit_amount > Decimal("0"):
            warnings.append(
                f"Transaction at index {idx} has both credit and debit positive."
            )
            continue

        if credit_amount > Decimal("0"):
            direction = "credit"
            amount = credit_amount
        else:
            direction = "debit"
            amount = debit_amount

        candidates.append(
            _CandidateTransaction(
                index=idx,
                date=parsed_date,
                date_str=date_str,
                direction=direction,
                amount=amount,
                raw_description=raw_desc,
                norm_description=norm_desc,
                source_row=source_row,
            )
        )

    # Segregate by direction (credits and debits never mix)
    dir_candidates: dict[str, list[_CandidateTransaction]] = {
        "credit": [c for c in candidates if c.direction == "credit"],
        "debit": [c for c in candidates if c.direction == "debit"],
    }

    raw_streams: list[tuple[str, list[_CandidateTransaction]]] = []

    for _dir_key, d_candidates in dir_candidates.items():
        if len(d_candidates) < min_occurrences:
            continue

        # Group by description similarity using non-transitive clique condition
        desc_clusters: list[list[_CandidateTransaction]] = []
        assigned_desc_indices: set[int] = set()

        for i, anchor in enumerate(d_candidates):
            if checkpoint is not None:
                checkpoint()
            if anchor.index in assigned_desc_indices:
                continue
            cluster = [anchor]
            for cand in d_candidates[i + 1 :]:
                if checkpoint is not None:
                    checkpoint()
                if cand.index in assigned_desc_indices:
                    continue
                if all(
                    _calculate_similarity(m.norm_description, cand.norm_description)
                    >= threshold_float
                    for m in cluster
                ):
                    cluster.append(cand)

            for member in cluster:
                assigned_desc_indices.add(member.index)
            desc_clusters.append(cluster)

        # Within each description cluster, find recurring streams
        for cluster in desc_clusters:
            if len(cluster) < min_occurrences:
                continue

            # Sort chronologically by date, then statement index
            cluster_sorted = sorted(cluster, key=lambda t: (t.date, t.index))
            assigned_stream_indices: set[int] = set()

            for anchor in cluster_sorted:
                if checkpoint is not None:
                    checkpoint()
                if anchor.index in assigned_stream_indices:
                    continue

                # Check each cadence in priority order
                for cadence in CADENCE_PRIORITY:
                    curr_stream = [anchor]
                    last_tx = anchor

                    for cand in cluster_sorted:
                        if checkpoint is not None:
                            checkpoint()
                        if (
                            cand.index in assigned_stream_indices
                            or cand.index == anchor.index
                            or cand.date <= last_tx.date
                        ):
                            continue

                        if _is_valid_cadence_step(last_tx.date, cand.date, cadence):
                            if _is_amount_compatible(
                                [t.amount for t in curr_stream],
                                cand.amount,
                                tolerance_decimal,
                            ):
                                curr_stream.append(cand)
                                last_tx = cand

                    if len(curr_stream) >= min_occurrences:
                        for m in curr_stream:
                            assigned_stream_indices.add(m.index)
                        raw_streams.append((cadence, curr_stream))
                        break  # Found stream for this anchor under highest priority cadence

    # Sort streams deterministically by earliest transaction date and index
    raw_streams.sort(key=lambda s: (s[1][0].date, s[1][0].index))

    recurring_streams: list[dict[str, Any]] = []
    total_recurring_txs = 0

    for stream_idx, (cadence, stream_txs) in enumerate(raw_streams, start=1):
        total_recurring_txs += len(stream_txs)
        amounts = [t.amount for t in stream_txs]
        total_amount = sum(amounts)
        avg_amount = Decimal(str(round(total_amount / Decimal(len(amounts)), 4)))

        intervals = [
            (stream_txs[i + 1].date - stream_txs[i].date).days
            for i in range(len(stream_txs) - 1)
        ]
        avg_interval_days = Decimal(
            str(round(sum(intervals) / Decimal(len(intervals)), 1))
        )

        # Anchor day calculation: preserve month-end days (28-31) if present
        if any(t.date.day >= 28 for t in stream_txs):
            anchor_day = max(t.date.day for t in stream_txs)
        else:
            anchor_day = stream_txs[-1].date.day

        expected_next = _advance_date_by_cadence(
            stream_txs[-1].date, cadence, anchor_day
        )

        stream_source_rows = sorted(
            [t.source_row for t in stream_txs if t.source_row is not None]
        )
        stream_field_paths: list[str] = []
        for t in stream_txs:
            stream_field_paths.append(f"transactions[{t.index}].description")
            stream_field_paths.append(f"transactions[{t.index}].{t.direction}")

        stream_source_refs = _build_source_ref(
            doc_id, sheet_name, stream_source_rows, stream_field_paths
        )

        tx_details = [
            {
                "transaction_index": t.index,
                "date": t.date_str,
                "description": t.raw_description,
                "direction": t.direction,
                "amount": t.amount,
                "source_row": t.source_row,
            }
            for t in stream_txs
        ]

        recurring_streams.append(
            {
                "stream_id": f"rec-stream-{stream_idx}",
                "description": stream_txs[0].raw_description,
                "direction": stream_txs[0].direction,
                "cadence": cadence,
                "average_amount": avg_amount,
                "total_amount": total_amount,
                "occurrence_count": len(stream_txs),
                "period_start": stream_txs[0].date_str,
                "period_end": stream_txs[-1].date_str,
                "average_interval_days": avg_interval_days,
                "expected_next_date": expected_next.isoformat(),
                "transactions": tx_details,
                "source_refs": stream_source_refs,
            }
        )

    # Build root source_refs
    root_source_rows = sorted(
        list(
            set(
                sr
                for s in recurring_streams
                for ref in s["source_refs"]
                for sr in ref["source_rows"]
            )
        )
    )
    root_field_paths: list[str] = []
    for s in recurring_streams:
        for ref in s["source_refs"]:
            for fp in ref["field_paths"]:
                if fp not in root_field_paths:
                    root_field_paths.append(fp)

    root_source_refs = _build_source_ref(
        doc_id, sheet_name, root_source_rows, root_field_paths
    )

    status = STATUS_AVAILABLE if currency is not None else STATUS_UNAVAILABLE
    reason = None if currency is not None else WARNING_MISSING_CURRENCY

    if currency is None and WARNING_MISSING_CURRENCY not in warnings:
        warnings.insert(0, WARNING_MISSING_CURRENCY)

    return {
        "status": status,
        "reason": reason,
        "currency": currency,
        "calculation_id": CALCULATION_ID_RECURRING_DETECTOR,
        "total_transactions_evaluated": total_transactions_evaluated,
        "recurring_streams_count": len(recurring_streams),
        "recurring_transactions_count": total_recurring_txs,
        "recurring_streams": recurring_streams,
        "warnings": warnings,
        "source_refs": root_source_refs,
    }
