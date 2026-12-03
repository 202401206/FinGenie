"""White-box coverage tests for Sprint 3 AI modules (tools, chatbot, memory, providers, guard_retry)."""

from __future__ import annotations

import asyncio
from decimal import Decimal
from typing import Any
from uuid import uuid4

import httpx
import pytest

from app.ai.chatbot import (
    _collect_verification_evidence,
    _generate_safe_commentary,
    chat_with_workspace,
)
from app.ai.guard_retry import (
    AIValidationError,
    _normalize_llm_formatting,
    verify_and_retry_text,
)
from app.ai.memory import AgentSession
from app.ai.number_guard import verify_tool_results_text
from app.ai.providers import GeminiAPIError, GeminiProvider
from app.ai.providers.groq_provider import GroqProvider, GroqResponse, ToolCall
from app.ai.summary import generate_summary
from app.ai.tools import ToolExecutionError, ToolResult, execute_tool
from app.core.config import Settings


def _bank_data() -> dict[str, Any]:
    return {
        "currency": "INR",
        "opening_balance": "50000.00",
        "closing_balance": "109000.00",
        "period_start": "2026-09-01",
        "period_end": "2026-10-31",
        "source_metadata": {"document_id": str(uuid4()), "sheet_name": "Statement"},
        "transactions": [
            {
                "date": "2026-09-01",
                "description": "SALARY CREDIT",
                "credit": "80000.00",
                "debit": "0",
                "balance": "130000.00",
                "source_row": 2,
            },
            {
                "date": "2026-09-05",
                "description": "RENT PAYMENT",
                "credit": "0",
                "debit": "20000.00",
                "balance": "110000.00",
                "source_row": 3,
            },
            {
                "date": "2026-10-05",
                "description": "ZOMATO DINING",
                "credit": "0",
                "debit": "1000.00",
                "balance": "109000.00",
                "source_row": 4,
            },
        ],
    }


def _balance_sheet_data(*, balanced: bool = True) -> dict[str, Any]:
    return {
        "currency": "INR",
        "unit_scale": 1000,
        "as_of_date": "2026-10-31",
        "source_metadata": {"document_id": str(uuid4()), "sheet_name": "BS"},
        "assets": {
            "current": [{"name": "Cash", "value": "500", "source_row": 4}],
            "non_current": [{"name": "Equipment", "value": "500", "source_row": 5}],
            "total": "1000",
        },
        "liabilities": {
            "current": [{"name": "Payables", "value": "200", "source_row": 8}],
            "non_current": [],
            "total": "200",
        },
        "equity": {
            "items": [
                {
                    "name": "Capital",
                    "value": "800" if balanced else "700",
                    "source_row": 12,
                }
            ],
            "total": "800" if balanced else "700",
        },
    }


class _StubProvider:
    def __init__(
        self, responses: list[GroqResponse], *, configured: bool = True
    ) -> None:
        self._responses = list(responses)
        self._configured = configured
        self.calls: list[dict[str, Any]] = []

    @property
    def is_configured(self) -> bool:
        return self._configured

    async def generate(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        temperature: float = 0.1,
        timeout: float = 60.0,
    ) -> GroqResponse:
        self.calls.append({"messages": messages, "tools": tools})
        if not self._responses:
            return GroqResponse(content="", tool_calls=[], finish_reason="stop")
        return self._responses.pop(0)


def test_agent_session_bounds_and_clear() -> None:
    sess = AgentSession(max_turns=2)
    sess.add_turn("u1", "a1")
    sess.add_turn("u2", "a2")
    sess.add_turn("u3", "a3")
    assert len(sess.messages) == 4
    assert sess.messages[0]["content"] == "u2"
    assert sess.messages[-1]["content"] == "a3"
    sess.clear()
    assert sess.messages == []


