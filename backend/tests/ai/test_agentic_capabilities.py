"""Tests for Agentic AI capabilities: memory, projections, query, month comparison, simulation."""

from __future__ import annotations

import asyncio
import json
from decimal import Decimal
from typing import Any

import pytest

from app.ai.chatbot import (
    AIValidationError,
    _collect_verification_evidence,
    chat_with_workspace,
)
from app.ai.memory import AgentSession
from app.ai.number_guard import verify_tool_results_text
from app.ai.providers.groq_provider import (
    GroqAPIError,
    GroqProvider,
    GroqResponse,
    ToolCall,
)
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
    (scenario_source,) = sim.source_refs
    assert scenario_source.source_rows == list(range(2, 13))
    assert "transactions[0].credit" in scenario_source.field_paths
    assert "transactions[2].description" in scenario_source.field_paths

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


class _ScriptedProvider:
    is_configured = True

    def __init__(self, *responses: GroqResponse | GroqAPIError) -> None:
        self.responses = iter(responses)
        self.messages_by_call: list[list[dict[str, Any]]] = []

    async def generate(
        self, *, messages: list[dict[str, Any]], **kwargs: Any
    ) -> GroqResponse:
        self.messages_by_call.append(list(messages))
        response = next(self.responses)
        if isinstance(response, GroqAPIError):
            raise response
        return response


