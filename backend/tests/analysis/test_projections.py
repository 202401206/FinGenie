"""Tests for bank statement projection history eligibility and validation.

Validates pure Python history preparation according to the Sprint 3 projection contract:
- Full calendar month boundaries
- Selection of the latest three complete calendar months
- Strict Decimal arithmetic and rejection of floats, booleans, and nonfinites
- Running balance chronology and existing reconciliation reuse
- Clear separation between 'insufficient_history' and 'projection_not_ready'
- Preservation of original indices, source rows, and immutable input
"""

from copy import deepcopy
from datetime import date
from decimal import Decimal
from uuid import uuid4

import pytest

from app.analysis.projections import (
    CODE_INSUFFICIENT_HISTORY,
    CODE_PROJECTION_NOT_READY,
    PreparedProjectionHistory,
    ProjectionUnavailable,
    prepare_projection_history,
)


def _make_statement_data(
    *,
    currency: str = "INR",
    period_start: date = date(2026, 1, 1),
    period_end: date = date(2026, 3, 31),
    opening_balance: Decimal = Decimal("10000"),
    closing_balance: Decimal = Decimal("13000"),
    transactions: list[dict] | None = None,
    document_id: str | None = None,
    sheet_name: str | None = "Statement",
    source_locations: dict | None = None,
) -> dict:
    """Helper to build a valid synthetic bank statement dictionary."""
    if document_id is None:
        document_id = str(uuid4())

    if transactions is None:
        # Default 3-month flow:
        # Month 1: 2026-01-15: +2000 (bal 12000)
        # Month 2: 2026-02-10: -1000 (bal 11000)
        # Month 3: 2026-03-20: +2000 (bal 13000)
        transactions = [
            {
                "date": date(2026, 1, 15),
                "description": "Salary Jan",
                "debit": Decimal("0"),
                "credit": Decimal("2000"),
                "balance": Decimal("12000"),
                "source_row": 5,
            },
            {
                "date": date(2026, 2, 10),
                "description": "Utilities Feb",
                "debit": Decimal("1000"),
                "credit": Decimal("0"),
                "balance": Decimal("11000"),
                "source_row": 6,
            },
            {
                "date": date(2026, 3, 20),
                "description": "Consulting Mar",
                "debit": Decimal("0"),
                "credit": Decimal("2000"),
                "balance": Decimal("13000"),
                "source_row": 7,
            },
        ]

    data = {
        "currency": currency,
        "period_start": period_start,
        "period_end": period_end,
        "opening_balance": opening_balance,
        "closing_balance": closing_balance,
        "transactions": transactions,
        "source_metadata": {
            "document_id": document_id,
            "sheet_name": sheet_name,
        },
        "source_locations": source_locations
        or {
            "closing_balance": {"source_row": 8},
        },
    }
    return data


def test_exactly_three_full_months_is_eligible():
    """A statement covering exactly 3 complete calendar months is accepted."""
    data = _make_statement_data(
        period_start=date(2026, 1, 1),
        period_end=date(2026, 3, 31),
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("13000"),
    )

    history = prepare_projection_history(data)

    assert isinstance(history, PreparedProjectionHistory)
    assert history.currency == "INR"
    assert history.history_months == 3
    assert history.period_start == date(2026, 1, 1)
    assert history.period_end == date(2026, 3, 31)
    assert history.history_start == date(2026, 1, 1)
    assert history.history_end == date(2026, 3, 31)
    assert history.baseline_month == "2026-03"
    assert history.opening_balance == Decimal("10000")
    assert history.closing_balance == Decimal("13000")
    assert history.window_credit == Decimal("4000")
    assert history.window_debit == Decimal("1000")
    assert history.window_net_flow == Decimal("3000")
    assert len(history.window_transactions) == 3
    assert history.closing_balance_source_row == 8


