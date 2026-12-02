"""Unit tests for the AI Summary engine."""

import json
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from pydantic import SecretStr

from app.ai.providers.groq_provider import GroqProvider, GroqResponse
from app.ai.summary import generate_summary
from app.core.config import Settings, get_settings


def load_fixture(filename: str) -> dict:
    repo_root = Path(__file__).resolve().parents[3]
    fixture_path = repo_root / "contracts" / "examples" / filename
    with open(fixture_path, encoding="utf-8") as f:
        return json.load(f)


@pytest.mark.anyio
async def test_bank_summary_offline_fallback() -> None:
    data = load_fixture("bank-statement.json")
    unconfigured_settings = Settings(groq_api_key=None)
    provider = GroqProvider(settings=unconfigured_settings)

    summary = await generate_summary(data, provider=provider)

    assert "5000" in summary.text
    assert "2500" in summary.text
    assert "12500" in summary.text
    assert summary.disclaimer == "This is not financial advice."
    assert "bank.total_credit.v1" in summary.calculation_ids
    assert "bank.net_cash_flow.v1" in summary.calculation_ids
    assert len(summary.source_refs) == 1
    # Rows 6 (salary), 7 (rent), 8 (groceries), 9 (closing balance)
    assert 6 in summary.source_refs[0].source_rows
    assert 7 in summary.source_refs[0].source_rows
    assert 8 in summary.source_refs[0].source_rows


@pytest.mark.anyio
@pytest.mark.parametrize(
    "fixture,draft,expected",
    [
        (
            "bank-statement.json",
            "Total credits were INR 2500 and total debits were INR 5000.",
            [
                "total credits were INR 5000",
                "total debits were INR 2500",
                "Net cash flow was INR 2500",
                "closing balance was INR 12500",
            ],
        ),
        (
            "balance-sheet.json",
            "The company has a strong balance sheet.",
            ["Working capital was INR 7000000", "current ratio was 1.875"],
        ),
    ],
)
async def test_regular_summary_keeps_values_with_their_labels(
    monkeypatch, fixture, draft, expected
):
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    provider = GroqProvider(settings=Settings(groq_api_key=SecretStr("mock-key")))
    generate = AsyncMock(return_value=GroqResponse(content=draft))
    monkeypatch.setattr(provider, "generate", generate)

    summary = await generate_summary(load_fixture(fixture), provider=provider)

    for label_and_value in expected:
        assert label_and_value in summary.text
    assert summary.calculation_ids
    assert summary.source_refs
    generate.assert_not_awaited()


@pytest.mark.anyio
async def test_balance_sheet_summary_balanced() -> None:
    data = load_fixture("balance-sheet.json")
    unconfigured_settings = Settings(groq_api_key=None)
    provider = GroqProvider(settings=unconfigured_settings)

    summary = await generate_summary(data, provider=provider)

    assert "reconciled and balanced" in summary.text
    assert "7000000" in summary.text
    assert "1.88" in summary.text or "1.875" in summary.text
    assert summary.disclaimer == "This is not financial advice."
    assert "balance_sheet.working_capital.v1" in summary.calculation_ids
    assert "balance_sheet.current_ratio.v1" in summary.calculation_ids


@pytest.mark.anyio
async def test_balance_sheet_unreliable_warning() -> None:
    data = load_fixture("balance-sheet.json")
    # Tamper with total assets so Assets != Liabilities + Equity
    tampered_data = dict(data)
    tampered_data["assets"] = dict(data["assets"])
    tampered_data["assets"]["total"] = 999  # Should be 300

    unconfigured_settings = Settings(groq_api_key=None)
    provider = GroqProvider(settings=unconfigured_settings)

    summary = await generate_summary(tampered_data, provider=provider)

    assert "Warning: This balance sheet is unreliable" in summary.text
    assert summary.disclaimer == "This is not financial advice."


@pytest.mark.anyio
async def test_unsupported_document_type() -> None:
    with pytest.raises(ValueError, match="Unsupported or unrecognized"):
        await generate_summary({"random_key": "some_data"})


@pytest.mark.anyio
async def test_regular_summary_labels_missing_values_as_unavailable(monkeypatch):
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    data = load_fixture("bank-statement.json")
    data["closing_balance"] = None

    summary = await generate_summary(data)

    assert "closing balance was unavailable" in summary.text
    assert "bank.closing_balance.v1" not in summary.calculation_ids
