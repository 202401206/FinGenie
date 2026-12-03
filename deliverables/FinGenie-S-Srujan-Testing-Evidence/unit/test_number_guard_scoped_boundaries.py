"""Boundary checks for selecting and parsing the scoped Number Guard input."""

from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.ai.analysis_evidence import AnalysisEvidence, AnalysisFact
from app.ai.number_guard import verify_tool_results_text

FACT = AnalysisFact("2026-01/total_debit", "January debits", "2500", "INR", ())
EVIDENCE = AnalysisEvidence(
    "bank.monthly_cash_flow.v1",
    "synthetic-document",
    "2026-01-01",
    "2026-01-31",
    (FACT,),
)


def test_scoped_and_flat_evidence_cannot_be_mixed():
    flat = SimpleNamespace(status="available", value=Decimal("2500"), unit="INR")

    result = verify_tool_results_text(FACT.line, [flat], analysis_evidence=EVIDENCE)

    assert not result.valid
    assert result.issues[0].reason == "Use one evidence format per answer."


@pytest.mark.parametrize("text", [None, "x" * 20_001], ids=["not-text", "oversized"])
def test_scoped_verifier_rejects_invalid_input_before_matching_facts(text):
    result = verify_tool_results_text(text, (), analysis_evidence=EVIDENCE)

    assert not result.valid
    assert result.issues[0].reason == "Invalid analysis answer."
