"""Bank balance projections and cash runway analysis.

Pure Python module implementing deterministic financial projections for bank statements
using exact Decimal arithmetic, verified multi-month history, and strict source traceability.
No database, HTTP, FastAPI, Supabase, environment settings, or LLM dependencies.
"""

from __future__ import annotations

import calendar
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from app.analysis.bank_kpis import (
    STATUS_AVAILABLE,
    calculate_balance_reconciliation,
)

CALCULATION_ID_BALANCE_PROJECTION = "bank.balance_projection.v1"
CALCULATION_ID_CASH_RUNWAY = "bank.cash_runway.v1"

METHOD_MONTHLY_AVERAGE_NET_FLOW = "monthly_average_net_flow"

CODE_INSUFFICIENT_HISTORY = "insufficient_history"
CODE_PROJECTION_NOT_READY = "projection_not_ready"

ERR_INSUFFICIENT_HISTORY_BOUNDARIES = (
    "Statement period start and end dates must be declared."
)
ERR_INSUFFICIENT_HISTORY_ORDER = (
    "Statement period start date must not be after period end date."
)
ERR_INSUFFICIENT_HISTORY_START_DAY = (
    "Statement period must start on the first day of a calendar month."
)
ERR_INSUFFICIENT_HISTORY_END_DAY = (
    "Statement period must end on the last day of a calendar month."
)
ERR_INSUFFICIENT_HISTORY_MONTHS = (
    "Bank statement must cover at least three consecutive complete calendar months."
)

ERR_NOT_READY_DATA_TYPE = "Invalid statement data type (expected dict)."
ERR_NOT_READY_CURRENCY = "Missing or invalid statement currency."
ERR_NOT_READY_BALANCES = "Opening and closing balances must be present and exact."
ERR_NOT_READY_METADATA = "Statement source metadata must include a valid document ID."
ERR_NOT_READY_TRANSACTIONS = "Transactions data is missing or malformed."
ERR_NOT_READY_OUT_OF_PERIOD = (
    "One or more transactions fall outside the declared statement period."
)
ERR_NOT_READY_RUNNING_BALANCES = "Transaction running balances are inconsistent or cannot establish a unique chronology."
ERR_NOT_READY_DUPLICATE_ROWS = "Duplicate transaction source rows detected."
ERR_NOT_READY_RECONCILIATION = (
    "Bank statement balance reconciliation is invalid or unreliable."
)


class ProjectionUnavailable(Exception):
    """Raised when bank projections cannot be prepared or calculated.

    Attributes:
        code: Stable machine-readable code ("insufficient_history" or "projection_not_ready").
        message: Safe, predefined human-readable message without raw user or provider content.
    """

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class PreparedProjectionHistory:
    """Validated bank statement history prepared for balance projection.

    Holds exact Decimals, dates, and trace references for the selected 3-month window.
    """

    currency: str
    document_id: str
    sheet_name: str | None
    period_start: date
    period_end: date
    history_start: date
    history_end: date
    history_months: int  # Always 3 for V1
    baseline_month: str  # YYYY-MM of statement end
    opening_balance: Decimal
    closing_balance: Decimal
    window_transactions: list[tuple[int, dict[str, Any]]]  # (original_index, tx_dict)
    all_ordered_transactions: list[tuple[int, dict[str, Any]]]
    window_credit: Decimal
    window_debit: Decimal
    window_net_flow: Decimal
    closing_balance_source_row: int | None
    source_locations: dict[str, Any]


def _require_exact_decimal(val: Any) -> Decimal:
    """Validate that val is an exact int or Decimal, rejecting bool, float, str, NaN, and Inf."""
    if isinstance(val, bool):
        raise ProjectionUnavailable(CODE_PROJECTION_NOT_READY, ERR_NOT_READY_BALANCES)
    if isinstance(val, int):
        return Decimal(val)
    if isinstance(val, Decimal):
        if val.is_nan() or val.is_infinite():
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_BALANCES
            )
        return val
    raise ProjectionUnavailable(CODE_PROJECTION_NOT_READY, ERR_NOT_READY_BALANCES)


