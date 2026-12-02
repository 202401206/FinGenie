"""Regression tests for structured claims about scoped bank analysis results."""

import json
from decimal import Decimal

import pytest

from app.ai.analysis_evidence import DUPLICATES, MONTHLY, RECURRING, SPENDING, UNUSUAL
from app.ai.claim_guard import verify_analysis_claims_response
from tests.ai.test_analysis_evidence import FOREIGN, evidence, source


def verify(payload, bundle, **kwargs):
    return verify_analysis_claims_response(
        json.dumps(payload), bundle, **({"finish_reason": "stop"} | kwargs)
    )


def test_strict_monthly_claims_reject_swapped_values_and_keep_citations():
    bundle = evidence(
        MONTHLY,
        months=[
            {
                "month": "2026-01",
                "total_debit": Decimal("800"),
                "source_refs": [source(6)],
            },
            {
                "month": "2026-02",
                "total_debit": Decimal("600"),
                "source_refs": [source(9)],
            },
        ],
    )
    jan, feb = bundle.facts
    claim = bundle.claim(feb)
    selected = verify({"claims": [claim]}, bundle)
    assert selected.text == "Total debits for 2026-02: INR 600."
    assert selected.analysis_facts == (feb,)
    assert selected.analysis_facts[0].source_refs[0].source_rows == (9,)
    assert not verify({"claims": [claim | {"value": jan.value}]}, bundle).valid


@pytest.mark.parametrize(
    ("calculation", "fields", "expected"),
    [
        (DUPLICATES, {"duplicate_groups_count": 2}, "Potential duplicate groups: 2."),
        (
            UNUSUAL,
            {"unusual_transactions_count": 1},
            "Transactions flagged for review: 1.",
        ),
        (
            SPENDING,
            {
                "categories": [
                    {"category": "Food and Groceries", "percentage": Decimal("25")}
                ]
            },
            "Share of categorized debit outflow for Food and Groceries: 25%.",
        ),
        (
            RECURRING,
            {
                "recurring_streams": [
                    {"stream_id": "rec-stream-1", "expected_next_date": "2026-04-15"}
                ]
            },
            "Expected next date for recurring stream 1: 2026-04-15.",
        ),
    ],
)
def test_structured_bank_claim_is_rendered_from_evidence(calculation, fields, expected):
    bundle = evidence(calculation, **fields)
    claim = bundle.claim(bundle.facts[0])
    assert verify({"claims": [claim]}, bundle, require_all=True).text == expected
    assert not verify({"claims": [claim | {"value": "9999"}]}, bundle).valid


@pytest.mark.parametrize(
    "bad_fields",
    [
        {"document_id": str(FOREIGN)},
        {"period_start": "2025-01-01"},
        {"calculation_id": SPENDING},
        {"unit": "INR"},
        {"value": 1},
        {"extra": "unverified prose"},
    ],
)
def test_mismatched_claim_context_is_rejected(bad_fields):
    bundle = evidence(DUPLICATES, duplicate_groups_count=1)
    claim = bundle.claim(bundle.facts[0])
    assert not verify({"claims": [claim | bad_fields]}, bundle).valid


def test_incomplete_duplicate_or_unavailable_claims_are_rejected():
    bundle = evidence(
        DUPLICATES, duplicate_groups_count=1, duplicate_transactions_count=2
    )
    claim = bundle.claim(bundle.facts[0])
    assert not verify({"claims": [claim]}, bundle, require_all=True).valid
    assert not verify({"claims": [claim]}, bundle, finish_reason="length").valid
    assert not verify({"claims": [claim]}, bundle, has_tool_calls=True).valid
    assert not verify({"claims": [claim, claim]}, bundle).valid
    unavailable = evidence(DUPLICATES, status="unavailable", duplicate_groups_count=1)
    assert not verify({"claims": [claim]}, unavailable).valid