def test_tools_whitebox_edge_and_error_branches() -> None:
    bank = _bank_data()
    bs = _balance_sheet_data()

    # workspace_full_audit on balance sheet + invalid data
    bs_audit = execute_tool("workspace_full_audit", {}, bs)
    assert bs_audit.status == "available"
    assert bs_audit.report is not None
    assert bs_audit.report["reconciled"] is True

    with pytest.raises(ToolExecutionError):
        execute_tool("workspace_full_audit", {}, {"currency": "INR"})

    with pytest.raises(ToolExecutionError):
        execute_tool("non_existent_tool", {}, bank)

    # bank_category_transactions empty category returns all debits
    cat_empty = execute_tool("bank_category_transactions", {"category": ""}, bank)
    assert cat_empty.status == "available"
    assert cat_empty.value == Decimal("21000.00")

    # bank_query_transactions filtering
    q_res = execute_tool(
        "bank_query_transactions",
        {"merchant_query": "zomato", "min_amount": 500, "max_amount": 2000},
        bank,
    )
    assert q_res.status == "available"
    assert q_res.value == Decimal("1000.00")

    # financial_calculator error branches
    with pytest.raises(ToolExecutionError, match="Division by zero"):
        execute_tool("financial_calculator", {"expression": "100 / 0"}, bank)

    with pytest.raises(ToolExecutionError):
        execute_tool("financial_calculator", {"expression": "import os"}, bank)

    # balance sheet internal fallback error branches
    no_curr = execute_tool("balance_sheet_working_capital", {}, {"assets": {}})
    assert no_curr.status == "unavailable"
    no_scale = execute_tool(
        "balance_sheet_working_capital", {}, {"currency": "INR", "assets": {}}
    )
    assert no_scale.status == "unavailable"


def test_chatbot_history_synthesis_fallback_and_offline_balance_sheet() -> None:
    bank = _bank_data()

    # Empty content after tool calls triggers synthesis re-call with tools=None
    provider = _StubProvider(
        [
            GroqResponse(
                content=None,
                tool_calls=[ToolCall(id="c1", name="bank_net_cash_flow", arguments={})],
                finish_reason="tool_calls",
            ),
            GroqResponse(content="", tool_calls=[], finish_reason="stop"),
            GroqResponse(
                content="Your net cash flow is **INR 59000.00**.",
                tool_calls=[],
                finish_reason="stop",
            ),
        ]
    )
    # An open-ended question exercises the provider loop instead of direct routing.
    res = asyncio.run(
        chat_with_workspace(
            "Please explain the cash movement in my statement.",
            bank,
            provider=provider,
            history=[
                {"role": "user", "content": "Hi"},
                {"role": "assistant", "content": "Hello"},
            ],
        )
    )
    assert "59000.00" in res.text
    assert provider.calls[-1]["tools"] is None

    # Offline balance sheet branches
    offline = _StubProvider([], configured=False)
    bs_ok = _balance_sheet_data(balanced=True)
    bs_bad = _balance_sheet_data(balanced=False)

    wc = asyncio.run(
        chat_with_workspace("What is my working capital?", bs_ok, provider=offline)
    )
    assert "300000" in wc.text

    cr = asyncio.run(
        chat_with_workspace("What is the current ratio?", bs_ok, provider=offline)
    )
    assert "2.5" in cr.text

    rec_ok = asyncio.run(
        chat_with_workspace("Is it balanced?", bs_ok, provider=offline)
    )
    assert "balanced" in rec_ok.text.lower()

    rec_bad = asyncio.run(
        chat_with_workspace("Is it balanced?", bs_bad, provider=offline)
    )
    assert "discrepancy" in rec_bad.text.lower()

    unknown_bs = asyncio.run(
        chat_with_workspace("Predict stock price", bs_ok, provider=offline)
    )
    assert "do not have a tool" in unknown_bs.text.lower()

    unknown_bank = asyncio.run(
        chat_with_workspace("Predict stock price", bank, provider=offline)
    )
    assert "do not have a tool" in unknown_bank.text.lower()


def test_collect_verification_evidence_and_commentary_and_normalize() -> None:
    tool_res = ToolResult(
        name="workspace_full_audit",
        value=Decimal("-35649.00"),
        unit="INR",
        calculation_id="ai.workspace_full_audit.v1",
        report={
            "flag": True,
            "nan_val": Decimal("NaN"),
            "reasons": ["Single transaction accounts for 59.7% of total spending."],
        },
    )
    ev = _collect_verification_evidence([tool_res])
    assert any(item.unit == "percent" and item.value == Decimal("59.7") for item in ev)

    # _generate_safe_commentary with valid split
    llm = _StubProvider(
        [GroqResponse(content="Here is your breakdown.|||Ask me if you need details.")]
    )
    intro, outro = asyncio.run(
        _generate_safe_commentary("Show monthly", "No numbers", llm, "Fallback intro")
    )
    assert intro == "Here is your breakdown."
    assert outro == "Ask me if you need details."

    # _normalize_llm_formatting negative sign & unicode minus cleanup
    raw = "Nov: -INR 35649.00, bold -**35649.00**, sym -₹35649.00, uni \u221235649.00"
    norm = _normalize_llm_formatting(raw)
    assert verify_tool_results_text(norm, ev).valid


