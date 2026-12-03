"""Tests for Rashi's 5 scoped bank analysis tools wired into AI tools and chatbot."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.ai.chatbot import chat_with_workspace
from app.ai.providers.groq_provider import GroqProvider, GroqResponse, ToolCall
from app.ai.tools import FINANCIAL_TOOLS, execute_tool
from app.core.config import get_settings


def _sample_statement() -> dict[str, Any]:
    return {
        "currency": "INR",
        "opening_balance": "50000.00",
        "closing_balance": "129351.00",
        "period_start": "2026-09-01",
        "period_end": "2026-11-30",
        "source_metadata": {"document_id": "doc-bank-123", "sheet_name": "Statement"},
        "transactions": [
            {
                "date": "2026-09-01",
                "description": "ACME CORP SALARY",
                "credit": "80000.00",
                "debit": "0",
                "source_row": 2,
            },
            {
                "date": "2026-09-05",
                "description": "RENT PAYMENT",
                "credit": "0",
                "debit": "20000.00",
                "source_row": 3,
            },
            {
                "date": "2026-09-10",
                "description": "NETFLIX SUBSCRIPTION",
                "credit": "0",
                "debit": "649.00",
                "source_row": 4,
            },
            {
                "date": "2026-09-12",
                "description": "ZOMATO ORDER",
                "credit": "0",
                "debit": "450.00",
                "source_row": 5,
            },
            {
                "date": "2026-09-12",
                "description": "ZOMATO ORDER",
                "credit": "0",
                "debit": "450.00",
                "source_row": 6,
            },
            {
                "date": "2026-10-01",
                "description": "ACME CORP SALARY",
                "credit": "80000.00",
                "debit": "0",
                "source_row": 7,
            },
            {
                "date": "2026-10-05",
                "description": "RENT PAYMENT",
                "credit": "0",
                "debit": "20000.00",
                "source_row": 8,
            },
            {
                "date": "2026-10-10",
                "description": "NETFLIX SUBSCRIPTION",
                "credit": "0",
                "debit": "649.00",
                "source_row": 9,
            },
            {
                "date": "2026-10-20",
                "description": "LATE PAYMENT PENALTY FEE",
                "credit": "0",
                "debit": "1200.00",
                "source_row": 10,
            },
            {
                "date": "2026-11-01",
                "description": "ACME CORP SALARY",
                "credit": "80000.00",
                "debit": "0",
                "source_row": 11,
            },
            {
                "date": "2026-11-05",
                "description": "RENT PAYMENT",
                "credit": "0",
                "debit": "20000.00",
                "source_row": 12,
            },
            {
                "date": "2026-11-10",
                "description": "NETFLIX SUBSCRIPTION",
                "credit": "0",
                "debit": "649.00",
                "source_row": 13,
            },
            {
                "date": "2026-11-18",
                "description": "LUXURY ELECTRONICS PURCHASE",
                "credit": "0",
                "debit": "95000.00",
                "source_row": 14,
            },
        ],
    }


class _OfflineProvider(GroqProvider):
    @property
    def is_configured(self) -> bool:
        return False


class _ScriptedToolProvider(GroqProvider):
    def __init__(self, tool_name: str) -> None:
        self._tool_name = tool_name
        self._calls = 0

    @property
    def is_configured(self) -> bool:
        return True

    async def generate(self, **kwargs: Any) -> GroqResponse:
        self._calls += 1
        if self._calls == 1:
            return GroqResponse(
                content=None,
                tool_calls=[ToolCall(id="call_1", name=self._tool_name, arguments={})],
                finish_reason="tool_calls",
            )
        return GroqResponse(
            content={
                "bank_monthly_cash_flow": "Your monthly cash flow shows September credits of INR 80000.00.",
                "bank_duplicate_transactions": "I found 1 potential duplicate group of INR 450.00.",
                "bank_recurring_transactions": "I detected 3 recurring streams, including INR 80000.00 salary.",
                "bank_spending_categories": "Food and Groceries totaled INR 900.00.",
                "bank_unusual_transactions": "I flagged 2 unusual transactions, including INR 1200.00.",
            }.get(self._tool_name, "Summary ready."),
            tool_calls=[],
            finish_reason="stop",
        )


def test_new_scoped_tools_registered_and_executable() -> None:
    tool_names = {t["function"]["name"] for t in FINANCIAL_TOOLS}
    expected = {
        "bank_monthly_cash_flow",
        "bank_duplicate_transactions",
        "bank_recurring_transactions",
        "bank_spending_categories",
        "bank_unusual_transactions",
    }
    assert expected <= tool_names

    data = _sample_statement()
    for name in expected:
        res = execute_tool(name, {}, data)
        assert res.status == "available"
        assert res.report is not None
        assert res.calculation_id.startswith("bank.")


@pytest.mark.parametrize(
    ("tool_name", "expected_substring"),
    [
        ("bank_monthly_cash_flow", "80000.00"),
        ("bank_duplicate_transactions", "450.00"),
        ("bank_recurring_transactions", "3 recurring streams"),
        ("bank_spending_categories", "Food and Groceries"),
        ("bank_unusual_transactions", "1200.00"),
    ],
)
def test_chat_with_scoped_tools_normal_mode(
    monkeypatch: pytest.MonkeyPatch,
    tool_name: str,
    expected_substring: str,
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    resp = asyncio.run(
        chat_with_workspace(
            "Analyze this statement",
            _sample_statement(),
            provider=_ScriptedToolProvider(tool_name),
        )
    )
    assert expected_substring in resp.text
    assert resp.calculation_ids
    assert resp.source_refs


@pytest.mark.parametrize(
    ("prompt", "expected_substring"),
    [
        ("Show my monthly cash flow", "2026-09"),
        ("Are there any duplicate transactions?", "potential duplicate group 1"),
        ("List my recurring subscriptions", "recurring stream 1"),
        ("Show my spending categories", "Food and Groceries"),
        ("Flag any unusual transactions", "statement transaction"),
    ],
)
def test_chat_scoped_tools_offline_and_strict_modes(
    monkeypatch: pytest.MonkeyPatch,
    prompt: str,
    expected_substring: str,
) -> None:
    # Offline mode
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    offline_resp = asyncio.run(
        chat_with_workspace(
            prompt,
            _sample_statement(),
            provider=_OfflineProvider(),
        )
    )
    assert expected_substring in offline_resp.text
    assert offline_resp.calculation_ids

    # Strict mode
    monkeypatch.setattr(get_settings(), "number_guard_strict", True)
    strict_resp = asyncio.run(chat_with_workspace(prompt, _sample_statement()))
    assert expected_substring in strict_resp.text
    assert strict_resp.calculation_ids
    assert strict_resp.source_refs


def test_chat_scoped_tools_empty_findings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    clean_stmt = {
        "currency": "INR",
        "period_start": "2026-09-01",
        "period_end": "2026-09-30",
        "source_metadata": {"document_id": "doc-clean"},
        "transactions": [
            {
                "date": "2026-09-01",
                "description": "SALARY",
                "credit": "50000.00",
                "debit": "0",
                "source_row": 2,
            }
        ],
    }
    resp = asyncio.run(
        chat_with_workspace(
            "Check for duplicate transactions",
            clean_stmt,
            provider=_OfflineProvider(),
        )
    )
    assert "Potential duplicate groups: 0." in resp.text


def test_category_drilldown_and_bare_followup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    res = execute_tool(
        "bank_category_transactions",
        {"category": "Food and Groceries"},
        _sample_statement(),
    )
    assert res.status == "available"
    assert str(res.value) == "900.00"
    assert res.report is not None
    assert len(res.report["categories"][0]["transactions"]) == 2

    followup = asyncio.run(
        chat_with_workspace(
            "Yes, please",
            _sample_statement(),
            provider=_OfflineProvider(),
        )
    )
    assert "independently" in followup.text
    assert "Show my spending categories" in followup.text
