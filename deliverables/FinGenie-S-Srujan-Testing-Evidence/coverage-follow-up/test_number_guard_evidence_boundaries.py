"""Verify reporting scope, citation shape, and structured response boundaries."""

import json
from datetime import date
from decimal import Decimal

import pytest

from app.ai.analysis_evidence import (
    DUPLICATES,
    MONTHLY,
    RECURRING,
    SPENDING,
    UNUSUAL,
    build_analysis_evidence,
)
from app.ai.claim_guard import verify_analysis_claims_response, verify_claims_response

CONTEXT = {
    "document_id": "synthetic-workspace",
    "period_start": date(2026, 1, 1),
    "period_end": date(2026, 3, 31),
}
MONTH = {"month": "2026-01", "total_debit": Decimal("2500"), "transaction_count": 1}


def report(calculation=MONTHLY, **fields):
    return {
        "calculation_id": calculation,
        "status": "available",
        "currency": "INR",
    } | fields


@pytest.mark.parametrize(
    "context",
    [
        {"document_id": ""},
        {"period_start": None},
        {"period_end": "20260331"},
        {"period_start": "2026-04-01"},
    ],
    ids=["missing-document", "missing-start", "noncanonical-end", "reversed-period"],
)
def test_analysis_evidence_requires_a_document_and_valid_period(context):
    with pytest.raises(ValueError, match="ordered reporting dates"):
        build_analysis_evidence(report(months=[MONTH]), **(CONTEXT | context))


@pytest.mark.parametrize("calculation", [None, "bank.unrecognized.v1"])
def test_unrecognized_calculations_cannot_supply_evidence(calculation):
    with pytest.raises(ValueError, match="Unsupported bank analysis calculation"):
        build_analysis_evidence(report(calculation, months=[MONTH]), **CONTEXT)


@pytest.mark.parametrize(
    "refs",
    [
        {"document_id": CONTEXT["document_id"]},
        [{"document_id": CONTEXT["document_id"], "source_rows": [True]}],
        [{"document_id": CONTEXT["document_id"], "source_rows": [0]}],
        [
            {
                "document_id": CONTEXT["document_id"],
                "source_rows": [1],
                "field_paths": [1],
            }
        ],
        [{"document_id": CONTEXT["document_id"], "source_rows": [1], "sheet_name": 7}],
    ],
    ids=["non-list", "bool-row", "zero-row", "invalid-path", "invalid-sheet"],
)
def test_malformed_citations_exclude_only_the_affected_fact_group(refs):
    bundle = build_analysis_evidence(
        report(months=[MONTH | {"source_refs": refs}, MONTH | {"month": "2026-02"}]),
        **CONTEXT,
    )

    assert [fact.key for fact in bundle.facts] == [
        "2026-02/total_debit",
        "2026-02/transaction_count",
    ]


@pytest.mark.parametrize("currency", [None, "inr"])
def test_invalid_currency_keeps_counts_without_enabling_amounts(currency):
    bundle = build_analysis_evidence(
        report(currency=currency, months=[MONTH]), **CONTEXT
    )

    assert [fact.key for fact in bundle.facts] == ["2026-01/transaction_count"]


@pytest.mark.parametrize(
    "percentage", [Decimal("NaN"), Decimal("-1"), Decimal("100.01")]
)
def test_invalid_share_does_not_replace_a_grounded_category_amount(percentage):
    bundle = build_analysis_evidence(
        report(
            SPENDING,
            categories=[
                {
                    "category": "Shopping",
                    "percentage": percentage,
                    "amount": Decimal("25"),
                }
            ],
        ),
        **CONTEXT,
    )

    assert [fact.key for fact in bundle.facts] == ["Shopping/amount"]


@pytest.mark.parametrize(
    "calculation,field,row",
    [
        (MONTHLY, "months", MONTH | {"month": "January"}),
        (
            SPENDING,
            "categories",
            {"category": "Made-up category", "amount": Decimal("25")},
        ),
        (
            DUPLICATES,
            "duplicate_groups",
            {"group_id": "dup-group-0", "amount": Decimal("25")},
        ),
        (
            RECURRING,
            "recurring_streams",
            {"stream_id": 1, "total_amount": Decimal("25")},
        ),
        (
            UNUSUAL,
            "unusual_transactions",
            {"transaction_index": -1, "amount": Decimal("25")},
        ),
    ],
)
def test_unrecognized_report_keys_and_indices_emit_no_rendered_facts(
    calculation, field, row
):
    bundle = build_analysis_evidence(report(calculation, **{field: [row]}), **CONTEXT)

    assert not bundle.facts


@pytest.mark.parametrize(
    "from_month,to_month",
    [("2026-03", "2026-01"), ("2026-01", "2026-04"), ("2025-12", "2026-02")],
)
def test_out_of_scope_month_comparisons_and_averages_do_not_supply_facts(
    from_month, to_month
):
    bundle = build_analysis_evidence(
        report(
            months=[MONTH],
            month_over_month_changes=[
                {
                    "from_month": from_month,
                    "to_month": to_month,
                    "debit_change": Decimal("500"),
                }
            ],
            period_covered={"start_month": from_month, "end_month": to_month},
            average_monthly_expenses={"value": Decimal("500")},
        ),
        **CONTEXT,
    )

    assert [fact.key for fact in bundle.facts] == [
        "2026-01/total_debit",
        "2026-01/transaction_count",
    ]


@pytest.mark.parametrize(
    "content,reason",
    [
        ("", "Expected a nonempty JSON response"),
        ("x" * 20_001, "Expected a nonempty JSON response"),
        ('{"claims":[],"claims":[]}', "Malformed JSON or duplicate JSON keys."),
        (
            '{"claims":[],"comment":"extra"}',
            "The response must contain only a claims list.",
        ),
        ('{"claims":[]}', "Expected between 1 and 50 claims."),
        ('{"claims":[{"key":3}]}', "An analysis claim requires a string key."),
    ],
    ids=[
        "empty",
        "oversized",
        "duplicate-field",
        "extra-field",
        "no-claims",
        "non-string-key",
    ],
)
def test_scoped_provider_payload_must_obey_the_claims_envelope(content, reason):
    bundle = build_analysis_evidence(report(months=[MONTH]), **CONTEXT)

    result = verify_analysis_claims_response(content, bundle, finish_reason="stop")

    assert not result.valid
    assert result.text is None
    assert result.issues[0].reason.startswith(reason)


def test_optional_empty_scalar_answer_only_returns_a_clarification():
    content = json.dumps({"claims": []})
    allowed = verify_claims_response(
        content, (), finish_reason="stop", allow_empty=True
    )
    required = verify_claims_response(
        content, (), finish_reason="stop", allow_empty=True, require_all=True
    )

    assert (
        allowed.text
        == "I do not have a verified calculation that answers this question."
    )
    assert not required.valid
    assert required.text is None