def test_guard_retry_conversation_fallback_and_gemini_errors() -> None:
    ev = [
        ToolResult(
            name="bank_net_cash_flow",
            value=Decimal("100.00"),
            unit="INR",
            calculation_id="x",
        )
    ]
    llm = _StubProvider([GroqResponse(content="Net cash flow is INR 100.00.")])
    fixed = asyncio.run(
        verify_and_retry_text("   ", ev, [{"role": "user", "content": "net"}], llm)
    )
    assert "100.00" in fixed

    # Gemini network error & malformed JSON / missing steps
    settings = Settings(gemini_api_key="test-key", gemini_model="gemini-4-hydrogen")

    def net_err(_req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("offline")

    async def run_net_err() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(net_err)) as c:
            await GeminiProvider(settings=settings, client=c).generate(
                [{"role": "user", "content": "hi"}]
            )

    with pytest.raises(GeminiAPIError, match="503"):
        asyncio.run(run_net_err())

    def bad_json(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b"not-json")

    async def run_bad_json() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(bad_json)) as c:
            await GeminiProvider(settings=settings, client=c).generate(
                [{"role": "user", "content": "hi"}]
            )

    with pytest.raises(GeminiAPIError, match="502"):
        asyncio.run(run_bad_json())

    # generate_summary error paths
    with pytest.raises(ValueError, match="Unsupported"):
        asyncio.run(generate_summary({"currency": "INR"}))
    with pytest.raises(ValueError, match="currency"):
        asyncio.run(generate_summary({"transactions": []}))


def test_condition_coverage_history_and_provider_config() -> None:
    """Predicate / condition coverage: evaluate each sub-condition to True and False."""
    bank = _bank_data()
    provider = _StubProvider(
        [
            GroqResponse(
                content="I can help with your statement.",
                tool_calls=[],
                finish_reason="stop",
            )
        ]
    )
    mixed_history: list[dict[str, Any]] = [
        {"role": "system", "content": "ignored system"},
        {"role": "user", "content": ""},
        {"role": "assistant", "content": 123},  # type: ignore[dict-item]
        {"role": "user", "content": "valid user turn"},
        {"role": "assistant", "content": "valid assistant turn"},
    ]
    asyncio.run(
        chat_with_workspace(
            "Hello",
            bank,
            provider=provider,
            history=mixed_history,  # type: ignore[arg-type]
        )
    )
    sent_msgs = provider.calls[0]["messages"]
    contents = [m["content"] for m in sent_msgs]
    assert "valid user turn" in contents
    assert "valid assistant turn" in contents
    assert "ignored system" not in contents
    assert 123 not in contents

    # GeminiProvider.is_configured sub-conditions (None, blank, non-blank)
    assert GeminiProvider(settings=Settings(gemini_api_key=None)).is_configured is False
    assert (
        GeminiProvider(settings=Settings(gemini_api_key="   ")).is_configured is False
    )
    assert (
        GeminiProvider(settings=Settings(gemini_api_key="real-key")).is_configured
        is True
    )


def test_loop_boundary_coverage_turns_and_retries() -> None:
    """Loop testing: 0 iterations, 1 iteration, N iterations, and max_turns exhaustion."""
    bank = _bank_data()

    # 0 tool iterations (direct greeting)
    p0 = _StubProvider(
        [GroqResponse(content="Hi there!", tool_calls=[], finish_reason="stop")]
    )
    r0 = asyncio.run(chat_with_workspace("Hello", bank, provider=p0, max_turns=3))
    assert r0.calculation_ids == []
    assert len(p0.calls) == 1

    # 1 tool iteration
    p1 = _StubProvider(
        [
            GroqResponse(
                content=None,
                tool_calls=[ToolCall(id="t1", name="bank_total_credit", arguments={})],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content="Total credits: INR 80000.00.",
                tool_calls=[],
                finish_reason="stop",
            ),
        ]
    )
    r1 = asyncio.run(
        chat_with_workspace(
            "Please explain the incoming funds.", bank, provider=p1, max_turns=3
        )
    )
    assert r1.calculation_ids == ["bank.total_credit.v1"]
    assert len(p1.calls) == 2

    # N=2 tool iterations
    p2 = _StubProvider(
        [
            GroqResponse(
                content=None,
                tool_calls=[ToolCall(id="t1", name="bank_total_credit", arguments={})],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content=None,
                tool_calls=[ToolCall(id="t2", name="bank_total_debit", arguments={})],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content="Credits INR 80000.00 and debits INR 21000.00.",
                tool_calls=[],
                finish_reason="stop",
            ),
        ]
    )
    r2 = asyncio.run(
        chat_with_workspace(
            "Please explain the incoming and outgoing funds.",
            bank,
            provider=p2,
            max_turns=4,
        )
    )
    assert r2.calculation_ids == ["bank.total_credit.v1", "bank.total_debit.v1"]

    # max_turns=2 exhausted while provider keeps returning tool_calls
    p_max = _StubProvider(
        [
            GroqResponse(
                content=None,
                tool_calls=[ToolCall(id="m1", name="bank_total_credit", arguments={})],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content=None,
                tool_calls=[ToolCall(id="m2", name="bank_total_credit", arguments={})],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content="Credits INR 80000.00.",
                tool_calls=[],
                finish_reason="stop",
            ),
        ]
    )
    r_max = asyncio.run(
        chat_with_workspace(
            "Please explain the incoming funds.", bank, provider=p_max, max_turns=2
        )
    )
    assert "allowed reasoning turns" in r_max.text


