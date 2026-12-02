"""Precision and incomplete-history regressions from the PR 32 review."""

from copy import deepcopy
from datetime import date
from decimal import ROUND_DOWN, Decimal, Inexact, localcontext
from uuid import uuid4

import pytest

from app.analysis.projections import (
    CODE_PROJECTION_NOT_READY,
    ProjectionUnavailable,
    build_bank_projections,
    prepare_projection_history,
)
from app.db.parsed_models import ParsedBankStatement


def statement(opening, closing, credit="0", debit="0"):
    """Use the same exact-number model as the owned reader, not a float fixture."""
    return ParsedBankStatement.model_validate(
        {
            "bank": None,
            "account_holder": None,
            "account_type": None,
            "currency": "INR",
            "period_start": date(2026, 1, 1),
            "period_end": date(2026, 3, 31),
            "opening_balance": Decimal(opening),
            "closing_balance": Decimal(closing),
            "transactions": [
                {
                    "date": date(2026, 1, 15),
                    "description": "Synthetic movement",
                    "debit": Decimal(debit),
                    "credit": Decimal(credit),
                    "balance": Decimal(closing),
                    "source_row": 6,
                }
            ],
            "source_metadata": {"document_id": uuid4(), "sheet_name": None},
            "source_locations": {"closing_balance": {"source_row": 7}},
            "unmapped": [],
        }
    ).model_dump(mode="python")


def test_large_valid_amounts_project_without_quantize_failure():
    amount = "1000000000000000000000000000000"
    data = statement("0", amount, credit=amount)
    before = deepcopy(data)
    history = prepare_projection_history(data)
    result = build_bank_projections(data)
    assert history.window_net_flow == Decimal(amount)
    assert [point["expected_balance"] for point in result["points"]] == [
        Decimal("1333333333333333333333333333333.33"),
        Decimal("1666666666666666666666666666666.67"),
        Decimal("2000000000000000000000000000000.00"),
    ]
    assert data == before


def test_tiny_burn_with_large_balance_keeps_its_exact_sign_and_runway():
    data = statement(
        "10000000000000000000000000.0001",
        "10000000000000000000000000",
        debit="0.0001",
    )
    history = prepare_projection_history(data)
    result = build_bank_projections(data)
    assert history.window_net_flow == Decimal("-0.0001")
    assert result["runway"]["status"] == "available"
    assert result["runway"]["value"] == Decimal("300000000000000000000000000000.00")


def test_large_cancelling_flows_keep_small_net_and_round_half_cent_ties():
    data = statement("1", "1.015")
    data["transactions"] = [
        {
            "date": date(2026, 1, 10),
            "description": "Synthetic precise credit",
            "debit": Decimal("0"),
            "credit": Decimal("1000000000000000000000000000000.015"),
            "balance": Decimal("1000000000000000000000000000001.015"),
            "source_row": 6,
        },
        {
            "date": date(2026, 2, 10),
            "description": "Synthetic offsetting debit",
            "debit": Decimal("1000000000000000000000000000000"),
            "credit": Decimal("0"),
            "balance": Decimal("1.015"),
            "source_row": 7,
        },
    ]
    assert prepare_projection_history(data).window_net_flow == Decimal("0.015")
    result = build_bank_projections(data)
    assert [point["expected_balance"] for point in result["points"]] == [
        Decimal("1.02"),
        Decimal("1.03"),
        Decimal("1.03"),
    ]


def test_negative_half_cent_ties_round_away_from_zero():
    data = statement("-1", "-1.015", debit="0.015")
    result = build_bank_projections(data)
    assert [point["expected_balance"] for point in result["points"]] == [
        Decimal("-1.02"),
        Decimal("-1.03"),
        Decimal("-1.03"),
    ]
    assert result["runway"]["value"] == Decimal("0.00")


@pytest.mark.parametrize(
    "closing,credit,debit,status,value",
    [
        ("1.0001", "0.0001", "0", "unavailable", None),
        ("0.9999", "0", "0.0001", "available", Decimal("29997.00")),
    ],
)
def test_subcent_flows_are_not_classified_using_display_rounding(
    closing, credit, debit, status, value
):
    result = build_bank_projections(statement("1", closing, credit, debit))
    assert result["points"][0]["expected_balance"] == Decimal("1.00")
    assert result["runway"]["status"] == status
    assert result["runway"]["value"] == value


def test_caller_precision_rounding_traps_and_flags_survive_success_and_failure():
    amount = "1000000000000000000000000000000"
    data = statement("0", amount, credit=amount)
    with localcontext() as caller:
        caller.prec = 6
        caller.rounding = ROUND_DOWN
        caller.traps[Inexact] = True
        caller.clear_flags()
        before = caller.copy()
        assert prepare_projection_history(data).window_credit == Decimal(amount)
        result = build_bank_projections(data)
        assert result["points"][0]["expected_balance"] == Decimal(
            "1333333333333333333333333333333.33"
        )
        data["currency"] = None
        with pytest.raises(ProjectionUnavailable):
            build_bank_projections(data)
        assert caller.prec == before.prec
        assert caller.rounding == before.rounding
        assert caller.traps == before.traps
        assert caller.flags == before.flags


@pytest.mark.parametrize(
    "reason,label,value,allowed",
    [
        ("insufficient_columns_for_transaction", "Private adjustment", "500", False),
        ("invalid_or_missing_date", "Unknown entry", "500 adjustment", False),
        ("insufficient_columns_for_transaction", "Note", "500", False),
        ("invalid_or_missing_date", "Notice 25", "Private text", False),
        ("insufficient_columns_for_transaction", "Note", "Statement information", True),
        ("invalid_or_missing_date", "Notice", "Statement information", True),
    ],
)
def test_unresolved_rows_follow_existing_bank_coverage_rules(
    reason, label, value, allowed
):
    data = statement("100", "101", credit="1")
    data["unmapped"] = [
        {"source_row": 8, "raw_label": label, "raw_value": value, "reason": reason}
    ]
    before = deepcopy(data)
    if allowed:
        assert build_bank_projections(data)["points"]
    else:
        for calculate in (prepare_projection_history, build_bank_projections):
            with pytest.raises(ProjectionUnavailable) as error:
                calculate(data)
            assert error.value.code == CODE_PROJECTION_NOT_READY
            assert label not in error.value.message and value not in error.value.message
    assert data == before