def test_four_or_more_months_selects_latest_three():
    """A 4-month statement selects only the latest three months for window calculations."""
    # Period: Oct 2025 through Jan 2026 (4 full calendar months)
    # Month 1 (Oct): +5000 (bal 15000) -> outside latest 3 months window
    # Month 2 (Nov): +2000 (bal 17000) -> inside window
    # Month 3 (Dec): -1000 (bal 16000) -> inside window
    # Month 4 (Jan): +3000 (bal 19000) -> inside window
    txs = [
        {
            "date": date(2025, 10, 15),
            "description": "Oct deposit",
            "debit": Decimal("0"),
            "credit": Decimal("5000"),
            "balance": Decimal("15000"),
            "source_row": 5,
        },
        {
            "date": date(2025, 11, 10),
            "description": "Nov deposit",
            "debit": Decimal("0"),
            "credit": Decimal("2000"),
            "balance": Decimal("17000"),
            "source_row": 6,
        },
        {
            "date": date(2025, 12, 12),
            "description": "Dec payment",
            "debit": Decimal("1000"),
            "credit": Decimal("0"),
            "balance": Decimal("16000"),
            "source_row": 7,
        },
        {
            "date": date(2026, 1, 25),
            "description": "Jan deposit",
            "debit": Decimal("0"),
            "credit": Decimal("3000"),
            "balance": Decimal("19000"),
            "source_row": 8,
        },
    ]

    data = _make_statement_data(
        period_start=date(2025, 10, 1),
        period_end=date(2026, 1, 31),
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("19000"),
        transactions=txs,
    )

    history = prepare_projection_history(data)

    assert history.history_months == 3
    assert history.period_start == date(2025, 10, 1)
    assert history.period_end == date(2026, 1, 31)
    # The 3-month window spans Nov 2025 to Jan 2026
    assert history.history_start == date(2025, 11, 1)
    assert history.history_end == date(2026, 1, 31)
    assert history.baseline_month == "2026-01"

    # All 4 transactions are verified for chronology
    assert len(history.all_ordered_transactions) == 4
    # But only 3 transactions belong to the latest 3-month window
    assert len(history.window_transactions) == 3
    assert history.window_transactions[0][1]["description"] == "Nov deposit"

    # Window flows exclude October
    assert history.window_credit == Decimal("5000")  # 2000 + 3000
    assert history.window_debit == Decimal("1000")  # 1000
    assert history.window_net_flow == Decimal("4000")


@pytest.mark.parametrize(
    "start,end",
    [
        (date(2026, 1, 1), date(2026, 1, 31)),  # 1 month
        (date(2026, 1, 1), date(2026, 2, 28)),  # 2 months
    ],
)
def test_one_or_two_months_insufficient_history(start, end):
    """Statements covering fewer than 3 full months raise insufficient_history."""
    data = _make_statement_data(
        period_start=start,
        period_end=end,
        opening_balance=Decimal("1000"),
        closing_balance=Decimal("1000"),
        transactions=[],
    )

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_INSUFFICIENT_HISTORY
    assert "three consecutive complete calendar months" in exc_info.value.message


@pytest.mark.parametrize(
    "start,end",
    [
        (None, date(2026, 3, 31)),
        (date(2026, 1, 1), None),
        (None, None),
    ],
)
def test_unknown_boundaries_insufficient_history(start, end):
    """Missing boundary dates raise insufficient_history."""
    data = _make_statement_data(
        period_start=start,
        period_end=end,
    )
    if start is None:
        data.pop("period_start", None)
    if end is None:
        data.pop("period_end", None)

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_INSUFFICIENT_HISTORY
    assert "start and end dates must be declared" in exc_info.value.message


@pytest.mark.parametrize(
    "start,end,reason",
    [
        (
            date(2026, 1, 2),
            date(2026, 3, 31),
            "first day of a calendar month",
        ),  # Partial start
        (
            date(2026, 1, 15),
            date(2026, 3, 31),
            "first day of a calendar month",
        ),  # Mid-month start
        (
            date(2026, 1, 1),
            date(2026, 3, 30),
            "last day of a calendar month",
        ),  # March has 31 days
        (
            date(2026, 1, 1),
            date(2026, 2, 27),
            "last day of a calendar month",
        ),  # Feb 2026 has 28 days
        (
            date(2026, 4, 1),
            date(2026, 1, 31),
            "start date must not be after period end",
        ),  # Inverted
    ],
)
def test_partial_or_invalid_boundaries_insufficient_history(start, end, reason):
    """Boundary dates that do not match full calendar month starts/ends raise insufficient_history."""
    data = _make_statement_data(period_start=start, period_end=end, transactions=[])

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_INSUFFICIENT_HISTORY
    assert reason in exc_info.value.message