def _subtract_calendar_months(year: int, month: int, n: int) -> tuple[int, int]:
    """Subtract n calendar months from (year, month)."""
    total = year * 12 + (month - 1) - n
    return (total // 12), (total % 12) + 1


def _order_and_verify_running_balances(
    opening_balance: Decimal,
    closing_balance: Decimal,
    items: list[tuple[int, dict[str, Any]]],
) -> list[tuple[int, dict[str, Any]]]:
    """Order transactions chronologically while verifying running balance transitions.

    Reuses the unique balance transition model across calendar days.
    Preserves original item indices: each item is (original_index, tx_dict).
    Returns ordered items if uniquely established, otherwise raises ProjectionUnavailable.
    """
    if not items:
        if opening_balance != closing_balance:
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_RUNNING_BALANCES
            )
        return []

    days: dict[date, list[tuple[int, dict[str, Any]]]] = defaultdict(list)
    for item in items:
        days[item[1]["date"]].append(item)

    curr_balance = opening_balance
    ordered: list[tuple[int, dict[str, Any]]] = []

    for _, day_items in sorted(days.items()):
        starts: dict[Decimal, list[tuple[int, dict[str, Any]]]] = defaultdict(list)
        for it in day_items:
            tx = it[1]
            prev_b = tx["balance"] - tx["credit"] + tx["debit"]
            starts[prev_b].append(it)

        for _ in day_items:
            candidates = starts.pop(curr_balance, [])
            if len(candidates) != 1:
                # Ambiguous within-day ordering or broken running balance transition
                raise ProjectionUnavailable(
                    CODE_PROJECTION_NOT_READY, ERR_NOT_READY_RUNNING_BALANCES
                )
            selected = candidates[0]
            ordered.append(selected)
            curr_balance = selected[1]["balance"]

    if curr_balance != closing_balance:
        raise ProjectionUnavailable(
            CODE_PROJECTION_NOT_READY, ERR_NOT_READY_RUNNING_BALANCES
        )

    return ordered


