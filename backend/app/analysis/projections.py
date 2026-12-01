"""Bank balance projections and cash runway analysis.

Pure Python module implementing deterministic financial projections for bank statements
using exact Decimal arithmetic, verified multi-month history, and strict source traceability.
No database, HTTP, FastAPI, Supabase, environment settings, or LLM dependencies.
"""

from __future__ import annotations

import calendar
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_EVEN, ROUND_HALF_UP, Context, Decimal, localcontext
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
ERR_NOT_READY_HISTORY = (
    "Unresolved transaction rows prevent complete projection history."
)

DEFAULT_ASSUMPTIONS = [
    "Projections assume average net cash flow remains unchanged from the baseline period.",
    "Calculations are strictly based on the last three complete calendar months of bank statement history.",
    "No adjustments are made for seasonality, one-off events, inflation, interest, or currency exchange fluctuations.",
    "Cash runway is calculated from net cash burn (net outflow) relative to the closing balance.",
    "Projections are deterministic mathematical estimates and do not constitute financial advice or guaranteed future balances.",
]

ROUND_2DP = Decimal("0.01")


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


def _calculation_precision(statement_data: Any) -> int:
    """Keep all input places, sum carries and working digits before rounding."""
    if not isinstance(statement_data, dict):
        return 38
    values = [
        statement_data.get("opening_balance"),
        statement_data.get("closing_balance"),
    ]
    transactions = statement_data.get("transactions")
    if isinstance(transactions, list):
        values.extend(
            row.get(field)
            for row in transactions
            if isinstance(row, dict)
            for field in ("credit", "debit", "balance")
        )
    amounts = []
    for value in values:
        if isinstance(value, bool) or not isinstance(value, (Decimal, int)):
            continue
        exact = Decimal(value)
        if exact.is_finite():
            amounts.append(exact)
    if not amounts:
        return 38
    whole_digits = max(1, max(value.adjusted() + 1 for value in amounts))
    fractional_digits = max(2, max(-value.as_tuple().exponent for value in amounts))
    carry_digits = len(str(len(amounts))) + 2
    return max(38, whole_digits + fractional_digits + carry_digits + 16)


def _require_complete_history(statement_data: dict[str, Any]) -> None:
    """Follow the existing bank dashboard's unresolved-row coverage policy."""
    unmapped = statement_data.get("unmapped", [])
    if not isinstance(unmapped, list):
        raise ProjectionUnavailable(CODE_PROJECTION_NOT_READY, ERR_NOT_READY_HISTORY)
    for row in unmapped:
        if not isinstance(row, dict):
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_HISTORY
            )
        if row.get("reason") not in {
            "insufficient_columns_for_transaction",
            "invalid_or_missing_date",
        }:
            continue
        label = str(row.get("raw_label", ""))
        value = str(row.get("raw_value", ""))
        harmless_note = re.search(
            r"\b(?:note|notice)\b", label, re.I
        ) and not re.search(r"\d", label + " " + value)
        if not harmless_note:
            raise ProjectionUnavailable(
                CODE_PROJECTION_NOT_READY, ERR_NOT_READY_HISTORY
            )


