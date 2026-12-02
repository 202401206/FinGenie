"""Tests for Agentic AI capabilities: memory, projections, query, month comparison, simulation."""

from __future__ import annotations

import asyncio
from decimal import Decimal
from typing import Any

import pytest

from app.ai.chatbot import _collect_verification_evidence, chat_with_workspace
from app.ai.memory import AgentSession
from app.ai.number_guard import verify_tool_results_text
from app.ai.providers.groq_provider import GroqProvider, GroqResponse
from app.ai.tools import FINANCIAL_TOOLS, execute_tool
from app.core.config import get_settings


def _agent_statement() -> dict[str, Any]:
    raw = [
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
            "date": "2026-10-01",
            "description": "ACME CORP SALARY",
            "credit": "80000.00",
            "debit": "0",
            "source_row": 6,
        },
        {
            "date": "2026-10-05",
            "description": "RENT PAYMENT",
            "credit": "0",
            "debit": "20000.00",
            "source_row": 7,
        },
        {
            "date": "2026-10-10",
            "description": "NETFLIX SUBSCRIPTION",
            "credit": "0",
            "debit": "649.00",
            "source_row": 8,
        },
        {
            "date": "2026-11-01",
            "description": "ACME CORP SALARY",
            "credit": "80000.00",
            "debit": "0",
            "source_row": 9,
        },
        {
            "date": "2026-11-05",
            "description": "RENT PAYMENT",
            "credit": "0",
            "debit": "20000.00",
            "source_row": 10,
        },
        {
            "date": "2026-11-10",
            "description": "NETFLIX SUBSCRIPTION",
            "credit": "0",
            "debit": "649.00",
            "source_row": 11,
        },
        {
            "date": "2026-11-18",
            "description": "LUXURY ELECTRONICS PURCHASE",
            "credit": "0",
            "debit": "95000.00",
            "source_row": 12,
        },
    ]
    bal = Decimal("50000.00")
    for tx in raw:
        bal = bal + Decimal(tx["credit"]) - Decimal(tx["debit"])
        tx["balance"] = str(bal)
    return {
        "currency": "INR",
        "opening_balance": "50000.00",
        "closing_balance": str(bal),
        "period_start": "2026-09-01",
        "period_end": "2026-11-30",
        "source_metadata": {
            "document_id": "11111111-1111-1111-1111-111111111111",
            "sheet_name": "Statement",
        },
        "transactions": raw,
    }


def test_agentic_tools_registered_and_accurate() -> None:
    names = {t["function"]["name"] for t in FINANCIAL_TOOLS}
    assert {
        "bank_projections",
        "bank_query_transactions",
        "bank_compare_months",
        "bank_simulate_scenario",
    } <= names

    data = _agent_statement()

    # 1. Projections
    proj = execute_tool("bank_projections", {"months": 3}, data)
    assert proj.status == "available"
    assert proj.report is not None

    # 2. Query transactions
    q = execute_tool(
        "bank_query_transactions",
        {"keyword": "netflix", "direction": "debit"},
        data,
    )
    assert q.value == Decimal("1947.00")
    assert q.report is not None and q.report["match_count"] == 3

    # 3. Compare months
    cmp = execute_tool(
        "bank_compare_months",
        {"month_a": "2026-10", "month_b": "2026-11"},
        data,
    )
    assert cmp.status == "available"
    assert cmp.value == Decimal("-95000.00")

    # 4. Simulate scenario (cancel Netflix)
    sim = execute_tool(
        "bank_simulate_scenario",
        {"cancel_keyword": "Netflix"},
        data,
    )
    assert sim.value == Decimal("1947.00")
    assert sim.report is not None
    assert sim.report["projected_net_cash_flow"] == "84550.00"

    # 5. Financial calculator (safe AST Decimal math)
    calc = execute_tool(
        "financial_calculator",
        {
            "expression": "(240000 - 157397) / 240000 * 100",
            "unit": "percent",
            "label": "savings_rate",
        },
        data,
    )
    assert calc.status == "available"
    assert calc.value == Decimal("34.42")
    assert calc.unit == "percent"

    # 6. Full workspace audit (Bank Statement)
    audit = execute_tool("workspace_full_audit", {}, data)
    assert audit.status == "available"
    assert audit.report is not None
    assert audit.report["kpis"]["savings_rate_percent"] == "34.42"
    assert audit.report["recurring_streams_count"] == 3
    assert audit.report["projections"]["status"] == "available"


def test_evidence_flattening_verifies_grounded_prose_and_blocks_hallucinations() -> (
    None
):
    data = _agent_statement()
    spending = execute_tool("bank_spending_categories", {}, data)
    evidence = _collect_verification_evidence([spending])

    good_text = "Your Shopping spend is INR 95000.00 (60.36%), while Food and Groceries is INR 450.00."
    assert verify_tool_results_text(good_text, evidence).valid

    bad_text = "Your Shopping spend is INR 99999.00."
    assert not verify_tool_results_text(bad_text, evidence).valid


def test_agent_session_passes_history_when_provided(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    seen_messages: list[list[dict[str, Any]]] = []

    class _CapturingProvider(GroqProvider):
        @property
        def is_configured(self) -> bool:
            return True

        async def generate(self, **kwargs: Any) -> GroqResponse:
            seen_messages.append(kwargs["messages"])
            return GroqResponse(
                content="Sure! Based on your earlier check, here is your summary.",
                tool_calls=[],
                finish_reason="stop",
            )

    session = AgentSession(max_turns=5)
    session.add_turn(
        "Did I save money?",
        "Yes, your net cash flow is positive.",
    )
    resp = asyncio.run(
        chat_with_workspace(
            "What about my spending categories?",
            _agent_statement(),
            provider=_CapturingProvider(),
            history=session.messages,
        )
    )
    assert "earlier check" in resp.text
    roles = [m["role"] for m in seen_messages[0]]
    assert roles == ["system", "user", "assistant", "user"]