def prepare_projection_history(
    statement_data: dict[str, Any],
) -> PreparedProjectionHistory:
    """Validate bank statement eligibility and prepare the 3-month history window.

    Pure function: zero DB, HTTP, FastAPI, Supabase, or LLM dependencies.
    Does not mutate input statement_data.

    Eligibility rules:
        - Statement data must be a valid dictionary.
        - Currency must be declared and non-empty.
        - Source metadata must provide a valid document_id UUID.
        - Declared period start must be on the 1st of a calendar month.
        - Declared period end must be on the last day of a calendar month.
        - Declared period must span at least 3 consecutive complete calendar months.
        - The last three complete calendar months are selected as the calculation window.
        - Explicitly covered inactive months contribute zero flow.
        - All transactions must be within [period_start, period_end].
        - Running balances must uniquely chain from opening_balance to closing_balance.
        - Balance reconciliation must be valid and zero-discrepancy.
        - All financial amounts must be exact Decimals or integers (no floats or booleans).

    Raises:
        ProjectionUnavailable: with code="insufficient_history" or code="projection_not_ready".
    """
    if not isinstance(statement_data, dict):
        raise ProjectionUnavailable(CODE_PROJECTION_NOT_READY, ERR_NOT_READY_DATA_TYPE)

    # 1. Currency validation
    currency = statement_data.get("currency")
    if not isinstance(currency, str) or not currency.strip():
        raise ProjectionUnavailable(CODE_PROJECTION_NOT_READY, ERR_NOT_READY_CURRENCY)
    currency = currency.strip()

    # 2. Source metadata validation
    source_metadata = statement_data.get("source_metadata")
    if not isinstance(source_metadata, dict):
        raise ProjectionUnavailable(CODE_PROJECTION_NOT_READY, ERR_NOT_READY_METADATA)

    raw_doc_id = source_metadata.get("document_id")
    if isinstance(raw_doc_id, UUID):
        document_id = str(raw_doc_id)
    elif isinstance(raw_doc_id, str) and raw_doc_id.strip():
        try:
            UUID(raw_doc_id.strip())
            document_id = raw_doc_id.strip()
        except (ValueError, AttributeError):
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_METADATA
            )
    else:
        raise ProjectionUnavailable(CODE_PROJECTION_NOT_READY, ERR_NOT_READY_METADATA)

    sheet_name = source_metadata.get("sheet_name")
    if sheet_name is not None and not isinstance(sheet_name, str):
        sheet_name = str(sheet_name)

    # 3. Period boundaries validation
    period_start = statement_data.get("period_start")
    period_end = statement_data.get("period_end")

    if (
        period_start is None
        or period_end is None
        or not isinstance(period_start, date)
        or not isinstance(period_end, date)
        or isinstance(period_start, bool)
        or isinstance(period_end, bool)
    ):
        raise ProjectionUnavailable(
            CODE_INSUFFICIENT_HISTORY, ERR_INSUFFICIENT_HISTORY_BOUNDARIES
        )

    if period_start > period_end:
        raise ProjectionUnavailable(
            CODE_INSUFFICIENT_HISTORY, ERR_INSUFFICIENT_HISTORY_ORDER
        )

    if period_start.day != 1:
        raise ProjectionUnavailable(
            CODE_INSUFFICIENT_HISTORY, ERR_INSUFFICIENT_HISTORY_START_DAY
        )

    last_day_of_end_month = calendar.monthrange(period_end.year, period_end.month)[1]
    if period_end.day != last_day_of_end_month:
        raise ProjectionUnavailable(
            CODE_INSUFFICIENT_HISTORY, ERR_INSUFFICIENT_HISTORY_END_DAY
        )

    total_full_months = (
        (period_end.year - period_start.year) * 12
        + (period_end.month - period_start.month)
        + 1
    )
    if total_full_months < 3:
        raise ProjectionUnavailable(
            CODE_INSUFFICIENT_HISTORY, ERR_INSUFFICIENT_HISTORY_MONTHS
        )

    # 4. Select last 3 complete calendar months
    history_end = period_end
    w_year, w_month = _subtract_calendar_months(period_end.year, period_end.month, 2)
    history_start = date(w_year, w_month, 1)
    history_months = 3
    baseline_month = f"{period_end.year:04d}-{period_end.month:02d}"

    # 5. Opening and closing balance validation
    raw_open = statement_data.get("opening_balance")
    raw_close = statement_data.get("closing_balance")
    if raw_open is None or raw_close is None:
        raise ProjectionUnavailable(CODE_PROJECTION_NOT_READY, ERR_NOT_READY_BALANCES)

    opening_balance = _require_exact_decimal(raw_open)
    closing_balance = _require_exact_decimal(raw_close)

    # 6. Source locations metadata extraction (optional, but preserved if present)
    source_locations = statement_data.get("source_locations") or {}
    if not isinstance(source_locations, dict):
        source_locations = {}

    closing_balance_source_row: int | None = None
    closing_loc = source_locations.get("closing_balance")
    if isinstance(closing_loc, dict):
        sr = closing_loc.get("source_row")
        if isinstance(sr, int) and not isinstance(sr, bool) and sr > 0:
            closing_balance_source_row = sr

    # 7. Transaction validation
    raw_txs = statement_data.get("transactions")
    if raw_txs is None or not isinstance(raw_txs, list):
        raise ProjectionUnavailable(
            CODE_PROJECTION_NOT_READY, ERR_NOT_READY_TRANSACTIONS
        )

    seen_source_rows: set[int] = set()
    validated_txs: list[tuple[int, dict[str, Any]]] = []

    for idx, tx in enumerate(raw_txs):
        if not isinstance(tx, dict):
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_TRANSACTIONS
            )

        tx_date = tx.get("date")
        if (
            tx_date is None
            or not isinstance(tx_date, date)
            or isinstance(tx_date, bool)
        ):
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_TRANSACTIONS
            )

        if tx_date < period_start or tx_date > period_end:
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_OUT_OF_PERIOD
            )

        raw_debit = tx.get("debit")
        raw_credit = tx.get("credit")
        raw_bal = tx.get("balance")

        if raw_debit is None or raw_credit is None or raw_bal is None:
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_TRANSACTIONS
            )

        tx_debit = _require_exact_decimal(raw_debit)
        tx_credit = _require_exact_decimal(raw_credit)
        tx_bal = _require_exact_decimal(raw_bal)

        if tx_debit < 0 or tx_credit < 0:
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_TRANSACTIONS
            )

        sr = tx.get("source_row")
        if sr is None or not isinstance(sr, int) or isinstance(sr, bool) or sr <= 0:
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_TRANSACTIONS
            )

        if sr in seen_source_rows:
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_DUPLICATE_ROWS
            )
        seen_source_rows.add(sr)

        tx_clean = {
            "date": tx_date,
            "description": str(tx.get("description", "")),
            "debit": tx_debit,
            "credit": tx_credit,
            "balance": tx_bal,
            "source_row": sr,
        }
        validated_txs.append((idx, tx_clean))

    # 8. Chronological ordering and running balance verification
    ordered_txs = _order_and_verify_running_balances(
        opening_balance, closing_balance, validated_txs
    )

    # 9. Reuse existing bank statement balance reconciliation
    recon = calculate_balance_reconciliation(statement_data)
    if recon.get("status") != STATUS_AVAILABLE or recon.get("value") != Decimal("0"):
        raise ProjectionUnavailable(
            CODE_PROJECTION_NOT_READY, ERR_NOT_READY_RECONCILIATION
        )

    # 10. Filter transactions belonging to the 3-month calculation window
    window_txs = [
        item for item in ordered_txs if history_start <= item[1]["date"] <= history_end
    ]

    window_credit = sum((it[1]["credit"] for it in window_txs), start=Decimal("0"))
    window_debit = sum((it[1]["debit"] for it in window_txs), start=Decimal("0"))
    window_net_flow = window_credit - window_debit

    return PreparedProjectionHistory(
        currency=currency,
        document_id=document_id,
        sheet_name=sheet_name,
        period_start=period_start,
        period_end=period_end,
        history_start=history_start,
        history_end=history_end,
        history_months=history_months,
        baseline_month=baseline_month,
        opening_balance=opening_balance,
        closing_balance=closing_balance,
        window_transactions=window_txs,
        all_ordered_transactions=ordered_txs,
        window_credit=window_credit,
        window_debit=window_debit,
        window_net_flow=window_net_flow,
        closing_balance_source_row=closing_balance_source_row,
        source_locations=source_locations,
    )