def test_leap_year_february_supported():
    """Feb 29 on leap year 2024 is accepted as valid month end."""
    data = _make_statement_data(
        period_start=date(2023, 12, 1),
        period_end=date(2024, 2, 29),  # 2024 is a leap year
        opening_balance=Decimal("5000"),
        closing_balance=Decimal("6000"),
        transactions=[
            {
                "date": date(2024, 2, 29),
                "description": "Leap day bonus",
                "debit": Decimal("0"),
                "credit": Decimal("1000"),
                "balance": Decimal("6000"),
                "source_row": 5,
            }
        ],
    )

    history = prepare_projection_history(data)
    assert history.history_months == 3
    assert history.history_start == date(2023, 12, 1)
    assert history.history_end == date(2024, 2, 29)
    assert history.baseline_month == "2024-02"


def test_december_january_rollover():
    """Periods crossing December-January year rollover calculate the 3-month window correctly."""
    data = _make_statement_data(
        period_start=date(2025, 11, 1),
        period_end=date(2026, 1, 31),
        opening_balance=Decimal("1000"),
        closing_balance=Decimal("1000"),
        transactions=[],
    )

    history = prepare_projection_history(data)
    assert history.history_start == date(2025, 11, 1)
    assert history.history_end == date(2026, 1, 31)
    assert history.baseline_month == "2026-01"


def test_covered_zero_activity_month_contributes_zero():
    """An explicitly covered month with no activity is accepted and contributes 0 flow."""
    # Jan: +2000 (bal 12000)
    # Feb: No transactions!
    # Mar: +1000 (bal 13000)
    txs = [
        {
            "date": date(2026, 1, 10),
            "description": "Jan deposit",
            "debit": Decimal("0"),
            "credit": Decimal("2000"),
            "balance": Decimal("12000"),
            "source_row": 5,
        },
        {
            "date": date(2026, 3, 15),
            "description": "Mar deposit",
            "debit": Decimal("0"),
            "credit": Decimal("1000"),
            "balance": Decimal("13000"),
            "source_row": 6,
        },
    ]

    data = _make_statement_data(
        period_start=date(2026, 1, 1),
        period_end=date(2026, 3, 31),
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("13000"),
        transactions=txs,
    )

    history = prepare_projection_history(data)
    assert history.history_months == 3
    assert len(history.window_transactions) == 2
    assert history.window_credit == Decimal("3000")
    assert history.window_debit == Decimal("0")
    assert history.window_net_flow == Decimal("3000")


def test_zero_transactions_over_three_covered_months():
    """A statement with zero activity across all 3 covered months is valid if opening == closing."""
    data = _make_statement_data(
        period_start=date(2026, 1, 1),
        period_end=date(2026, 3, 31),
        opening_balance=Decimal("5000"),
        closing_balance=Decimal("5000"),
        transactions=[],
    )

    history = prepare_projection_history(data)
    assert history.history_months == 3
    assert history.window_credit == Decimal("0")
    assert history.window_debit == Decimal("0")
    assert history.window_net_flow == Decimal("0")
    assert len(history.window_transactions) == 0


def test_out_of_period_transaction_projection_not_ready():
    """Transactions with dates outside [period_start, period_end] raise projection_not_ready."""
    data = _make_statement_data()
    # Insert a transaction before period_start
    data["transactions"].append(
        {
            "date": date(2025, 12, 31),
            "description": "Out of period",
            "debit": Decimal("0"),
            "credit": Decimal("100"),
            "balance": Decimal("13100"),
            "source_row": 9,
        }
    )

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY
    assert "outside the declared statement period" in exc_info.value.message


def test_invalid_running_balances_projection_not_ready():
    """Running balance discrepancy raises projection_not_ready."""
    data = _make_statement_data()
    # Break running balance of transaction 0: balance should be 12000, set to 99999
    data["transactions"][0]["balance"] = Decimal("99999")

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY
    assert "running balances are inconsistent" in exc_info.value.message


def test_ambiguous_within_day_ordering_projection_not_ready():
    """Ambiguous same-day transactions that cannot be uniquely resolved raise projection_not_ready."""
    # Two transactions on same day with identical balance transitions
    txs = [
        {
            "date": date(2026, 1, 15),
            "description": "Tx A",
            "debit": Decimal("0"),
            "credit": Decimal("100"),
            "balance": Decimal("10100"),
            "source_row": 5,
        },
        {
            "date": date(2026, 1, 15),
            "description": "Tx B",
            "debit": Decimal("0"),
            "credit": Decimal("100"),
            "balance": Decimal("10100"),
            "source_row": 6,
        },
    ]
    data = _make_statement_data(
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("10200"),
        transactions=txs,
    )

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY
    assert "running balances are inconsistent" in exc_info.value.message


