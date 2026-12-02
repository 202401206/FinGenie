"""Unusual transaction detector for bank statements.

Pure Python module implementing deterministic anomaly detection for bank statement
transactions using statistical and rule-based evaluation:
1. Directional statistical amount outliers (Tukey's IQR fences with median floor).
2. Single-transaction spending concentration spikes.
3. Same-day merchant velocity bursts.
4. Account penalties, overdrafts, and fee events.

Advisor mode only: flags transactions for manual user review; never blocks, disputes,
deletes, or mutates any transaction data.
No database, HTTP, Supabase, environment-secret, or LLM dependencies.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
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
from app.analysis.duplicate_detector import _normalize_description

CALCULATION_ID_UNUSUAL_DETECTOR = "bank.unusual_transactions.v1"
DEFAULT_IQR_MULTIPLIER = Decimal("1.5")
DEFAULT_MIN_SAMPLE_SIZE = 5
DEFAULT_SPIKE_PERCENTAGE_THRESHOLD = Decimal("30.0")
DEFAULT_MEDIAN_MULTIPLIER = Decimal("3.0")

PENALTY_OR_FEE_TERMS: tuple[str, ...] = (
    "penalty",
    "overdraft",
    "late fee",
    "insufficient funds",
    "bounced",
    "dishonor",
    "dishonour",
    "chargeback",
    "reversal fee",
    "interest charge",
)

PENALTY_OR_FEE_PATTERNS = [
    re.compile(r"\b" + re.escape(term) + r"\b") for term in PENALTY_OR_FEE_TERMS
]


@dataclass
class _ValidTransaction:
    index: int
    date: str
    description: str
    norm_description: str
    direction: str  # "debit" or "credit"
    amount: Decimal
    source_row: int | None


def _is_valid_multiplier(val: Any) -> bool:
    """Validate that multiplier is a non-negative finite number (rejects booleans)."""
    if isinstance(val, bool):
        return False
    if isinstance(val, (int, float)):
        if math.isnan(val) or math.isinf(val):
            return False
        return val >= 0
    if isinstance(val, Decimal):
        if val.is_nan() or val.is_infinite():
            return False
        return val >= Decimal("0")
    return False


def _is_valid_min_sample_size(val: Any) -> bool:
    """Validate that min_sample_size is an integer >= 2 (rejects booleans)."""
    if isinstance(val, bool) or not isinstance(val, int):
        return False
    return val >= 2


def _is_valid_percentage_threshold(val: Any) -> bool:
    """Validate that percentage threshold is a finite number between 0.0 and 100.0."""
    if isinstance(val, bool):
        return False
    if isinstance(val, (int, float)):
        if math.isnan(val) or math.isinf(val):
            return False
        return 0.0 <= float(val) <= 100.0
    if isinstance(val, Decimal):
        if val.is_nan() or val.is_infinite():
            return False
        return Decimal("0.0") <= val <= Decimal("100.0")
    return False


def _compute_median(sorted_values: list[Decimal]) -> Decimal:
    """Compute median of sorted Decimal values."""
    n = len(sorted_values)
    if n == 0:
        return Decimal("0")
    mid = n // 2
    if n % 2 == 1:
        return sorted_values[mid]
    return (sorted_values[mid - 1] + sorted_values[mid]) / Decimal("2")


def _compute_directional_quantiles(
    sorted_amounts: list[Decimal],
    iqr_multiplier: Decimal,
    median_multiplier: Decimal,
) -> dict[str, Decimal]:
    """Compute median, Q1, Q3, IQR, and upper fence for a sorted list of amounts."""
    n = len(sorted_amounts)
    if n == 0:
        return {
            "median_amount": Decimal("0"),
            "q1_amount": Decimal("0"),
            "q3_amount": Decimal("0"),
            "iqr_amount": Decimal("0"),
            "upper_fence": Decimal("0"),
        }
    median = _compute_median(sorted_amounts)
    mid = n // 2
    if n % 2 == 1:
        lower_half = sorted_amounts[:mid]
        upper_half = sorted_amounts[mid + 1 :]
    else:
        lower_half = sorted_amounts[:mid]
        upper_half = sorted_amounts[mid:]

    q1 = _compute_median(lower_half) if lower_half else median
    q3 = _compute_median(upper_half) if upper_half else median
    iqr = q3 - q1

    statistical_upper_fence = q3 + (iqr_multiplier * iqr)
    median_floor = median_multiplier * median
    final_upper_fence = max(statistical_upper_fence, median_floor)

    return {
        "median_amount": median,
        "q1_amount": q1,
        "q3_amount": q3,
        "iqr_amount": iqr,
        "upper_fence": final_upper_fence,
    }


def _matches_penalty_or_fee(norm_desc: str) -> bool:
    """Check if normalized description matches any account penalty or fee term."""
    for pattern in PENALTY_OR_FEE_PATTERNS:
        if pattern.search(norm_desc):
            return True
    return False


def _make_unavailable_result(
    reason: str,
    currency: str | None,
    doc_id: str | None,
    sheet_name: str | None,
    total_evaluated: int = 0,
) -> dict[str, Any]:
    """Construct a standardized unavailable result envelope."""
    empty_refs = _build_source_ref(doc_id, sheet_name, [], [])
    empty_summary = {
        "count": 0,
        "median_amount": Decimal("0"),
        "q1_amount": Decimal("0"),
        "q3_amount": Decimal("0"),
        "iqr_amount": Decimal("0"),
        "upper_fence": Decimal("0"),
        "evaluation_status": "insufficient_data",
    }
    return {
        "status": STATUS_UNAVAILABLE,
        "reason": reason,
        "currency": currency,
        "calculation_id": CALCULATION_ID_UNUSUAL_DETECTOR,
        "total_transactions_evaluated": total_evaluated,
        "total_debit_transactions": 0,
        "total_credit_transactions": 0,
        "unusual_transactions_count": 0,
        "statistical_summary": {
            "debit": dict(empty_summary),
            "credit": dict(empty_summary),
        },
        "unusual_transactions": [],
        "warnings": [reason],
        "source_refs": empty_refs,
    }


def detect_unusual_transactions(
    statement_data: dict[str, Any],
    *,
    iqr_multiplier: Decimal | float = DEFAULT_IQR_MULTIPLIER,
    min_sample_size: int = DEFAULT_MIN_SAMPLE_SIZE,
    spike_percentage_threshold: Decimal | float = DEFAULT_SPIKE_PERCENTAGE_THRESHOLD,
    median_multiplier: Decimal | float = DEFAULT_MEDIAN_MULTIPLIER,
) -> dict[str, Any]:
    """Detect unusual or anomalous bank statement transactions for user review.

    Evaluates:
    - Directional statistical amount outliers (IQR + median-anchored upper fence).
    - Single-transaction spending concentration spikes (debits only).
    - Same-day merchant velocity bursts (>= 3 transactions).
    - Account penalties, overdrafts, and fee events.

    Pure Python, deterministic, Decimal-safe, and input-immutable.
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

    # Structural statement validation
    if not isinstance(statement_data, dict) or "transactions" not in statement_data:
        reason = "Missing required 'transactions' in statement data."
        return _make_unavailable_result(reason, currency, doc_id, sheet_name, 0)

    raw_transactions = statement_data.get("transactions")
    if raw_transactions is None or not isinstance(raw_transactions, list):
        reason = "'transactions' must be a non-null list."
        return _make_unavailable_result(reason, currency, doc_id, sheet_name, 0)

    total_transactions_evaluated = len(raw_transactions)

    # Parameter validation
    if not _is_valid_multiplier(iqr_multiplier):
        reason = (
            f"Invalid iqr_multiplier: {iqr_multiplier!r}. Must be a finite number >= 0."
        )
        return _make_unavailable_result(
            reason, currency, doc_id, sheet_name, total_transactions_evaluated
        )

    if not _is_valid_min_sample_size(min_sample_size):
        reason = (
            f"Invalid min_sample_size: {min_sample_size!r}. Must be an integer >= 2."
        )
        return _make_unavailable_result(
            reason, currency, doc_id, sheet_name, total_transactions_evaluated
        )

    if not _is_valid_percentage_threshold(spike_percentage_threshold):
        reason = (
            f"Invalid spike_percentage_threshold: {spike_percentage_threshold!r}. "
            "Threshold must be a finite number between 0.0 and 100.0."
        )
        return _make_unavailable_result(
            reason, currency, doc_id, sheet_name, total_transactions_evaluated
        )

    if not _is_valid_multiplier(median_multiplier):
        reason = (
            f"Invalid median_multiplier: {median_multiplier!r}. "
            "Must be a finite number >= 0."
        )
        return _make_unavailable_result(
            reason, currency, doc_id, sheet_name, total_transactions_evaluated
        )

    # Convert parameter values to Decimal
    iqr_multiplier_dec = (
        iqr_multiplier
        if isinstance(iqr_multiplier, Decimal)
        else Decimal(str(iqr_multiplier))
    )
    spike_threshold_dec = (
        spike_percentage_threshold
        if isinstance(spike_percentage_threshold, Decimal)
        else Decimal(str(spike_percentage_threshold))
    )
    median_multiplier_dec = (
        median_multiplier
        if isinstance(median_multiplier, Decimal)
        else Decimal(str(median_multiplier))
    )

    warnings: list[str] = []
    valid_transactions: list[_ValidTransaction] = []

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

        # Direction checks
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

        valid_transactions.append(
            _ValidTransaction(
                index=idx,
                date=date_str,
                description=raw_desc,
                norm_description=norm_desc,
                direction=direction,
                amount=amount,
                source_row=source_row,
            )
        )

    # Separate debit and credit transaction pools
    debit_txs = [tx for tx in valid_transactions if tx.direction == "debit"]
    credit_txs = [tx for tx in valid_transactions if tx.direction == "credit"]

    total_debit_transactions = len(debit_txs)
    total_credit_transactions = len(credit_txs)

    # Directional statistical summary calculations
    sorted_debit_amounts = sorted([tx.amount for tx in debit_txs])
    sorted_credit_amounts = sorted([tx.amount for tx in credit_txs])

    debit_stats = _compute_directional_quantiles(
        sorted_debit_amounts, iqr_multiplier_dec, median_multiplier_dec
    )
    credit_stats = _compute_directional_quantiles(
        sorted_credit_amounts, iqr_multiplier_dec, median_multiplier_dec
    )

    if total_debit_transactions >= min_sample_size:
        debit_summary: dict[str, Any] = {
            "count": total_debit_transactions,
            **debit_stats,
            "evaluation_status": "evaluated",
        }
    else:
        debit_summary = {
            "count": total_debit_transactions,
            **debit_stats,
            "evaluation_status": "insufficient_data",
        }
        if 0 < total_debit_transactions < min_sample_size:
            warnings.append(
                f"Insufficient debit sample size (count: {total_debit_transactions}, "
                f"minimum required: {min_sample_size}) for statistical amount outlier detection; "
                "statistical thresholds were not evaluated."
            )

    if total_credit_transactions >= min_sample_size:
        credit_summary: dict[str, Any] = {
            "count": total_credit_transactions,
            **credit_stats,
            "evaluation_status": "evaluated",
        }
    else:
        credit_summary = {
            "count": total_credit_transactions,
            **credit_stats,
            "evaluation_status": "insufficient_data",
        }
        if 0 < total_credit_transactions < min_sample_size:
            warnings.append(
                f"Insufficient credit sample size (count: {total_credit_transactions}, "
                f"minimum required: {min_sample_size}) for statistical amount outlier detection; "
                "statistical thresholds were not evaluated."
            )

    # Anomaly evaluation map: index -> (list of anomaly_types, list of reasons)
    anomalies_by_index: dict[int, tuple[list[str], list[str]]] = {}

    def _add_anomaly(tx_index: int, anomaly_type: str, reason: str) -> None:
        if tx_index not in anomalies_by_index:
            anomalies_by_index[tx_index] = ([], [])
        types, reasons = anomalies_by_index[tx_index]
        if anomaly_type not in types:
            types.append(anomaly_type)
            reasons.append(reason)

    # Rule A: Directional Amount Outlier
    if debit_summary["evaluation_status"] == "evaluated":
        debit_fence = debit_summary["upper_fence"]
        for tx in debit_txs:
            if tx.amount > debit_fence:
                _add_anomaly(
                    tx.index,
                    "amount_outlier",
                    f"Debit amount {tx.amount} exceeds statistical upper fence of "
                    f"{debit_fence} (IQR threshold: {iqr_multiplier_dec}x, "
                    f"median: {debit_summary['median_amount']}).",
                )

    if credit_summary["evaluation_status"] == "evaluated":
        credit_fence = credit_summary["upper_fence"]
        for tx in credit_txs:
            if tx.amount > credit_fence:
                _add_anomaly(
                    tx.index,
                    "amount_outlier",
                    f"Credit amount {tx.amount} exceeds statistical upper fence of "
                    f"{credit_fence} (IQR threshold: {iqr_multiplier_dec}x, "
                    f"median: {credit_summary['median_amount']}).",
                )

    # Rule B: Spending Concentration Spike (Debits only, >= 4 debits, total spending > 0)
    total_debit_spending = sum((tx.amount for tx in debit_txs), Decimal("0"))
    if total_debit_transactions >= 4 and total_debit_spending > Decimal("0"):
        for tx in debit_txs:
            pct = (tx.amount / total_debit_spending) * Decimal("100")
            if pct >= spike_threshold_dec:
                pct_str = f"{pct.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)}%"
                thresh_str = f"{spike_threshold_dec.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)}%"
                _add_anomaly(
                    tx.index,
                    "spending_spike",
                    f"Single transaction accounts for {pct_str} of total statement debit spending "
                    f"(threshold: {thresh_str}).",
                )

    # Rule C: Same-Day Velocity Burst (>= 3 transactions on exact date with same normalized description)
    burst_groups: dict[tuple[str, str], list[_ValidTransaction]] = {}
    for tx in valid_transactions:
        burst_groups.setdefault((tx.date, tx.norm_description), []).append(tx)

    for (burst_date, _), group in burst_groups.items():
        if len(group) >= 3:
            burst_count = len(group)
            for tx in group:
                _add_anomaly(
                    tx.index,
                    "high_frequency_burst",
                    f"High transaction frequency: {burst_count} transactions to "
                    f"'{tx.description}' on {burst_date} within a single calendar day.",
                )

    # Rule D: Account Penalty or Fee Narrative
    for tx in valid_transactions:
        if _matches_penalty_or_fee(tx.norm_description):
            _add_anomaly(
                tx.index,
                "account_penalty_or_fee",
                f"Account penalty or fee detected: '{tx.description}' on {tx.date}.",
            )

    # Consolidate flagged unusual transactions, ordered by transaction_index
    unusual_transactions: list[dict[str, Any]] = []
    for tx in valid_transactions:
        if tx.index in anomalies_by_index:
            types, reasons = anomalies_by_index[tx.index]
            tx_source_rows = [tx.source_row] if tx.source_row is not None else []
            tx_field_paths = [
                f"transactions[{tx.index}].description",
                f"transactions[{tx.index}].{tx.direction}",
            ]
            tx_source_refs = _build_source_ref(
                doc_id, sheet_name, tx_source_rows, tx_field_paths
            )

            unusual_transactions.append(
                {
                    "transaction_index": tx.index,
                    "date": tx.date,
                    "description": tx.description,
                    "direction": tx.direction,
                    "amount": tx.amount,
                    "source_row": tx.source_row,
                    "anomaly_types": types,
                    "reasons": reasons,
                    "review_recommended": True,
                    "source_refs": tx_source_refs,
                }
            )

    # Build consolidated root source_refs
    root_source_rows = sorted(
        list(
            set(
                sr
                for ut in unusual_transactions
                for ref in ut["source_refs"]
                for sr in ref["source_rows"]
            )
        )
    )
    root_field_paths: list[str] = []
    for ut in unusual_transactions:
        for ref in ut["source_refs"]:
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
        "calculation_id": CALCULATION_ID_UNUSUAL_DETECTOR,
        "total_transactions_evaluated": total_transactions_evaluated,
        "total_debit_transactions": total_debit_transactions,
        "total_credit_transactions": total_credit_transactions,
        "unusual_transactions_count": len(unusual_transactions),
        "statistical_summary": {
            "debit": debit_summary,
            "credit": credit_summary,
        },
        "unusual_transactions": unusual_transactions,
        "warnings": warnings,
        "source_refs": root_source_refs,
    }