def test_data_flow_immutability_and_def_use() -> None:
    """Data-flow testing: caller state is never mutated and executed_tools def-use chains cleanly."""
    import copy

    bank = _bank_data()
    bank_snapshot = copy.deepcopy(bank)
    caller_history = [{"role": "user", "content": "prev"}]
    history_snapshot = copy.deepcopy(caller_history)

    provider = _StubProvider(
        [
            GroqResponse(
                content=None,
                tool_calls=[ToolCall(id="d1", name="bank_net_cash_flow", arguments={})],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content="Net cash flow is INR 59000.00.",
                tool_calls=[],
                finish_reason="stop",
            ),
        ]
    )
    resp = asyncio.run(
        chat_with_workspace(
            "Net cash flow?", bank, provider=provider, history=caller_history
        )
    )
    assert bank == bank_snapshot
    assert caller_history == history_snapshot
    assert resp.calculation_ids == ["bank.net_cash_flow.v1"]
    assert resp.source_refs and resp.source_refs[0].source_rows == [2, 3, 4]


def test_provider_factory_summary_strict_and_number_guard_edge_branches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Close remaining branches in providers/__init__.py, summary.py, and number_guard.py."""
    from app.ai import number_guard, summary
    from app.ai.analysis_evidence import AnalysisEvidence
    from app.ai.providers import get_llm_provider
    from app.ai.providers.gemini_provider import GeminiProvider
    from app.core.config import Settings

    # providers/__init__.py: explicit "groq", "gemini", and "auto" branches
    assert isinstance(get_llm_provider(Settings(llm_provider="groq")), GroqProvider)
    assert isinstance(get_llm_provider(Settings(llm_provider="gemini")), GeminiProvider)
    assert isinstance(
        get_llm_provider(
            Settings(llm_provider="auto", groq_api_key="g", gemini_api_key=None)
        ),
        GroqProvider,
    )

    # summary.py _default_provider() branches
    monkeypatch.setattr(
        summary,
        "get_settings",
        lambda: Settings(llm_provider="gemini", groq_api_key=None, gemini_api_key="k"),
    )
    assert isinstance(summary._default_provider(), GeminiProvider)

    monkeypatch.setattr(
        summary,
        "get_settings",
        lambda: Settings(llm_provider="auto", groq_api_key=None, gemini_api_key="k"),
    )
    monkeypatch.setattr(GroqProvider, "is_configured", property(lambda self: False))
    assert isinstance(summary._default_provider(), GeminiProvider)
    monkeypatch.undo()

    # summary.py strict mode unreconciled balance sheet refusal (line 150)
    monkeypatch.setattr(
        summary,
        "get_settings",
        lambda: Settings(
            number_guard_strict=True, groq_api_key=None, gemini_api_key=None
        ),
    )
    unbalanced = {
        "currency": "INR",
        "reporting_date": "2026-03-31",
        "assets": {"total_assets": 1000},
        "liabilities": {"total_liabilities": 400},
        "equity": {"total_equity": 100},
        "source_metadata": {"document_id": "doc-bs-1"},
    }
    bs_resp = asyncio.run(summary._generate_balance_sheet_summary(unbalanced, None))
    assert "could not be verified by reconciliation" in bs_resp.text
    assert bs_resp.calculation_ids == []

    # number_guard.py lines 73 & 77 (mixed formats / invalid analysis text)
    ev = AnalysisEvidence(
        calculation_id="bank.net_cash_flow.v1",
        document_id="doc-1",
        period_start="2026-01-01",
        period_end="2026-03-31",
        facts=(),
    )
    mixed = number_guard.verify_tool_results_text(
        "ok",
        [ToolResult(name="t", calculation_id="c", value=1, unit="INR")],
        analysis_evidence=ev,
    )
    assert not mixed.valid
    invalid_type = number_guard.verify_tool_results_text(
        123,
        [],
        analysis_evidence=ev,  # type: ignore[arg-type]
    )
    assert not invalid_type.valid


def test_truncated_retry_unsupported_question_and_scoped_guard_branches() -> None:
    """Test truncated/unfinished reply retries, unsupported question refusal, and scoped guards."""
    from app.ai.chatbot import _render_scoped_analysis_response
    from app.ai.guard_retry import generate_verified_claims

    tool_res = [
        ToolResult(
            name="bank_net_cash_flow",
            calculation_id="bank.net_cash_flow.v1",
            value=59000,
            unit="INR",
        )
    ]

    # Truncated finish_reason='length' exhausting retries
    len_provider = _StubProvider(
        [
            GroqResponse(
                content="Partial 59000", tool_calls=[], finish_reason="length"
            ),
            GroqResponse(
                content="Still partial 59000", tool_calls=[], finish_reason="length"
            ),
        ]
    )
    with pytest.raises(
        AIValidationError, match="Response was incomplete"
    ):
        asyncio.run(
            verify_and_retry_text(
                initial_text="Unverified 99999",
                tool_results=tool_res,
                messages=[{"role": "user", "content": "Net cash flow?"}],
                llm=len_provider,
                max_retries=2,
            )
        )

    # Pending tool calls exhausting retries
    tc_provider = _StubProvider(
        [
            GroqResponse(
                content="Calling tool",
                tool_calls=[ToolCall(id="t1", name="bank_net_cash_flow", arguments={})],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content="Calling tool again",
                tool_calls=[ToolCall(id="t2", name="bank_net_cash_flow", arguments={})],
                finish_reason="tool_calls",
            ),
        ]
    )
    with pytest.raises(AIValidationError, match="Response was incomplete"):
        asyncio.run(
            verify_and_retry_text(
                initial_text="Unverified 99999",
                tool_results=tool_res,
                messages=[{"role": "user", "content": "Net cash flow?"}],
                llm=tc_provider,
                max_retries=2,
            )
        )

    # Unexpected finish_reason != 'stop' and empty retry content branch
    other_provider = _StubProvider(
        [
            GroqResponse(content="   ", tool_calls=[], finish_reason="content_filter"),
            GroqResponse(content="   ", tool_calls=[], finish_reason="content_filter"),
        ]
    )
    with pytest.raises(AIValidationError, match="Response was incomplete"):
        asyncio.run(
            verify_and_retry_text(
                initial_text="Unverified 99999",
                tool_results=tool_res,
                messages=[{"role": "user", "content": "Net cash flow?"}],
                llm=other_provider,
                max_retries=2,
            )
        )

    # generate_verified_claims missing document_id -> safe refusal
    msg, shown = asyncio.run(
        generate_verified_claims(
            tool_res, {"transactions": [], "currency": "INR"}, None
        )
    )
    assert "verified source document" in msg and shown == []

    # Unsupported question refusal (empty calculation_ids & source_refs)
    unsupported_provider = _StubProvider(
        [
            GroqResponse(
                content="I cannot predict future stock prices or access external market data.",
                tool_calls=[],
                finish_reason="stop",
            )
        ]
    )
    refusal = asyncio.run(
        chat_with_workspace(
            "What will Apple stock price be next year?",
            _bank_data(),
            provider=unsupported_provider,
        )
    )
    assert refusal.calculation_ids == []
    assert refusal.source_refs == []

    # _render_scoped_analysis_response missing doc_id, missing dates, and no available tools
    no_doc = asyncio.run(
        _render_scoped_analysis_response(tool_res, {"transactions": []}, strict=True)
    )
    assert "verified source document" in no_doc.text

    no_dates = asyncio.run(
        _render_scoped_analysis_response(
            tool_res,
            {"transactions": [], "source_metadata": {"document_id": "doc-1"}},
            strict=True,
        )
    )
    assert "reporting dates" in no_dates.text

    no_tools = asyncio.run(
        _render_scoped_analysis_response(
            [
                ToolResult(
                    name="x",
                    calculation_id="c",
                    value=None,
                    unit="",
                    status="unavailable",
                )
            ],
            _bank_data(),
            strict=False,
        )
    )
    assert "unavailable" in no_tools.text