def _subtract_calendar_months(year: int, month: int, n: int) -> tuple[int, int]:
    """Subtract n calendar months from (year, month)."""
    total = year * 12 + (month - 1) - n
    return (total // 12), (total % 12) + 1


def _add_calendar_months(year: int, month: int, n: int) -> tuple[int, int]:
    """Add n calendar months to (year, month)."""
    total = year * 12 + (month - 1) + n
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
    """Validate history with enough local precision, leaving the caller unchanged."""
    context = Context(
        prec=_calculation_precision(statement_data), rounding=ROUND_HALF_EVEN
    )
    with localcontext(context):
        return _prepare_projection_history(statement_data)


def _prepare_projection_history(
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
    _require_complete_history(statement_data)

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


def _build_source_refs(
    history: PreparedProjectionHistory,
) -> list[dict[str, Any]]:
    """Build canonical source evidence linking calculations to input rows and field paths."""
    source_rows: list[int] = []

    # Include closing balance source row if available
    if history.closing_balance_source_row is not None:
        source_rows.append(history.closing_balance_source_row)

    # Check for period metadata source rows in source_locations
    for loc_key in ("period_start", "period_end"):
        loc_entry = history.source_locations.get(loc_key)
        if isinstance(loc_entry, dict):
            sr = loc_entry.get("source_row")
            if isinstance(sr, int) and not isinstance(sr, bool) and sr > 0:
                source_rows.append(sr)

    # Include contributing transaction source rows
    for _, tx in history.window_transactions:
        source_rows.append(tx["source_row"])

    unique_sorted_rows = sorted(list(dict.fromkeys(source_rows)))

    field_paths = ["period_start", "period_end", "closing_balance"]
    for orig_idx, _ in history.window_transactions:
        field_paths.append(f"transactions[{orig_idx}].credit")
        field_paths.append(f"transactions[{orig_idx}].debit")

    unique_paths = list(dict.fromkeys(field_paths))

    return [
        {
            "document_id": history.document_id,
            "sheet_name": history.sheet_name,
            "source_rows": unique_sorted_rows,
            "field_paths": unique_paths,
        }
    ]


def _calculate_cash_runway(
    closing_balance: Decimal,
    window_net_flow: Decimal,
    source_refs: list[dict[str, Any]],
) -> dict[str, Any]:
    """Calculate cash runway based on net cash burn over the 3-month window.

    Rules:
        - When closing_balance <= 0: return available runway Decimal('0.00').
        - When closing_balance > 0 and net_flow >= 0: return unavailable (reason='not_depleting').
        - When closing_balance > 0 and net_flow < 0:
            exact net monthly burn = -net_flow / 3
            runway = closing_balance / burn = (closing_balance * 3) / (-net_flow)
            rounded to 2 decimal places with ROUND_HALF_UP.
    """
    if closing_balance <= Decimal("0"):
        return {
            "value": Decimal("0.00"),
            "unit": "months",
            "status": "available",
            "reason": None,
            "calculation_id": CALCULATION_ID_CASH_RUNWAY,
            "source_refs": source_refs,
        }

    if window_net_flow >= Decimal("0"):
        return {
            "value": None,
            "unit": "months",
            "status": "unavailable",
            "reason": "not_depleting",
            "calculation_id": CALCULATION_ID_CASH_RUNWAY,
            "source_refs": source_refs,
        }

    # Net burn = -window_net_flow (where -window_net_flow > 0)
    net_burn = -window_net_flow
    exact_runway = (closing_balance * Decimal("3")) / net_burn
    rounded_runway = exact_runway.quantize(ROUND_2DP, rounding=ROUND_HALF_UP)

    return {
        "value": rounded_runway,
        "unit": "months",
        "status": "available",
        "reason": None,
        "calculation_id": CALCULATION_ID_CASH_RUNWAY,
        "source_refs": source_refs,
    }


def build_bank_projections(
    statement_data: dict[str, Any],
    months: int = 3,
) -> dict[str, Any]:
    """Build forecasts in one local context covering validation and calculations."""
    context = Context(
        prec=_calculation_precision(statement_data), rounding=ROUND_HALF_EVEN
    )
    with localcontext(context):
        return _build_bank_projections(statement_data, months)


def _build_bank_projections(
    statement_data: dict[str, Any],
    months: int,
) -> dict[str, Any]:
    """Compute deterministic bank balance projections and cash runway.

    Pure function adhering strictly to the shared Sprint 3 projection contract:
        - Validates statement data and history eligibility via prepare_projection_history.
        - months: integer 1 to 6 (default: 3).
        - Computes expected balance for k=1..months directly:
            expected_balance = (closing_balance * 3 + k * (C - D)) / 3
            rounded to 0.01 base-currency units using ROUND_HALF_UP at the boundary.
        - Calculates cash runway from net cash burn (C - D < 0).
        - Attaches full source evidence and plain assumptions.

    Raises:
        ValueError: if months is not an integer in range [1, 6].
        ProjectionUnavailable: if history is insufficient or data is not ready.
    """
    # 1. Validate months argument at pure function boundary
    if isinstance(months, bool) or not isinstance(months, int):
        raise ValueError("months must be an integer between 1 and 6.")
    if months < 1 or months > 6:
        raise ValueError("months must be an integer between 1 and 6.")

    # 2. Validate statement eligibility and prepare 3-month window
    history = _prepare_projection_history(statement_data)

    # 3. Build canonical source reference evidence
    source_refs = _build_source_refs(history)

    # 4. Generate projection points for each consecutive calendar month
    points: list[dict[str, Any]] = []
    for k in range(1, months + 1):
        f_year, f_month = _add_calendar_months(
            history.period_end.year, history.period_end.month, k
        )
        month_label = f"{f_year:04d}-{f_month:02d}"

        # Compute point directly: (closing_balance * 3 + k * net_flow) / 3
        exact_balance = (
            history.closing_balance * Decimal("3")
            + Decimal(k) * history.window_net_flow
        ) / Decimal("3")
        rounded_balance = exact_balance.quantize(ROUND_2DP, rounding=ROUND_HALF_UP)

        points.append(
            {
                "month": month_label,
                "expected_balance": rounded_balance,
            }
        )

    # 5. Calculate cash runway
    runway = _calculate_cash_runway(
        history.closing_balance, history.window_net_flow, source_refs
    )

    return {
        "currency": history.currency,
        "method": METHOD_MONTHLY_AVERAGE_NET_FLOW,
        "calculation_id": CALCULATION_ID_BALANCE_PROJECTION,
        "history_months": history.history_months,
        "history_start": history.history_start,
        "history_end": history.history_end,
        "baseline_month": history.baseline_month,
        "points": points,
        "runway": runway,
        "assumptions": list(DEFAULT_ASSUMPTIONS),
        "source_refs": source_refs,
    }
