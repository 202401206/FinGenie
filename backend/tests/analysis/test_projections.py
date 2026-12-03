"""Tests for bank statement projection history eligibility, balance projections, and cash runway.

Validates pure Python projections according to the Sprint 3 projection contract:
- Full calendar month boundaries
- Selection of the latest three complete calendar months
- Strict Decimal arithmetic and rejection of floats, booleans, and nonfinites
- Running balance chronology and existing reconciliation reuse
- Clear separation between 'insufficient_history' and 'projection_not_ready'
- Preservation of original indices, source rows, and immutable input
- Deterministic balance projections for 1-6 months
- Cash runway under positive burn, zero/negative balances, and not-depleting cases
"""

from copy import deepcopy
from datetime import date
from decimal import Decimal
from uuid import uuid4

import pytest

from app.analysis.projections import (
    CALCULATION_ID_BALANCE_PROJECTION,
    CALCULATION_ID_CASH_RUNWAY,
    CODE_INSUFFICIENT_HISTORY,
    CODE_PROJECTION_NOT_READY,
    METHOD_MONTHLY_AVERAGE_NET_FLOW,
    PreparedProjectionHistory,
    ProjectionUnavailable,
    build_bank_projections,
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


def _make_worked_synthetic_statement() -> dict:
    """Helper to build the worked synthetic case from the Sprint 3 specification.

    History:
    - 2026-01: Credit 10000, Debit 13000, Net -3000
    - 2026-02: Credit 12000, Debit 15000, Net -3000
    - 2026-03: Credit 11000, Debit 14000, Net -3000
    Opening balance: 18000, Closing balance: 9000
    3-month Net: -9000, Average monthly Net: -3000
    """
    txs = [
        # Jan 2026: starts at 18000
        {
            "date": date(2026, 1, 10),
            "description": "Jan Inflow",
            "debit": Decimal("0"),
            "credit": Decimal("10000"),
            "balance": Decimal("28000"),
            "source_row": 10,
        },
        {
            "date": date(2026, 1, 20),
            "description": "Jan Outflow",
            "debit": Decimal("13000"),
            "credit": Decimal("0"),
            "balance": Decimal("15000"),
            "source_row": 11,
        },
        # Feb 2026: starts at 15000
        {
            "date": date(2026, 2, 10),
            "description": "Feb Inflow",
            "debit": Decimal("0"),
            "credit": Decimal("12000"),
            "balance": Decimal("27000"),
            "source_row": 12,
        },
        {
            "date": date(2026, 2, 20),
            "description": "Feb Outflow",
            "debit": Decimal("15000"),
            "credit": Decimal("0"),
            "balance": Decimal("12000"),
            "source_row": 13,
        },
        # Mar 2026: starts at 12000
        {
            "date": date(2026, 3, 10),
            "description": "Mar Inflow",
            "debit": Decimal("0"),
            "credit": Decimal("11000"),
            "balance": Decimal("23000"),
            "source_row": 14,
        },
        {
            "date": date(2026, 3, 20),
            "description": "Mar Outflow",
            "debit": Decimal("14000"),
            "credit": Decimal("0"),
            "balance": Decimal("9000"),
            "source_row": 15,
        },
    ]

    return _make_statement_data(
        period_start=date(2026, 1, 1),
        period_end=date(2026, 3, 31),
        opening_balance=Decimal("18000"),
        closing_balance=Decimal("9000"),
        transactions=txs,
        source_locations={
            "closing_balance": {"source_row": 16},
            "period_start": {"source_row": 2},
            "period_end": {"source_row": 3},
        },
    )


# -----------------------------------------------------------------------------
# S3-D1 Eligibility and History Preparation Tests
# -----------------------------------------------------------------------------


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
    assert history.history_start == date(2025, 11, 1)
    assert history.history_end == date(2026, 1, 31)
    assert history.baseline_month == "2026-01"

    assert len(history.all_ordered_transactions) == 4
    assert len(history.window_transactions) == 3
    assert history.window_transactions[0][1]["description"] == "Nov deposit"

    assert history.window_credit == Decimal("5000")
    assert history.window_debit == Decimal("1000")
    assert history.window_net_flow == Decimal("4000")


@pytest.mark.parametrize(
    "start,end",
    [
        (date(2026, 1, 1), date(2026, 1, 31)),
        (date(2026, 1, 1), date(2026, 2, 28)),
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
        ),
        (
            date(2026, 1, 15),
            date(2026, 3, 31),
            "first day of a calendar month",
        ),
        (
            date(2026, 1, 1),
            date(2026, 3, 30),
            "last day of a calendar month",
        ),
        (
            date(2026, 1, 1),
            date(2026, 2, 27),
            "last day of a calendar month",
        ),
        (
            date(2026, 4, 1),
            date(2026, 1, 31),
            "start date must not be after period end",
        ),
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
        period_end=date(2024, 2, 29),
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
    data["transactions"][0]["balance"] = Decimal("99999")

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY
    assert "running balances are inconsistent" in exc_info.value.message


def test_ambiguous_within_day_ordering_projection_not_ready():
    """Ambiguous same-day transactions that cannot be uniquely resolved raise projection_not_ready."""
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
        ("source_metadata", {}),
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
        ("opening_balance", 1000.50),
        ("opening_balance", True),
        ("closing_balance", 13000.0),
        ("closing_balance", False),
        ("opening_balance", Decimal("NaN")),
        ("closing_balance", Decimal("Infinity")),
        ("opening_balance", "-Infinity"),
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
        ("debit", 100.5),
        ("debit", True),
        ("credit", 200.0),
        ("credit", False),
        ("balance", 12000.5),
        ("balance", True),
        ("debit", Decimal("NaN")),
        ("credit", Decimal("Infinity")),
        ("debit", Decimal("-1")),
        ("credit", Decimal("-1")),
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
    for orig_idx, (idx, tx) in enumerate(history.window_transactions):
        assert idx == orig_idx
    assert history.window_transactions[0][1]["source_row"] == 15
    assert history.window_transactions[1][1]["source_row"] == 22
    assert history.window_transactions[2][1]["source_row"] == 30


# -----------------------------------------------------------------------------
# S3-D2 Balance Projections and Cash Runway Tests
# -----------------------------------------------------------------------------


def test_worked_synthetic_case():
    """Verify the exact worked synthetic case documented in the Sprint 3 guide.

    Given:
    - 2026-01: Credit 10000, Debit 13000 -> Net -3000
    - 2026-02: Credit 12000, Debit 15000 -> Net -3000
    - 2026-03: Credit 11000, Debit 14000 -> Net -3000
    - Opening: 18000, Closing: 9000

    Expectations:
    - Forecast April: 6000.00
    - Forecast May: 3000.00
    - Forecast June: 0.00
    - Net-burn runway: 3.00 months
    """
    data = _make_worked_synthetic_statement()

    result = build_bank_projections(data, months=3)

    assert result["currency"] == "INR"
    assert result["method"] == METHOD_MONTHLY_AVERAGE_NET_FLOW
    assert result["calculation_id"] == CALCULATION_ID_BALANCE_PROJECTION
    assert result["history_months"] == 3
    assert result["history_start"] == date(2026, 1, 1)
    assert result["history_end"] == date(2026, 3, 31)
    assert result["baseline_month"] == "2026-03"

    # Verify points: April, May, June
    points = result["points"]
    assert len(points) == 3
    assert points[0] == {"month": "2026-04", "expected_balance": Decimal("6000.00")}
    assert points[1] == {"month": "2026-05", "expected_balance": Decimal("3000.00")}
    assert points[2] == {"month": "2026-06", "expected_balance": Decimal("0.00")}

    # Verify cash runway
    runway = result["runway"]
    assert runway["calculation_id"] == CALCULATION_ID_CASH_RUNWAY
    assert runway["unit"] == "months"
    assert runway["status"] == "available"
    assert runway["reason"] is None
    assert runway["value"] == Decimal("3.00")

    # Verify source_refs
    source_refs = result["source_refs"]
    assert len(source_refs) == 1
    ref = source_refs[0]
    assert ref["document_id"] == data["source_metadata"]["document_id"]
    assert ref["sheet_name"] == data["source_metadata"]["sheet_name"]
    # Check that all 6 transaction source rows (10, 11, 12, 13, 14, 15) and closing_balance (16) appear
    for expected_row in (2, 3, 10, 11, 12, 13, 14, 15, 16):
        assert expected_row in ref["source_rows"]

    # Verify assumptions
    assert len(result["assumptions"]) >= 4
    assert any("average net cash flow" in a for a in result["assumptions"])
    assert any("not constitute financial advice" in a for a in result["assumptions"])


def test_growing_net_flow_runway_not_depleting():
    """When net cash flow is positive, expected balances grow and runway is not_depleting."""
    # Net flow = +3000 over 3 months -> +1000/mo
    data = _make_statement_data(
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("13000"),
    )

    result = build_bank_projections(data, months=3)

    points = result["points"]
    assert points[0] == {"month": "2026-04", "expected_balance": Decimal("14000.00")}
    assert points[1] == {"month": "2026-05", "expected_balance": Decimal("15000.00")}
    assert points[2] == {"month": "2026-06", "expected_balance": Decimal("16000.00")}

    runway = result["runway"]
    assert runway["status"] == "unavailable"
    assert runway["reason"] == "not_depleting"
    assert runway["value"] is None


def test_zero_net_flow_runway_not_depleting():
    """When net cash flow is exactly zero, expected balances remain flat and runway is not_depleting."""
    data = _make_statement_data(
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("10000"),
        transactions=[],
    )

    result = build_bank_projections(data, months=3)

    for pt in result["points"]:
        assert pt["expected_balance"] == Decimal("10000.00")

    runway = result["runway"]
    assert runway["status"] == "unavailable"
    assert runway["reason"] == "not_depleting"
    assert runway["value"] is None


@pytest.mark.parametrize(
    "closing_bal,net_burn,expected_runway",
    [
        (Decimal("0"), Decimal("-3000"), Decimal("0.00")),
        (Decimal("-500"), Decimal("-3000"), Decimal("0.00")),
        (Decimal("-1000"), Decimal("3000"), Decimal("0.00")),
        (Decimal("1000"), Decimal("-2000"), Decimal("1.50")),  # 1000 / (2000/3) = 1.50
    ],
)
def test_closing_balance_variations_and_runway(closing_bal, net_burn, expected_runway):
    """Test nonpositive closing balance gives runway 0.00, and positive balance gives exact burn."""
    # Build a matching transaction set for the net_burn
    txs = []
    if net_burn < 0:
        txs = [
            {
                "date": date(2026, 1, 15),
                "description": "Debit",
                "debit": -net_burn,
                "credit": Decimal("0"),
                "balance": closing_bal,
                "source_row": 5,
            }
        ]
        opening_bal = closing_bal - net_burn
    elif net_burn > 0:
        txs = [
            {
                "date": date(2026, 1, 15),
                "description": "Credit",
                "debit": Decimal("0"),
                "credit": net_burn,
                "balance": closing_bal,
                "source_row": 5,
            }
        ]
        opening_bal = closing_bal - net_burn
    else:
        opening_bal = closing_bal

    data = _make_statement_data(
        opening_balance=opening_bal,
        closing_balance=closing_bal,
        transactions=txs,
    )

    result = build_bank_projections(data, months=3)
    runway = result["runway"]

    assert runway["status"] == "available"
    assert runway["value"] == expected_runway
    assert runway["reason"] is None


def test_negative_projected_balances_preserved_not_clamped():
    """Negative projected balances must be preserved rather than clamped to zero."""
    # Closing balance 1000, 3-month net -6000 -> -2000/month
    txs = [
        {
            "date": date(2026, 1, 15),
            "description": "Burn",
            "debit": Decimal("6000"),
            "credit": Decimal("0"),
            "balance": Decimal("1000"),
            "source_row": 5,
        }
    ]
    data = _make_statement_data(
        opening_balance=Decimal("7000"),
        closing_balance=Decimal("1000"),
        transactions=txs,
    )

    result = build_bank_projections(data, months=3)
    points = result["points"]

    # Month 1: 1000 - 2000 = -1000.00
    # Month 2: 1000 - 4000 = -3000.00
    # Month 3: 1000 - 6000 = -5000.00
    assert points[0]["expected_balance"] == Decimal("-1000.00")
    assert points[1]["expected_balance"] == Decimal("-3000.00")
    assert points[2]["expected_balance"] == Decimal("-5000.00")


def test_positive_but_tiny_flow_that_rounds_to_zero_for_display():
    """Exact flow check prevents division by zero or misclassification when net flow is tiny."""
    # Closing balance 10000, net flow +1 over 3 months -> +0.333... per month
    txs = [
        {
            "date": date(2026, 1, 15),
            "description": "Tiny inflow",
            "debit": Decimal("0"),
            "credit": Decimal("1"),
            "balance": Decimal("10001"),
            "source_row": 5,
        }
    ]
    data = _make_statement_data(
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("10001"),
        transactions=txs,
    )

    result = build_bank_projections(data, months=3)
    runway = result["runway"]

    # Because N > 0, it is not depleting even though 1/3 rounds to 0.33
    assert runway["status"] == "unavailable"
    assert runway["reason"] == "not_depleting"
    assert runway["value"] is None


def test_fractional_division_by_three_and_half_up_ties():
    """Verify exact direct computation with ROUND_HALF_UP ties without drift."""
    # Closing balance 1000, net flow -1 over 3 months
    # k=1: 1000 - 1/3 = 999.6666... -> rounds to 999.67
    # k=2: 1000 - 2/3 = 999.3333... -> rounds to 999.33
    # k=3: 1000 - 3/3 = 999.00 -> rounds to 999.00
    txs = [
        {
            "date": date(2026, 1, 15),
            "description": "Debit",
            "debit": Decimal("1"),
            "credit": Decimal("0"),
            "balance": Decimal("999"),
            "source_row": 5,
        }
    ]
    data = _make_statement_data(
        opening_balance=Decimal("1000"),
        closing_balance=Decimal("999"),
        transactions=txs,
    )

    result = build_bank_projections(data, months=3)
    points = result["points"]

    assert points[0]["expected_balance"] == Decimal("998.67")  # 999 - 0.333...
    assert points[1]["expected_balance"] == Decimal("998.33")  # 999 - 0.666...
    assert points[2]["expected_balance"] == Decimal("998.00")  # 999 - 1.000


@pytest.mark.parametrize("m", [1, 3, 6])
def test_valid_months_parameter_range(m):
    """Months 1, 3, 6 produce matching numbers of projection points."""
    data = _make_worked_synthetic_statement()
    result = build_bank_projections(data, months=m)

    assert len(result["points"]) == m
    assert result["points"][0]["month"] == "2026-04"


@pytest.mark.parametrize(
    "bad_months",
    [0, 7, -1, 10, True, False, 3.5, "3", None, []],
)
def test_invalid_months_parameter_raises_value_error(bad_months):
    """Months parameter outside [1, 6] or non-integer type raises ValueError."""
    data = _make_worked_synthetic_statement()

    with pytest.raises(ValueError) as exc_info:
        build_bank_projections(data, months=bad_months)

    assert "months must be an integer between 1 and 6" in str(exc_info.value)


def test_determinism_and_immutable_input():
    """Calling build_bank_projections repeatedly gives identical outputs without mutating inputs."""
    data = _make_worked_synthetic_statement()
    clone = deepcopy(data)

    res1 = build_bank_projections(data, months=3)
    res2 = build_bank_projections(data, months=3)

    assert res1 == res2
    assert data == clone


def test_calendar_rollover_in_projection_months():
    """Projection points cross the calendar year boundary smoothly."""
    data = _make_statement_data(
        period_start=date(2025, 9, 1),
        period_end=date(2025, 11, 30),
        opening_balance=Decimal("5000"),
        closing_balance=Decimal("5000"),
        transactions=[],
    )

    result = build_bank_projections(data, months=4)
    months = [pt["month"] for pt in result["points"]]

    assert months == ["2025-12", "2026-01", "2026-02", "2026-03"]


def test_source_refs_deduplication_and_sorting():
    """Source rows in source_refs are sorted and contain no duplicates."""
    data = _make_worked_synthetic_statement()
    result = build_bank_projections(data, months=3)

    ref = result["source_refs"][0]
    rows = ref["source_rows"]
    paths = ref["field_paths"]

    # Check rows are strictly sorted and unique
    assert rows == sorted(list(set(rows)))
    # Check field paths contain no duplicates
    assert len(paths) == len(set(paths))
    assert "closing_balance" in paths
    assert "period_start" in paths
    assert "period_end" in paths


# -----------------------------------------------------------------------------
# Additional White-Box & Boundary Coverage Tests
# -----------------------------------------------------------------------------


def test_integer_monetary_values_accepted_and_converted_to_decimal():
    """Exact int balances and transaction amounts are accepted and converted to Decimal."""
    txs = [
        {
            "date": date(2026, 1, 15),
            "description": "Integer credit",
            "debit": 0,
            "credit": 3000,
            "balance": 13000,
            "source_row": 5,
        },
        {
            "date": date(2026, 3, 20),
            "description": "Integer debit",
            "debit": 6000,
            "credit": 0,
            "balance": 7000,
            "source_row": 6,
        },
    ]
    data = _make_statement_data(
        opening_balance=10000,
        closing_balance=7000,
        transactions=txs,
    )

    result = build_bank_projections(data, months=2)
    assert result["points"][0]["expected_balance"] == Decimal("6000.00")
    assert result["points"][1]["expected_balance"] == Decimal("5000.00")
    assert result["runway"]["value"] == Decimal("7.00")


def test_empty_transactions_with_mismatched_balances_raises_not_ready():
    """Zero transactions with opening_balance != closing_balance raises projection_not_ready."""
    data = _make_statement_data(
        opening_balance=Decimal("10000"),
        closing_balance=Decimal("9000"),
        transactions=[],
    )

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


@pytest.mark.parametrize("bad_data", [None, [], "not-a-dict", 123])
def test_non_dict_statement_data_raises_not_ready(bad_data):
    """Non-dictionary statement_data raises projection_not_ready."""
    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(bad_data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


def test_invalid_uuid_string_in_source_metadata_raises_not_ready():
    """Malformed document_id string raises projection_not_ready."""
    data = _make_statement_data(document_id="not-a-valid-uuid")

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


def test_non_string_sheet_name_coerced():
    """Non-string sheet_name coerces cleanly to string."""
    data = _make_statement_data(sheet_name=123)

    history = prepare_projection_history(data)
    assert history.sheet_name == "123"


def test_non_dict_source_locations_rejected_by_reconciliation():
    """Non-dict source_locations is safely normalized locally and caught by reconciliation."""
    data = _make_statement_data()
    data["source_locations"] = ["unexpected", "list"]

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


def test_non_dict_transaction_entry_raises_not_ready():
    """Non-dict element inside transactions raises projection_not_ready."""
    data = _make_statement_data(transactions=["not-a-dict"])

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


@pytest.mark.parametrize("bad_date", [None, "2026-01-15", True, 20260115])
def test_invalid_transaction_date_type_raises_not_ready(bad_date):
    """Non-date or boolean transaction date raises projection_not_ready."""
    data = _make_statement_data(
        transactions=[
            {
                "date": bad_date,
                "description": "Bad date",
                "debit": Decimal("0"),
                "credit": Decimal("100"),
                "balance": Decimal("10100"),
                "source_row": 5,
            }
        ]
    )

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


@pytest.mark.parametrize("missing_field", ["debit", "credit", "balance"])
def test_none_transaction_amount_raises_not_ready(missing_field):
    """Missing or None debit, credit, or balance in transaction raises projection_not_ready."""
    tx = {
        "date": date(2026, 1, 15),
        "description": "Missing amount",
        "debit": Decimal("0"),
        "credit": Decimal("100"),
        "balance": Decimal("10100"),
        "source_row": 5,
    }
    tx[missing_field] = None
    data = _make_statement_data(transactions=[tx])

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


@pytest.mark.parametrize("bad_row", [None, 0, -5, True, "5"])
def test_invalid_transaction_source_row_raises_not_ready(bad_row):
    """Missing, non-integer, boolean, or non-positive source_row raises projection_not_ready."""
    data = _make_statement_data(
        transactions=[
            {
                "date": date(2026, 1, 15),
                "description": "Bad row",
                "debit": Decimal("0"),
                "credit": Decimal("100"),
                "balance": Decimal("10100"),
                "source_row": bad_row,
            }
        ]
    )

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


def test_reconciliation_unavailable_from_invalid_opening_source_location_raises_not_ready():
    """If reused bank reconciliation returns unavailable (e.g. invalid opening source_row), raise projection_not_ready."""
    data = _make_statement_data(
        source_locations={
            "opening_balance": {"source_row": -1},
            "closing_balance": {"source_row": 8},
        }
    )

    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data)

    assert exc_info.value.code == CODE_PROJECTION_NOT_READY


def test_zero_closing_balance_with_positive_net_flow_has_zero_runway():
    """Closing balance == 0 with net_flow >= 0 still reports 0.00 months runway (not not_depleting)."""
    txs = [
        {
            "date": date(2026, 1, 15),
            "description": "Recovery inflow",
            "debit": Decimal("0"),
            "credit": Decimal("500"),
            "balance": Decimal("0"),
            "source_row": 5,
        }
    ]
    data = _make_statement_data(
        opening_balance=Decimal("-500"),
        closing_balance=Decimal("0"),
        transactions=txs,
    )

    result = build_bank_projections(data, months=3)
    runway = result["runway"]
    assert runway["status"] == "available"
    assert runway["value"] == Decimal("0.00")
    assert runway["reason"] is None


def test_unmapped_non_list_or_non_dict_row_raises_not_ready():
    """Malformed unmapped structure in statement_data raises projection_not_ready."""
    data_bad_unmapped = _make_statement_data()
    data_bad_unmapped["unmapped"] = "not-a-list"
    with pytest.raises(ProjectionUnavailable) as exc_info:
        prepare_projection_history(data_bad_unmapped)
    assert exc_info.value.code == CODE_PROJECTION_NOT_READY

    data_bad_entry = _make_statement_data()
    data_bad_entry["unmapped"] = ["not-a-dict"]
    with pytest.raises(ProjectionUnavailable) as exc_info2:
        prepare_projection_history(data_bad_entry)
    assert exc_info2.value.code == CODE_PROJECTION_NOT_READY


def test_unmapped_non_row_loss_reason_ignored_and_empty_amounts_precision():
    """Benign unmapped reasons (e.g. footer_or_summary_row) do not block projections, and empty numeric precision defaults safely."""
    from app.analysis.projections import _calculation_precision

    assert (
        _calculation_precision({"opening_balance": None, "closing_balance": None}) == 38
    )

    data = _make_statement_data()
    data["unmapped"] = [
        {
            "source_row": 9,
            "raw_label": "Total",
            "raw_value": "13000",
            "reason": "footer_or_summary_row",
        }
    ]
    result = build_bank_projections(data, months=3)
    assert len(result["points"]) == 3
