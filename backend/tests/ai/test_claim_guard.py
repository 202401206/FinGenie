"""Regression tests for metric-aware claims and safe response rendering."""

import json
from dataclasses import replace
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.ai.claim_guard import ClaimEvidence, verify_claims_response
from app.ai.number_guard import verify_tool_results_text


@pytest.fixture
def evidence():
    return [
        ClaimEvidence(
            name,
            Decimal(value),
            "INR",
            "available",
            "doc-a",
            "2026-10-01",
            "2026-10-31",
        )
        for name, value in [("bank_total_credit", "5000"), ("bank_total_debit", "2500")]
    ]


def claim(item, **changes):
    return (
        dict(
            metric=item.metric,
            value=str(item.value),
            unit=item.unit,
            document_id=item.document_id,
            period_start=item.period_start,
            period_end=item.period_end,
        )
        | changes
    )


def check(evidence, *claims, **kwargs):
    return verify_claims_response(
        json.dumps({"claims": list(claims)}),
        evidence,
        finish_reason=kwargs.get("finish_reason", "stop"),
        has_tool_calls=kwargs.get("has_tool_calls", False),
    )


def test_old_membership_gap_is_closed(evidence):
    old = [
        SimpleNamespace(value=e.value, unit=e.unit, status=e.status) for e in evidence
    ]
    assert verify_tool_results_text("Total debits: INR 5000.", old).valid
    result = check(evidence, claim(evidence[1], value="5000"))
    assert not result.valid
    assert result.text is None


def test_valid_claims_are_rendered_without_model_prose(evidence):
    result = check(evidence, *(claim(e) for e in evidence))
    assert result.valid
    assert result.text == (
        "Total credits (2026-10-01 to 2026-10-31): INR 5000.\n"
        "Total debits (2026-10-01 to 2026-10-31): INR 2500."
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"metric": "bank_total_debit"},
        {"metric": "profit"},
        {"value": "5500"},
        {"unit": "USD"},
        {"unit": "ratio"},
        {"document_id": "doc-b"},
        {"period_start": "2026-11-01"},
        {"period_end": "2026-11-30"},
        {"period_start": "2026-10-02"},
        {"period_end": "2026-10-30"},
        {"period_start": "20261001"},
        {"label": "Profit"},
        {"text": "You earned 5000"},
    ],
)
def test_wrong_context_value_and_extra_prose_are_rejected(evidence, changes):
    result = check(evidence, claim(evidence[0], **changes))
    assert not result.valid
    assert result.text is None


@pytest.mark.parametrize(
    "value",
    [
        5000,
        5000.0,
        True,
        None,
        "5e3",
        "5,000",
        "5k",
        "NaN",
        "Infinity",
        " 5000",
        "05000",
        "+5000",
        "5000" + "0" * 129,
    ],
)
def test_invalid_claim_value_formats(evidence, value):
    assert not check(evidence, claim(evidence[0], value=value)).valid


@pytest.mark.parametrize("value", ["5000", "5000.00"])
def test_decimal_equivalence(evidence, value):
    assert check(evidence, claim(evidence[0], value=value)).valid


@pytest.mark.parametrize(
    "value", [Decimal("-5000"), Decimal("0"), Decimal("5000.00000000000000000001")]
)
def test_sign_zero_and_decimal_precision(evidence, value):
    item = replace(evidence[0], value=value)
    assert check([item], claim(item)).valid
    assert not check([item], claim(item, value="5000.00000000000000000002")).valid


@pytest.mark.parametrize(
    "value",
    [None, True, 5000.0, "5000", Decimal("NaN"), Decimal("sNaN"), Decimal("Infinity")],
)
def test_invalid_evidence_never_authorizes_claim(evidence, value):
    assert not check([replace(evidence[0], value=value)], claim(evidence[0])).valid


@pytest.mark.parametrize("status", ["unavailable", "invalid", "missing", None])
def test_missing_metric_cannot_borrow_other_metrics_value(evidence, status):
    evidence[0] = replace(evidence[0], status=status, value=Decimal("2500"))
    assert not check(evidence, claim(evidence[0])).valid


@pytest.mark.parametrize(
    "finish_reason", ["length", "tool_calls", "content_filter", "error", None, ""]
)
def test_cutoff_with_correct_numbers_never_returns_text(evidence, finish_reason):
    result = check(evidence, claim(evidence[0]), finish_reason=finish_reason)
    assert not result.valid
    assert result.text is None


def test_pending_tools_never_returns_text(evidence):
    assert not check(evidence, claim(evidence[0]), has_tool_calls=True).valid


def test_one_bad_claim_rejects_entire_answer(evidence):
    result = check(evidence, claim(evidence[0]), claim(evidence[1], value="5000"))
    assert not result.valid
    assert result.text is None


def test_duplicate_claims_and_ambiguous_evidence(evidence):
    assert not check(evidence, claim(evidence[0]), claim(evidence[0])).valid
    assert not check(
        evidence + [replace(evidence[0], value=Decimal("6000"))], claim(evidence[0])
    ).valid