def test_chat_rejects_figures_carried_over_from_history_without_evidence(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    unsupported_reply = "The current statement shows INR 99999.00."
    provider = _ScriptedProvider(
        *(GroqResponse(content=unsupported_reply) for _ in range(3))
    )
    history = [
        {"role": "user", "content": "What was the previous document's balance?"},
        {"role": "assistant", "content": "The balance was INR 99999.00."},
    ]

    with pytest.raises(AIValidationError, match="failed numeric verification"):
        asyncio.run(
            chat_with_workspace(
                "What about this document?",
                _agent_statement(),
                provider=provider,
                history=history,
            )
        )
    assert len(provider.messages_by_call) == 3
    assert provider.messages_by_call[0][1:3] == history


@pytest.mark.parametrize(
    "strict,prompt,provider_routes",
    [
        pytest.param(True, "Show monthly cash flow", False, id="strict"),
        pytest.param(False, "Show monthly cash flow", False, id="regular-direct"),
        pytest.param(
            False, "Break down my monthly cash flow", False, id="regular-suggestion"
        ),
        pytest.param(
            False,
            "Break down cash movements by calendar month",
            True,
            id="regular-tool-selected-by-model",
        ),
    ],
)
def test_chat_keeps_monthly_debits_with_their_own_month(
    monkeypatch: pytest.MonkeyPatch,
    strict: bool,
    prompt: str,
    provider_routes: bool,
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", strict)
    data = _agent_statement()
    wrong_reply = "October debits were INR 21099.00."
    provider = _ScriptedProvider()
    if provider_routes:
        provider = _ScriptedProvider(
            GroqResponse(
                tool_calls=[
                    ToolCall(
                        id="call_monthly", name="bank_monthly_cash_flow", arguments={}
                    )
                ],
                finish_reason="tool_calls",
            ),
            GroqResponse(content=wrong_reply),
        )

    response = asyncio.run(chat_with_workspace(prompt, data, provider=provider))

    lines = [line.removeprefix("- ") for line in response.text.splitlines()]
    assert "Total debits for 2026-09: INR 21099.00." in lines
    assert "Total debits for 2026-10: INR 20649.00." in lines
    assert "Total debits for 2026-10: INR 21099.00." not in lines
    assert wrong_reply not in response.text
    assert response.calculation_ids == ["bank.monthly_cash_flow.v1"]
    (source,) = response.source_refs
    assert source.document_id == data["source_metadata"]["document_id"]
    assert source.source_rows == list(range(2, 13))
    assert len(provider.messages_by_call) == (2 if provider_routes else 0)


@pytest.mark.parametrize(
    "tool_calls,bad_text,expected_lines",
    [
        pytest.param(
            [("bank_category_transactions", {"category": "Shopping"})],
            "Your food expenses were INR 95000.00.",
            ["Debit outflow for Shopping: INR 95000.00."],
            id="category-is-not-relabelled",
        ),
        pytest.param(
            [("bank_simulate_scenario", {"cancel_keyword": "Netflix"})],
            "Your actual net cash flow was INR 84550.00.",
            [
                "Assumption: remove debits matching netflix.",
                "Current net cash flow: INR 82603.00.",
                "Projected net cash flow: INR 84550.00.",
            ],
            id="scenario-is-labelled-as-projected",
        ),
        pytest.param(
            [("workspace_full_audit", {})],
            "October debits were INR 21099.00.",
            [
                "Savings rate: 34.42%.",
                "Total debits for 2026-10: INR 20649.00.",
                "Projected balance for 2026-12: INR 160137.33.",
            ],
            id="audit-keeps-month-and-projection-period",
        ),
        pytest.param(
            [("bank_monthly_cash_flow", {}), ("bank_closing_balance", {})],
            "October debits were INR 21099.00.",
            [
                "Total debits for 2026-10: INR 20649.00.",
                "Closing balance: INR 132603.00.",
            ],
            id="mixed-tools-keep-both-results",
        ),
        pytest.param(
            [("bank_query_transactions", {"keyword": "netflix", "direction": "debit"})],
            "Netflix debits total INR 3.",
            ["Matching transactions: 3.", "Total matching amount: INR 1947.00."],
            id="transaction-count-is-not-money",
        ),
        pytest.param(
            [("bank_projections", {"months": 3})],
            "The projected January balance is INR 160137.33.",
            [
                "Projected balance for 2026-12: INR 160137.33.",
                "Projected balance for 2027-01: INR 187671.67.",
            ],
            id="projection-keeps-period",
        ),
        pytest.param(
            [("bank_compare_months", {"month_a": "2026-10", "month_b": "2026-11"})],
            "October debits were INR 115649.00.",
            ["**2026-10**\nTotal credits: INR 80000.00.\nTotal debits: INR 20649.00."],
            id="comparison-keeps-period",
        ),
    ],
)
def test_chat_renders_calculated_values_in_their_own_context(
    monkeypatch: pytest.MonkeyPatch,
    tool_calls: list[tuple[str, dict[str, Any]]],
    bad_text: str,
    expected_lines: list[str],
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    data = _agent_statement()
    provider = _ScriptedProvider(
        GroqResponse(
            tool_calls=[
                ToolCall(id=f"call_{index}", name=name, arguments=args)
                for index, (name, args) in enumerate(tool_calls)
            ],
            finish_reason="tool_calls",
        ),
        GroqResponse(content=bad_text),
    )

    response = asyncio.run(
        chat_with_workspace("Analyze this statement.", data, provider)
    )

    for line in expected_lines:
        assert line in response.text
    assert bad_text not in response.text
    assert response.calculation_ids
    assert response.source_refs[0].document_id == data["source_metadata"]["document_id"]


@pytest.mark.parametrize(
    "final_response",
    [
        GroqResponse(content="October debits were INR 21099.00."),
        GroqAPIError(429, "Rate limited after the tool completed"),
    ],
    ids=["provider-answers", "provider-rate-limited"],
)
def test_chat_preserves_requested_month_after_monthly_tool(
    monkeypatch: pytest.MonkeyPatch, final_response: GroqResponse | GroqAPIError
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    provider = _ScriptedProvider(
        GroqResponse(
            tool_calls=[ToolCall("monthly", "bank_monthly_cash_flow", {})],
            finish_reason="tool_calls",
        ),
        final_response,
    )
    response = asyncio.run(
        chat_with_workspace(
            "What were my October cash flows?", _agent_statement(), provider
        )
    )

    assert "Total debits for 2026-10: INR 20649.00." in response.text
    assert "2026-09" not in response.text
    assert "2026-11" not in response.text
    (source,) = response.source_refs
    assert source.source_rows == [6, 7, 8]


def test_monthly_cash_flow_renders_every_month(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    data = _agent_statement()
    months = [f"2025-{month:02}" for month in range(1, 13)] + ["2026-01", "2026-02"]
    data.update(
        period_start="2025-01-01",
        period_end="2026-02-28",
        transactions=[
            {
                "date": f"{month}-10",
                "description": "Groceries",
                "credit": "0",
                "debit": str(100 + index),
                "source_row": index + 2,
            }
            for index, month in enumerate(months)
        ],
    )
    response = asyncio.run(
        chat_with_workspace("Show monthly cash flow", data, _ScriptedProvider())
    )

    for index, month in enumerate(months):
        assert f"Total debits for {month}: INR {100 + index}." in response.text
        assert f"Transaction count for {month}: 1." in response.text
    (source,) = response.source_refs
    assert source.source_rows == list(range(2, 16))


@pytest.mark.parametrize("recovers", [True, False])
def test_chat_rejects_truncated_drafts_and_corrections(
    monkeypatch: pytest.MonkeyPatch, recovers: bool
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    truncated = GroqResponse(
        content="Closing balance was INR 132603.00 and", finish_reason="length"
    )
    complete = "Closing balance was INR 132603.00."
    provider = _ScriptedProvider(
        GroqResponse(
            tool_calls=[ToolCall("closing", "bank_closing_balance", {})],
            finish_reason="tool_calls",
        ),
        truncated,
        truncated,
        GroqResponse(content=complete) if recovers else truncated,
    )

    if recovers:
        response = asyncio.run(
            chat_with_workspace(
                "Analyze the final entry on this statement.",
                _agent_statement(),
                provider,
            )
        )
        assert response.text == complete
    else:
        with pytest.raises(AIValidationError, match="incomplete"):
            asyncio.run(
                chat_with_workspace(
                    "Analyze the final entry on this statement.",
                    _agent_statement(),
                    provider,
                )
            )
    assert len(provider.messages_by_call) == 4


@pytest.mark.parametrize(
    "question,expected_months,expected_rows",
    [
        ("Show monthly cash flow for Oct.", ("2026-10",), [6, 7, 8]),
        ("Show monthly cash flow for Oct. 2026.", ("2026-10",), [6, 7, 8]),
        (
            "Show monthly cash flow from September through November.",
            ("2026-09", "2026-10", "2026-11"),
            list(range(2, 13)),
        ),
        (
            "Show monthly cash flow between Sept. and Nov.",
            ("2026-09", "2026-10", "2026-11"),
            list(range(2, 13)),
        ),
        (
            "Show monthly cash flow for 2026-09–2026-11.",
            ("2026-09", "2026-10", "2026-11"),
            list(range(2, 13)),
        ),
        (
            "Show monthly cash flow for Sep and Nov.",
            ("2026-09", "2026-11"),
            [2, 3, 4, 5, 9, 10, 11, 12],
        ),
    ],
)
def test_chat_interprets_month_abbreviations_and_inclusive_ranges(
    monkeypatch: pytest.MonkeyPatch,
    question: str,
    expected_months: tuple[str, ...],
    expected_rows: list[int],
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    provider = _ScriptedProvider(
        GroqResponse(
            tool_calls=[ToolCall("monthly", "bank_monthly_cash_flow", {})],
            finish_reason="tool_calls",
        ),
        GroqResponse(content="Here is your report."),
    )
    reply = asyncio.run(chat_with_workspace(question, _agent_statement(), provider))
    lines = [
        line.split(" for ", 1)[1].split(":", 1)[0]
        for line in reply.text.splitlines()
        if line.startswith("- Total debits for ")
    ]
    assert tuple(lines) == expected_months
    (source,) = reply.source_refs
    assert source.source_rows == expected_rows


@pytest.mark.parametrize(
    "question,expected_pair,expected_delta",
    [
        (
            "Compare September and October cash flow.",
            ("2026-09", "2026-10"),
            "450.00",
        ),
        (
            "Compare October with September cash flow.",
            ("2026-10", "2026-09"),
            "-450.00",
        ),
        (
            "Compare cash flow between Sep. and Nov.",
            ("2026-09", "2026-11"),
            "-94550.00",
        ),
    ],
)
def test_compare_months_uses_the_users_periods_and_order(
    monkeypatch: pytest.MonkeyPatch,
    question: str,
    expected_pair: tuple[str, str],
    expected_delta: str,
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    provider = _ScriptedProvider(
        GroqResponse(
            tool_calls=[
                ToolCall(
                    "compare",
                    "bank_compare_months",
                    {"month_a": "2026-10", "month_b": "2026-11"},
                )
            ],
            finish_reason="tool_calls",
        ),
        GroqResponse(content="Here is your comparison."),
    )
    reply = asyncio.run(chat_with_workspace(question, _agent_statement(), provider))

    assert [line for line in reply.text.splitlines() if line.startswith("**")] == [
        f"**{month}**" for month in expected_pair
    ]
    assert f"Change in net cash flow: INR {expected_delta}." in reply.text
    assert reply.calculation_ids == ["bank.compare_months.v1"]
    assistant_turn = provider.messages_by_call[1][-2]
    assert json.loads(assistant_turn["tool_calls"][0]["function"]["arguments"]) == {
        "month_a": expected_pair[0],
        "month_b": expected_pair[1],
    }


def test_compare_months_does_not_guess_a_missing_period(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    provider = _ScriptedProvider(
        GroqResponse(
            tool_calls=[
                ToolCall(
                    "compare",
                    "bank_compare_months",
                    {"month_a": "2026-10", "month_b": "2026-11"},
                )
            ],
            finish_reason="tool_calls",
        ),
    )
    reply = asyncio.run(
        chat_with_workspace("Compare Oct. cash flow.", _agent_statement(), provider)
    )

    assert "Which two months and years" in reply.text
    assert reply.calculation_ids == []
    assert reply.source_refs == []


@pytest.mark.parametrize(
    "question,calculation,expected",
    [
        (
            "How much did I spend on Netflix?",
            "bank.query_transactions.v1",
            ["keyword: netflix", "Total matching amount: INR 1947.00."],
        ),
        (
            'How much did I spend on "Netflix"?',
            "bank.query_transactions.v1",
            ["keyword: netflix", "Total matching amount: INR 1947.00."],
        ),
        (
            "How much did I spend on “Netflix”?",
            "bank.query_transactions.v1",
            ["keyword: netflix", "Total matching amount: INR 1947.00."],
        ),
        (
            "How much did I spend on groceries?",
            "bank.spending_categories.v1",
            ["Debit outflow for Food and Groceries: INR 450.00."],
        ),
        (
            "How much did I spend on groceries in September?",
            "bank.query_transactions.v1",
            [
                "category: food and groceries",
                "month: 2026-09",
                "Total matching amount: INR 450.00.",
            ],
        ),
        (
            "How much did I spend at Netflix in Oct.?",
            "bank.query_transactions.v1",
            [
                "keyword: netflix",
                "month: 2026-10",
                "Total matching amount: INR 649.00.",
            ],
        ),
        (
            "How much was my closing balance?",
            "bank.closing_balance.v1",
            ["Closing balance: INR 132603.00."],
        ),
    ],
)
def test_direct_financial_questions_use_the_requested_calculation(
    monkeypatch, question, calculation, expected
):
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    provider = _ScriptedProvider()

    response = asyncio.run(chat_with_workspace(question, _agent_statement(), provider))

    for line in expected:
        assert line in response.text
    assert response.calculation_ids == [calculation]
    assert response.source_refs
    assert not provider.messages_by_call


@pytest.mark.parametrize(
    "question,expected",
    [
        ("Compare cash flow.", "Which two months and years"),
        ("What were my statement savings?", "Do you mean net cash flow"),
        ("How much did I spend on Netflix last month?", "Which month and year"),
        ("How much did I spend on Netflix during this month?", "Which month and year"),
    ],
)
def test_ambiguous_direct_financial_questions_ask_for_clarification(
    monkeypatch, question, expected
):
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    provider = _ScriptedProvider()

    response = asyncio.run(chat_with_workspace(question, _agent_statement(), provider))

    assert expected in response.text
    assert not response.calculation_ids
    assert not response.source_refs
    assert not provider.messages_by_call


def test_chat_labels_calculator_inputs_as_arithmetic(monkeypatch):
    monkeypatch.setattr(get_settings(), "number_guard_strict", False)
    provider = _ScriptedProvider(
        GroqResponse(
            tool_calls=[
                ToolCall(
                    "math",
                    "financial_calculator",
                    {"expression": "80000 - 60000", "unit": "INR"},
                )
            ],
            finish_reason="tool_calls",
        ),
        GroqResponse(content="Your statement savings were INR 20000.00."),
    )

    response = asyncio.run(
        chat_with_workspace(
            "Calculate 80000 minus 60000.", _agent_statement(), provider
        )
    )

    assert "Arithmetic result for `80000 - 60000`: INR 20000.00." in response.text
    assert "statement savings" not in response.text
    assert response.calculation_ids == ["ai.financial_calculator.v1"]
    assert not response.source_refs