def test_duplicate_source_rows_projection_not_ready():
    """Duplicate transaction source rows raise projection_not_ready."""
    data = _make_statement_data()
    data["transactions"][1]["source_row"] = data["transactions"][0]["source_row"]

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY
    assert "Duplicate transaction source rows" in exc_info.value.message


@pytest.mark.parametrize(
    "field,bad_val",
    [
        ("currency", None),
        ("currency", ""),
        ("currency", "   "),
        ("currency", 123),
        ("opening_balance", None),
        ("closing_balance", None),
        ("source_metadata", None),
        ("source_metadata", {}),  # Missing document_id
        ("transactions", None),
        ("transactions", "not_a_list"),
    ],
)
def test_missing_required_fields_projection_not_ready(field, bad_val):
    """Missing currency, balances, metadata, or transactions raise projection_not_ready."""
    data = _make_statement_data()
    if bad_val is None:
        data.pop(field, None)
    else:
        data[field] = bad_val

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


def test_unreliable_reconciliation_projection_not_ready():
    """Opening + credits - debits != closing raises projection_not_ready."""
    # Opening 10000 + 4000 - 1000 = 13000, but set closing to 14000
    data = _make_statement_data(
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("14000"),
    )

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


@pytest.mark.parametrize(
    "field,val",
    [
        ("opening_balance", 1000.50),  # float
        ("opening_balance", True),  # bool
        ("closing_balance", 13000.0),  # float
        ("closing_balance", False),  # bool
        ("opening_balance", Decimal("NaN")),  # NaN
        ("closing_balance", Decimal("Infinity")),  # Inf
        ("opening_balance", "-Infinity"),  # string
    ],
)
def test_float_bool_nonfinite_balances_rejected(field, val):
    """Floats, booleans, strings, and nonfinites in balances raise projection_not_ready."""
    data = _make_statement_data()
    data[field] = val

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY
    assert "Opening and closing balances must be present" in exc_info.value.message


@pytest.mark.parametrize(
    "field,val",
    [
        ("debit", 100.5),  # float
        ("debit", True),  # bool
        ("credit", 200.0),  # float
        ("credit", False),  # bool
        ("balance", 12000.5),  # float
        ("balance", True),  # bool
        ("debit", Decimal("NaN")),  # NaN
        ("credit", Decimal("Infinity")),  # Inf
        ("debit", Decimal("-1")),  # negative debit
        ("credit", Decimal("-1")),  # negative credit
    ],
)
def test_float_bool_nonfinite_transactions_rejected(field, val):
    """Floats, booleans, negatives, and nonfinites in transactions raise projection_not_ready."""
    data = _make_statement_data()
    data["transactions"][0][field] = val

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


def test_input_data_is_not_mutated():
    """Input statement_data dictionary and nested structures are not modified."""
    data = _make_statement_data()
    original_clone = deepcopy(data)

    history = prepare_projection_history(data)

    assert isinstance(history, PreparedProjectionHistory)
    assert data == original_clone


def test_original_field_paths_and_source_rows_preserved():
    """Window transactions retain their original 0-based indices and physical source_rows."""
    txs = [
        {
            "date": date(2026, 1, 15),
            "description": "Tx 0",
            "debit": Decimal("0"),
            "credit": Decimal("1000"),
            "balance": Decimal("11000"),
            "source_row": 15,
        },
        {
            "date": date(2026, 2, 15),
            "description": "Tx 1",
            "debit": Decimal("500"),
            "credit": Decimal("0"),
            "balance": Decimal("10500"),
            "source_row": 22,
        },
        {
            "date": date(2026, 3, 15),
            "description": "Tx 2",
            "debit": Decimal("0"),
            "credit": Decimal("1500"),
            "balance": Decimal("12000"),
            "source_row": 30,
        },
    ]
    data = _make_statement_data(
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("12000"),
        transactions=txs,
    )

    history = prepare_projection_history(data)

    assert len(history.window_transactions) == 3
    # Check original indices: 0, 1, 2
    for orig_idx, (idx, tx) in enumerate(history.window_transactions):
        assert idx == orig_idx
    # Check source_rows preserved
    assert history.window_transactions[0][1]["source_row"] == 15
    assert history.window_transactions[1][1]["source_row"] == 22
    assert history.window_transactions[2][1]["source_row"] == 30