@pytest.mark.parametrize(
    "content",
    [
        "",
        "not json",
        "[]",
        "null",
        '{"claims": []}',
        '{"claims": [], "text": "hello"}',
        '{"claims": [], "claims": []}',
        '{"claims": [null]}',
        '{"claims": {}}',
        "[" * 2000,
        " " * 20001,
    ],
)
def test_malformed_and_ambiguous_payloads(evidence, content):
    result = verify_claims_response(content, evidence, finish_reason="stop")
    assert not result.valid
    assert result.text is None


@pytest.mark.parametrize(
    "changes",
    [
        {"period_start": "2026-02-30"},
        {"period_start": "2026-11-01"},
        {"period_end": None},
        {"document_id": ""},
        {"metric": "profit"},
        {"unit": "unknown"},
        {"unit": "ratio"},
        {"metric": []},
    ],
)
def test_invalid_evidence_metadata(evidence, changes):
    assert not check([replace(evidence[0], **changes)], claim(evidence[0])).valid


def test_unknown_evidence_object(evidence):
    assert not check([{}], claim(evidence[0])).valid


def test_ratio_uses_correct_label(evidence):
    ratio = replace(
        evidence[0],
        metric="balance_sheet_current_ratio",
        unit="ratio",
        value=Decimal("1.88"),
    )
    result = check([ratio], claim(ratio))
    assert result.valid
    assert result.text.startswith("Current ratio (")
    assert result.text.endswith(": 1.88.")
    assert not check([ratio], claim(ratio, unit="INR")).valid


def test_missing_claim_field(evidence):
    data = claim(evidence[0])
    del data["unit"]
    assert not check(evidence, data).valid


def test_duplicate_nested_key(evidence):
    content = json.dumps({"claims": [claim(evidence[0])]})
    content = content.replace('"value": "5000"', '"value": "5000", "value": "2500"')
    assert not verify_claims_response(content, evidence, finish_reason="stop").valid


def test_multiple_periods_do_not_share_values(evidence):
    november = replace(
        evidence[0],
        value=Decimal("6000"),
        period_start="2026-11-01",
        period_end="2026-11-30",
    )
    evidence.append(november)
    assert check(evidence, claim(november)).valid
    assert not check(evidence, claim(november, value="5000")).valid


def test_adapter_uses_actual_tool_results():
    from app.ai.claim_guard import evidence_from_tool_results
    from app.ai.tools import ToolResult

    tools = [
        ToolResult(
            name="bank_total_credit",
            value=Decimal("5000"),
            unit="INR",
            calculation_id="bank.total_credit.v1",
        )
    ]
    evidence = evidence_from_tool_results(
        tools, document_id="doc-a", period_start="2026-10-01", period_end="2026-10-31"
    )
    assert check(evidence, claim(evidence[0])).valid
    assert not check(evidence, claim(evidence[0], metric="bank_total_debit")).valid
    tools[0].status = "unavailable"
    evidence = evidence_from_tool_results(
        tools, document_id="doc-a", period_start="2026-10-01", period_end="2026-10-31"
    )
    assert not check(evidence, claim(evidence[0])).valid


def test_mixed_document_evidence_is_rejected(evidence):
    evidence.append(replace(evidence[0], document_id="doc-b"))
    assert not check(evidence, claim(evidence[0])).valid


@pytest.mark.parametrize("bad_evidence", [None, 5, "bad"])
def test_invalid_evidence_container(evidence, bad_evidence):
    assert not check(bad_evidence, claim(evidence[0])).valid


def test_claim_limit(evidence):
    assert not check(evidence, *[claim(evidence[0])] * 51).valid


@pytest.mark.parametrize(
    "filename,names",
    [
        (
            "bank-statement.json",
            [
                "bank_total_credit",
                "bank_total_debit",
                "bank_net_cash_flow",
                "bank_closing_balance",
            ],
        ),
        (
            "balance-sheet.json",
            [
                "balance_sheet_working_capital",
                "balance_sheet_current_ratio",
                "balance_sheet_verify_reconciliation",
            ],
        ),
    ],
)
def test_actual_kpis_to_tool_adapter_to_verified_answer(filename, names):
    from pathlib import Path

    from app.ai.claim_guard import evidence_from_tool_results
    from app.ai.tools import execute_tool

    data = json.loads(
        (
            Path(__file__).resolve().parents[3] / "contracts" / "examples" / filename
        ).read_text()
    )
    tools = [execute_tool(name, {}, data) for name in names]
    start = data.get("period_start", data.get("reporting_date"))
    end = data.get("period_end", data.get("reporting_date"))
    evidence = evidence_from_tool_results(
        tools,
        document_id=data["source_metadata"]["document_id"],
        period_start=start,
        period_end=end,
    )
    result = check(evidence, *(claim(item) for item in evidence))
    assert result.valid
    assert len(result.text.splitlines()) == len(names)
    # Citations and calculation IDs stay on the original results.
    assert all(tool.source_refs and tool.calculation_id for tool in tools)
