"""White-box unit tests to achieve 100% statement and branch coverage across app/ai/."""

import asyncio
import runpy
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

import app.ai.analysis_evidence as analysis_evidence_mod
import app.ai.chatbot as chatbot_mod
import app.ai.chatbot_v2 as chatbot_v2_mod
import app.ai.guard_retry as guard_retry_mod
import app.ai.summary as summary_mod
import app.ai.summary_v2 as summary_v2_mod
import app.ai.tools as tools_mod
import app.ai.v2_evidence as v2_evidence_mod
from app.ai.analysis_evidence import build_analysis_evidence
from app.ai.chat_report import _number, render_report
from app.ai.chatbot import (
    AIValidationError,
    _collect_verification_evidence,
    _comparison_periods,
    _generate_safe_commentary,
    _monthly_facts,
    _render_calculated_reply,
    _render_scoped_analysis_response,
    _requested_months,
    _resolve_document_scope,
    chat_with_workspace,
)
from app.ai.chatbot_v2 import (
    RequestCancelledError,
    _blocks_from_tool_results,
    _category,
    _default_llm,
    _report_answer,
    _scenario_percentage,
    _scenario_text,
    _suggest_follow_ups,
    _transaction_keyword,
    chat_v2_with_workspace,
)
from app.ai.chatbot_v2 import (
    _to_decimal as _v2_to_decimal,
)
from app.ai.guard_retry import generate_verified_claims, verify_and_retry_text
from app.ai.providers.gemini_provider import (
    GeminiAPIError,
    GeminiProvider,
    _convert_messages,
    _convert_tools,
)
from app.ai.providers.groq_provider import (
    GroqAPIError,
    GroqProvider,
    GroqResponse,
    ToolCall,
)
from app.ai.scenario_v2 import simulate
from app.ai.summary_v2 import (
    _compute_merchant_concentration,
    _generate_balance_sheet_summary_v2,
    _generate_bank_summary_v2,
    _refs_from_raw,
    generate_summary_v2,
)
from app.ai.summary_v2 import (
    _to_decimal as _sum_to_decimal,
)
from app.ai.tools import (
    ToolResult,
    _execute_compare_months,
    _execute_query_transactions,
    _execute_workspace_full_audit,
    _extract_source_refs,
    _format_month_label,
    _strip_refs_for_audit,
    execute_tool,
)
from app.ai.v2_evidence import V2Tools, verified_kpi_text, verified_report_text
from app.core.config import Settings


class _StubProvider:
    def __init__(self, responses=None, configured=True):
        self.is_configured = configured
        self._responses = list(responses or [])

    async def generate(self, **_kwargs):
        return self._responses.pop(0)


def _bank_data(
    txs=None,
    doc_id="00000000-0000-0000-0000-000000000001",
    start="2026-01-01",
    end="2026-02-28",
):
    return {
        "currency": "INR",
        "period_start": start,
        "period_end": end,
        "opening_balance": Decimal("1000.00"),
        "closing_balance": Decimal("1500.00"),
        "source_metadata": {"document_id": doc_id, "sheet_name": "Sheet1"},
        "transactions": txs
        if txs is not None
        else [
            {
                "date": "2026-01-10",
                "description": "Salary Deposit",
                "credit": Decimal("2000.00"),
                "debit": Decimal("0.00"),
                "balance": Decimal("3000.00"),
                "source_row": 2,
            },
            {
                "date": "2026-01-15",
                "description": "Netflix Subscription",
                "credit": Decimal("0.00"),
                "debit": Decimal("500.00"),
                "balance": Decimal("2500.00"),
                "source_row": 3,
            },
            {
                "date": "2026-02-15",
                "description": "Netflix Subscription",
                "credit": Decimal("0.00"),
                "debit": Decimal("500.00"),
                "balance": Decimal("2000.00"),
                "source_row": 4,
            },
            {
                "date": "2026-02-20",
                "description": "Groceries Mart",
                "credit": Decimal("0.00"),
                "debit": Decimal("500.00"),
                "balance": Decimal("1500.00"),
                "source_row": 5,
            },
        ],
    }


def _bs_data(balanced=True, current_ratio_low=False, missing_current=False):
    ca = Decimal("100.00") if current_ratio_low else Decimal("500.00")
    cl = Decimal("300.00") if current_ratio_low else Decimal("200.00")
    assets = {
        "current": [
            {
                "canonical_field": "cash",
                "raw_label": "Cash",
                "value": ca,
                "source_row": 2,
            }
        ],
        "non_current": [
            {
                "canonical_field": "property_plant_equipment",
                "raw_label": "Equipment",
                "value": Decimal("500.00"),
                "source_row": 3,
            }
        ],
        "total": Decimal("600.00") if current_ratio_low else Decimal("1000.00"),
    }
    liabilities = {
        "current": [
            {
                "canonical_field": "trade_payables",
                "raw_label": "Payables",
                "value": cl,
                "source_row": 4,
            }
        ],
        "non_current": [
            {
                "canonical_field": "long_term_borrowings",
                "raw_label": "Long Term Debt",
                "value": Decimal("200.00"),
                "source_row": 5,
            }
        ],
        "total": Decimal("500.00") if current_ratio_low else Decimal("400.00"),
    }
    eq_total = assets["total"] - liabilities["total"] if balanced else Decimal("999.00")
    out = {
        "company": "Test Co",
        "currency": "INR",
        "unit_scale": 1,
        "reporting_date": "2026-03-31",
        "source_metadata": {
            "document_id": "00000000-0000-0000-0000-000000000002",
            "sheet_name": "BS",
        },
        "assets": assets,
        "liabilities": liabilities,
        "equity": {
            "share_capital": eq_total,
            "retained_earnings": Decimal("0.00"),
            "total": eq_total,
        },
        "unmapped": [],
    }
    if missing_current:
        out["_v2_reliability"] = "unreliable"
    return out


# ---------------------------------------------------------------------------
# 1. analysis_evidence.py & chat_report.py
# ---------------------------------------------------------------------------


def test_analysis_evidence_unknown_calculation_id(monkeypatch):
    monkeypatch.setitem(analysis_evidence_mod._TOP_LEVEL, "custom.calc.v1", ())
    ev = build_analysis_evidence(
        {"calculation_id": "custom.calc.v1", "status": "available"},
        document_id="doc-1",
        period_start="2026-01-01",
        period_end="2026-01-31",
    )
    assert ev.facts == ()


def test_chat_report_edge_cases():
    assert _number("not-a-number") == "Unavailable"
    assert _number("NaN") == "Unavailable"

    # bank_query_transactions: 0 matches with filters
    res_zero = ToolResult(
        name="bank_query_transactions",
        value=Decimal("0"),
        unit="INR",
        calculation_id="bank.query_transactions.v1",
        report={"match_count": 0, "transactions": [], "filters": {"keyword": "abc"}},
    )
    assert "No matching transactions" in render_report(res_zero)

    # bank_query_transactions: truncated list (count > len(transactions))
    res_trunc = ToolResult(
        name="bank_query_transactions",
        value=Decimal("100"),
        unit="INR",
        calculation_id="bank.query_transactions.v1",
        report={
            "match_count": 2,
            "transactions": [
                {
                    "date": "2026-01-01",
                    "description": "Coffee",
                    "direction": "debit",
                    "amount": "50",
                }
            ],
            "filters": {},
        },
    )
    assert "Showing 1 of 2 matching transactions." in render_report(res_trunc)

    # bank_projections with available runway
    res_proj = ToolResult(
        name="bank_projections",
        value=None,
        unit="INR",
        calculation_id="bank.balance_projection.v1",
        report={
            "points": [{"month": "2026-03", "expected_balance": "1000"}],
            "runway": {"status": "available", "value": "5.0"},
        },
    )
    assert "Estimated cash runway: 5.0 months." in render_report(res_proj)

    # workspace_full_audit without kpis (balance sheet)
    res_bs_audit = ToolResult(
        name="workspace_full_audit",
        value=None,
        unit="INR",
        calculation_id="workspace.full_audit.v1",
        report={
            "working_capital": "300",
            "balance_difference": "0",
            "current_ratio": "2.5",
        },
    )
    assert "Current ratio: 2.5." in render_report(res_bs_audit)

    # workspace_full_audit with kpis, None savings_rate, duplicate_groups, projections unavailable & available
    res_bank_audit_1 = ToolResult(
        name="workspace_full_audit",
        value=None,
        unit="INR",
        calculation_id="workspace.full_audit.v1",
        report={
            "kpis": {
                "total_credit": "100",
                "total_debit": "50",
                "net_cash_flow": "50",
                "closing_balance": "50",
                "savings_rate_percent": None,
            },
            "spending_categories": [],
            "duplicates_count": 1,
            "recurring_streams_count": 0,
            "unusual_count": 0,
            "duplicate_groups": [
                {"period": "2026-01-01", "direction": "debit", "amount": "50"}
            ],
            "recurring_streams": [],
            "unusual_transactions": [],
            "projections": {"status": "unavailable"},
        },
    )
    out1 = render_report(res_bank_audit_1)
    assert "Potential duplicate on 2026-01-01" in out1
    assert "Savings rate:" not in out1

    res_bank_audit_2 = ToolResult(
        name="workspace_full_audit",
        value=None,
        unit="INR",
        calculation_id="workspace.full_audit.v1",
        report={
            "kpis": {
                "total_credit": "100",
                "total_debit": "50",
                "net_cash_flow": "50",
                "closing_balance": "50",
                "savings_rate_percent": "50",
            },
            "spending_categories": [],
            "duplicates_count": 0,
            "recurring_streams_count": 0,
            "unusual_count": 0,
            "duplicate_groups": [],
            "recurring_streams": [],
            "unusual_transactions": [],
            "projections": {
                "status": "available",
                "projected_balances": [{"month": "2026-03", "expected_balance": "100"}],
                "cash_runway": {"status": "available", "value": "3.0"},
            },
        },
    )
    assert "Estimated cash runway: 3.0 months." in render_report(res_bank_audit_2)

    # bank_simulate_scenario with reduce_category and no cancel_keyword
    res_sim = ToolResult(
        name="bank_simulate_scenario",
        value=Decimal("50"),
        unit="INR",
        calculation_id="bank.simulate_scenario.v1",
        report={
            "cancel_keyword": "",
            "reduce_category": "Dining",
            "reduce_percent": "10",
            "estimated_savings": "50",
            "current_total_debit": "500",
            "projected_total_debit": "450",
            "current_net_cash_flow": "100",
            "projected_net_cash_flow": "150",
        },
    )
    assert "reduce Dining spending by 10%" in render_report(res_sim)


# ---------------------------------------------------------------------------
# 2. guard_retry.py, summary.py, scenario_v2.py, providers
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_guard_retry_exhausted_without_finish_and_invalid_local(monkeypatch):
    # Line 149: retry_with_guard exits loop cleanly when valid on final attempt but not finished (tool_calls present)
    # Wait: if max_retries=0 and verdict.valid is True and finished is False, loop doesn't run -> line 149!
    res_text = await verify_and_retry_text(
        initial_text="Total credit is INR 100.",
        tool_results=[
            ToolResult(
                "bank_total_credit", Decimal("100"), "INR", "bank.total_credit.v1"
            )
        ],
        messages=[],
        llm=_StubProvider(),
        max_retries=-1,
        initial_finish_reason="tool_calls",
    )
    assert res_text == "Total credit is INR 100."

    # Line 205: generate_verified_claims when local verification fails
    monkeypatch.setattr(
        guard_retry_mod,
        "verify_claims_response",
        lambda *_a, **_kw: SimpleNamespace(valid=False, text=None),
    )
    text, shown = await generate_verified_claims(
        [
            ToolResult(
                "bank_total_credit", Decimal("100"), "INR", "bank.total_credit.v1"
            )
        ],
        _bank_data(),
    )
    assert text == "I could not verify the reporting context for these figures."
    assert shown == []


def test_summary_default_provider_groq(monkeypatch):
    monkeypatch.setattr(
        summary_mod,
        "get_settings",
        lambda: Settings(llm_provider="groq", groq_api_key=None),
    )
    prov = summary_mod._default_provider()
    assert isinstance(prov, GroqProvider)


def test_scenario_v2_error_branches():
    data = _bank_data()
    # Invalid decimal percentage (38-39)
    res_bad_pct = simulate(data, {"reduce_percent": "bad"}, lambda _n: None)
    assert res_bad_pct.status == "unavailable"

    # Unavailable debit/net (47)
    unavail = ToolResult("bank_total_debit", None, "INR", "c", status="unavailable")
    res_unavail_kpi = simulate(data, {"reduce_percent": "10"}, lambda _n: unavail)
    assert res_unavail_kpi.status == "unavailable"

    # Unavailable category/recurring source (60)
    avail_debit = ToolResult(
        "bank_total_debit", Decimal("500"), "INR", "c", status="available"
    )
    avail_net = ToolResult(
        "bank_net_cash_flow", Decimal("100"), "INR", "c", status="available"
    )

    def _run_unavail_cat(name):
        if name == "bank_total_debit":
            return avail_debit
        if name == "bank_net_cash_flow":
            return avail_net
        return ToolResult(name, None, "INR", "c", status="unavailable")

    res_unavail_src = simulate(
        data, {"reduce_category": "Dining", "reduce_percent": "10"}, _run_unavail_cat
    )
    assert res_unavail_src.status == "unavailable"

    # Target > debit.value (86)
    def _run_overshoot(name):
        if name == "bank_total_debit":
            return avail_debit
        if name == "bank_net_cash_flow":
            return avail_net
        return ToolResult(
            name,
            None,
            "INR",
            "c",
            status="available",
            report={
                "categories": [
                    {"category": "Dining", "amount": Decimal("999"), "source_refs": []}
                ]
            },
        )

    res_overshoot = simulate(
        data, {"reduce_category": "Dining", "reduce_percent": "10"}, _run_overshoot
    )
    assert res_overshoot.status == "unavailable"


def test_gemini_convert_tools_and_messages_edge_cases():
    # Line 61 & 67->69
    converted = _convert_tools(
        [
            {"type": "function", "function": "not-a-dict"},
            {"type": "function", "function": {}},
            {"name": "no_params", "description": "desc"},
        ]
    )
    assert converted == [
        {"type": "function", "name": "no_params", "description": "desc"}
    ]

    # Lines 87->89, 102, 116-121, 122->124, 125, 138->82
    sys_inst, steps = _convert_messages(
        [
            {"role": "system", "content": "   "},
            {
                "role": "assistant",
                "content": "Thinking...",
                "tool_calls": [
                    {"id": "c1", "function": {"name": "fn1", "arguments": "{bad json"}},
                    {"id": "", "function": {"name": "fn2", "arguments": {"a": 1}}},
                    {"id": "c3", "function": {"name": "", "arguments": 12345}},
                ],
            },
            {"role": "unknown_role", "content": "ignored"},
        ],
        call_signatures={"c1": "sig-1"},
    )
    assert sys_inst is None
    assert steps[0]["type"] == "model_output"
    assert steps[1] == {"type": "thought", "signature": "sig-1"}
    assert steps[2]["arguments"] == {}
    assert steps[3]["arguments"] == {"a": 1}
    assert steps[4]["arguments"] == {}


@pytest.mark.anyio
async def test_gemini_provider_client_and_response_edge_cases(monkeypatch):
    # Lines 217-218: self._client is None -> creates httpx.AsyncClient
    resp_ok = SimpleNamespace(
        status_code=200,
        json=lambda: {
            "steps": [
                "not-a-dict",
                {"type": "thought", "signature": "sig-t"},
                {"type": "thought", "signature": ""},
                {
                    "type": "function_call",
                    "id": "call-1",
                    "name": "my_tool",
                    "arguments": {},
                },
                {"type": "other_step"},
                {
                    "type": "model_output",
                    "content": [
                        "not-a-dict",
                        {"type": "image"},
                        {"type": "text", "text": ""},
                        {"type": "text", "text": "Hello"},
                    ],
                },
            ],
            "status": "completed",
        },
    )

    class _FakeAsyncClient:
        def __init__(self, **_kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_a):
            return False

        async def post(self, *_a, **_kw):
            return resp_ok

    monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)
    prov = GeminiProvider(settings=Settings(gemini_api_key=SecretStr("test-key")))
    out = await prov.generate([{"role": "user", "content": "hi"}])
    assert out.content == "Hello"
    assert prov._call_signatures["call-1"] == "sig-t"

    # Lines 244-245: error JSON with top-level "message"
    mock_client = MagicMock()
    mock_client.post = AsyncMock(
        return_value=SimpleNamespace(
            status_code=400,
            text="raw",
            json=lambda: {"message": "top level msg"},
        )
    )
    prov2 = GeminiProvider(
        settings=Settings(gemini_api_key=SecretStr("k")), client=mock_client
    )
    with pytest.raises(GeminiAPIError, match="top level msg"):
        await prov2.generate([{"role": "user", "content": "hi"}])

    # Line 244->248: error JSON with neither error dict nor message str
    mock_client.post = AsyncMock(
        return_value=SimpleNamespace(
            status_code=400,
            text="raw fallback",
            json=lambda: {"detail": "other"},
        )
    )
    with pytest.raises(GeminiAPIError, match="raw fallback"):
        await prov2.generate([{"role": "user", "content": "hi"}])

    # Lines 246-247: error JSON raises
    mock_client.post = AsyncMock(
        return_value=SimpleNamespace(
            status_code=500,
            text="server err",
            json=lambda: (_ for _ in ()).throw(ValueError("bad json")),
        )
    )
    with pytest.raises(GeminiAPIError, match="server err"):
        await prov2.generate([{"role": "user", "content": "hi"}])

    # Line 263: steps not a list
    mock_client.post = AsyncMock(
        return_value=SimpleNamespace(
            status_code=200,
            json=lambda: {"steps": "not-a-list"},
        )
    )
    with pytest.raises(GeminiAPIError, match="missing steps"):
        await prov2.generate([{"role": "user", "content": "hi"}])


@pytest.mark.anyio
async def test_groq_provider_error_without_error_message_key():
    mock_client = MagicMock()
    mock_client.post = AsyncMock(
        return_value=SimpleNamespace(
            status_code=422,
            text="unprocessable",
            json=lambda: {"detail": "missing error key"},
        )
    )
    prov = GroqProvider(
        settings=Settings(groq_api_key=SecretStr("k")), client=mock_client
    )
    with pytest.raises(GroqAPIError, match="unprocessable"):
        await prov.generate([{"role": "user", "content": "hi"}])


# ---------------------------------------------------------------------------
# 3. tools.py
# ---------------------------------------------------------------------------


def test_tools_optional_import_fallbacks(monkeypatch):
    # Cover lines 18-19, 23-24, 28-29, 33-34, 38-39, 43-44, 48-49 without mutating sys.modules["app.ai.tools"]
    blocked = {
        "app.analysis.bank_kpis": None,
        "app.analysis.balance_sheet_kpis": None,
        "app.analysis.duplicate_detector": None,
        "app.analysis.recurring_detector": None,
        "app.analysis.spending_category_analyzer": None,
        "app.analysis.unusual_detector": None,
        "app.analysis.projections": None,
    }
    for key, val in blocked.items():
        monkeypatch.setitem(sys.modules, key, val)
    ns = runpy.run_path(str(Path(tools_mod.__file__)))
    assert ns["bank_kpis"] is None
    assert ns["balance_sheet_kpis"] is None
    assert ns["duplicate_detector"] is None
    assert ns["recurring_detector"] is None
    assert ns["spending_category_analyzer"] is None
    assert ns["unusual_detector"] is None
    assert ns["bank_projections"] is None


def test_tools_edge_cases(monkeypatch):
    # Line 120: ToolResult.to_dict() with report
    tr = ToolResult(
        name="bank_query_transactions",
        value=Decimal("10"),
        unit="INR",
        calculation_id="c1",
        report={"a": Decimal("10")},
    )
    assert tr.to_dict()["report"] == {"a": "10"}

    # Line 386->385: _extract_source_refs with non-dict entry
    assert _extract_source_refs({"source_refs": ["bad"]}) == []

    # Line 472: bank_category_transactions missing analyzer
    with monkeypatch.context() as mp:
        mp.setattr(tools_mod, "spending_category_analyzer", None)
        with pytest.raises(tools_mod.ToolExecutionError):
            tools_mod.execute_tool("bank_category_transactions", {}, _bank_data())

    # Line 537: bank_projections missing module
    with monkeypatch.context() as mp:
        mp.setattr(tools_mod, "bank_projections", None)
        with pytest.raises(tools_mod.ToolExecutionError):
            tools_mod.execute_tool("bank_projections", {}, _bank_data())

    # Line 614: scoped dispatch missing module
    with monkeypatch.context() as mp:
        mp.setattr(tools_mod, "duplicate_detector", None)
        with pytest.raises(tools_mod.ToolExecutionError):
            tools_mod.execute_tool("bank_duplicate_transactions", {}, _bank_data())

    # Lines 543-544, 548->547, 551-552, 554->553, 556->571, 559->558, 561->566, 564-565, 567->566, 573-574
    data_proj = {
        "currency": "INR",
        "period_start": "bad-date",
        "period_end": date(2026, 1, 31),
        "opening_balance": 100,
        "closing_balance": 200,
        "transactions": [
            "not-a-dict",
            {"date": "bad-date", "credit": 100, "debit": 0, "balance": 100},
            {"date": date(2026, 1, 5), "credit": "50.00", "debit": 0, "balance": 150},
        ],
    }
    res_proj_err = tools_mod.execute_tool(
        "bank_projections", {"months": "bad"}, data_proj
    )
    assert res_proj_err.status == "unavailable"

    res_proj_no_tx = tools_mod.execute_tool(
        "bank_projections",
        {"months": 2},
        {"currency": "INR", "transactions": None},
    )
    assert res_proj_no_tx.status == "unavailable"

    # Lines 641->643, 669->671, 699->701, 704->706 (internal fallback without bank_kpis and invalid source_row)
    with monkeypatch.context() as mp:
        mp.setattr(tools_mod, "bank_kpis", None)
        no_row_data = {
            "currency": "INR",
            "transactions": [
                {"credit": "100", "debit": "20", "source_row": 0},
            ],
        }
        assert tools_mod.execute_tool(
            "bank_total_credit", {}, no_row_data
        ).value == Decimal("100")
        assert tools_mod.execute_tool(
            "bank_total_debit", {}, no_row_data
        ).value == Decimal("20")
        assert tools_mod.execute_tool(
            "bank_net_cash_flow", {}, no_row_data
        ).value == Decimal("80")

    # Line 1339->1353, 1349->1353 (balance_sheet fallback when balance_sheet_kpis is None or lacks fn)
    with monkeypatch.context() as mp:
        mp.setattr(tools_mod, "balance_sheet_kpis", SimpleNamespace())
        bs_res = tools_mod.execute_tool(
            "balance_sheet_verify_reconciliation", {}, _bs_data()
        )
        assert bs_res.name == "balance_sheet_verify_reconciliation"
        with pytest.raises(tools_mod.ToolExecutionError):
            tools_mod._execute_balance_sheet_tool("unknown_bs_tool", {}, _bs_data())

    # Lines 801, 816, 821->823, 828->830
    q_res = _execute_query_transactions(
        "bank_query_transactions",
        {"min_amount": "100", "direction": "credit"},
        {
            "currency": "INR",
            "transactions": [
                "not-a-dict",
                {
                    "date": "2026-01-01",
                    "description": "Small",
                    "credit": "10",
                    "debit": "0",
                },
                {
                    "date": "2026-01-02",
                    "description": "Big",
                    "credit": "200",
                    "debit": "0",
                    "source_row": 0,
                },
            ],
        },
    )
    assert q_res.value == Decimal("200")

    # Lines 880, 887, 891
    with monkeypatch.context() as mp:
        mp.setattr(tools_mod, "bank_kpis", None)
        with pytest.raises(tools_mod.ToolExecutionError):
            tools_mod._execute_compare_months("bank_compare_months", {}, _bank_data())

    unavail_cmp = _execute_compare_months(
        "bank_compare_months",
        {"month_a": "2026-01", "month_b": "2026-02"},
        _bank_data(),
        report={"status": "unavailable", "reason": "no data"},
    )
    assert unavail_cmp.status == "unavailable"

    missing_m_cmp = _execute_compare_months(
        "bank_compare_months",
        {"month_a": "2099-01", "month_b": "2099-02"},
        _bank_data(),
        report={"status": "available", "months": [], "currency": "INR"},
    )
    assert missing_m_cmp.status == "unavailable"

    # Lines 965, 986, 991->999, 993->995, 1006-1008
    with pytest.raises(tools_mod.ToolExecutionError):
        tools_mod._execute_simulate_scenario(
            "bank_simulate_scenario", {"reduce_percent": 150}, _bank_data()
        )
    sim_res = tools_mod._execute_simulate_scenario(
        "bank_simulate_scenario",
        {"reduce_category": "entertainment", "reduce_percent": 10},
        {
            "currency": "INR",
            "transactions": [
                "not-a-dict",
                {"credit": "0", "debit": "0", "description": "Zero"},
                {
                    "credit": "0",
                    "debit": "100",
                    "description": "NETFLIX",
                    "source_row": 0,
                },
                {
                    "credit": "0",
                    "debit": "50",
                    "description": "SWIGGY",
                    "source_row": 2,
                },
            ],
        },
    )
    assert sim_res.value == Decimal("10.00")

    # Lines 1058, 1061, 1068, 1077
    with pytest.raises(tools_mod.ToolExecutionError):
        tools_mod._execute_financial_calculator({"expression": ""}, _bank_data())
    with pytest.raises(tools_mod.ToolExecutionError):
        tools_mod._execute_financial_calculator({"expression": "'abc'"}, _bank_data())
    with pytest.raises(tools_mod.ToolExecutionError):
        tools_mod._execute_financial_calculator({"expression": "[1, 2]"}, _bank_data())
    calc_unary = tools_mod._execute_financial_calculator(
        {"expression": "-5 + 10"}, _bank_data()
    )
    assert calc_unary.value == Decimal("5.00")
    # Also test _eval_decimal_ast directly for non-numeric constant
    import ast

    with pytest.raises(tools_mod.ToolExecutionError):
        tools_mod._eval_decimal_ast(ast.parse("True", mode="eval"))

    # Lines 1106, 1110-1112, 1132->1145
    assert _format_month_label("not-a-date") == "not-a-date"
    assert _format_month_label("2026-13") == "2026-13"
    assert _strip_refs_for_audit(None) == {}
    assert _strip_refs_for_audit({"a": 1, "source_refs": []}) == {"a": 1}

    audit_zero_credit = _execute_workspace_full_audit(
        {
            "currency": "INR",
            "transactions": [
                {
                    "date": "2026-01-01",
                    "description": "Fee",
                    "credit": "0",
                    "debit": "10",
                }
            ],
        }
    )
    assert audit_zero_credit.report["kpis"]["savings_rate_percent"] is None


# ---------------------------------------------------------------------------
# 4. chatbot.py
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_chatbot_provider_routing_and_error_paths(monkeypatch):
    # Lines 122 (gemini), 124-129 (groq/auto)
    monkeypatch.setattr(
        chatbot_mod, "GroqProvider", lambda *_a, **_kw: _StubProvider(configured=False)
    )
    monkeypatch.setattr(
        chatbot_mod,
        "GeminiProvider",
        lambda *_a, **_kw: _StubProvider(configured=False),
    )
    for prov_name in ("gemini", "groq", "auto"):
        monkeypatch.setattr(
            chatbot_mod,
            "get_settings",
            lambda p=prov_name: Settings(
                llm_provider=p, gemini_api_key=None, groq_api_key=None
            ),
        )
        res1 = await chat_with_workspace("Total credit?", _bank_data())
        assert "INR" in res1.text

    # Line 163: GeminiError / GroqError raised when no REPORT_TOOLS executed
    class _RaiseGroqLLM:
        is_configured = True

        async def generate(self, **_kw):
            raise GroqAPIError(500, "down")

    with pytest.raises(GroqAPIError):
        await chat_with_workspace(
            "Total credit?", _bank_data(), provider=_RaiseGroqLLM()
        )

    # Lines 243->246, 256 (verbose=True and verbose=False tool error, and max_turns exhausted with REPORT_TOOLS)
    tc_bad = ToolCall(id="1", name="nonexistent_tool", arguments={})
    tc_rep = ToolCall(
        id="2", name="bank_query_transactions", arguments={"direction": "credit"}
    )
    for verbose_flag in (True, False):
        llm_max_turns = _StubProvider(
            responses=[
                GroqResponse(
                    content=None, tool_calls=[tc_bad], finish_reason="tool_calls"
                ),
                GroqResponse(
                    content=None, tool_calls=[tc_rep], finish_reason="tool_calls"
                ),
            ]
        )
        res2 = await chat_with_workspace(
            "Show credits",
            _bank_data(),
            provider=llm_max_turns,
            max_turns=2,
            verbose=verbose_flag,
        )
        assert "Matching transactions" in res2.text


@pytest.mark.anyio
async def test_chatbot_helpers_and_scoped_branches(monkeypatch):
    # Lines 348, 358, 360-370: _resolve_document_scope
    uid = uuid4()
    doc, s, e = _resolve_document_scope(
        {
            "source_metadata": {"document_id": uid},
            "transactions": [{"date": "2026-01-05"}],
        },
        strict=False,
    )
    assert doc == str(uid) and s == "2026-01-05" and e == "2026-01-05"

    doc2, s2, e2 = _resolve_document_scope({"transactions": []}, strict=False)
    assert doc2 == "workspace-document" and s2 == "1970-01-01" and e2 == "1970-01-01"

    # Lines 431-433, 464: _collect_verification_evidence
    ev = _collect_verification_evidence(
        [
            ToolResult("t0", None, "INR", "c0", status="unavailable"),
            ToolResult(
                "t1",
                Decimal("10"),
                "INR",
                "c1",
                status="available",
                report={"nested": "42.50"},
            ),
        ]
    )
    assert any(x.value == Decimal("42.50") for x in ev)

    # Lines 512->523, 514->523, 521-523: _generate_safe_commentary fallback paths
    class _ErrLLM:
        is_configured = True

        async def generate(self, **_kw):
            raise RuntimeError("boom")

    intro, outro = await _generate_safe_commentary(
        "q", "rendered", _ErrLLM(), "fallback intro"
    )
    assert intro == "fallback intro"

    not_stop_llm = _StubProvider(
        [
            GroqResponse(
                content="INTRO: hi\nOUTRO: bye", tool_calls=[], finish_reason="length"
            )
        ]
    )
    intro2, _ = await _generate_safe_commentary(
        "q", "rendered", not_stop_llm, "fallback intro"
    )
    assert intro2 == "fallback intro"

    bad_format_llm = _StubProvider(
        [GroqResponse(content="just plain text", tool_calls=[], finish_reason="stop")]
    )
    intro3, _ = await _generate_safe_commentary(
        "q", "rendered", bad_format_llm, "fallback intro"
    )
    assert intro3 == "fallback intro"

    numeric_intro_llm = _StubProvider(
        [GroqResponse(content="100 ||| bye", tool_calls=[], finish_reason="stop")]
    )
    intro4, _ = await _generate_safe_commentary(
        "q", "rendered", numeric_intro_llm, "fallback intro"
    )
    assert intro4 == "fallback intro"

    # Lines 559, 561-566, 574: _render_scoped_analysis_response
    res_clar = await _render_scoped_analysis_response(
        [execute_tool("bank_monthly_cash_flow", {}, _bank_data())],
        _bank_data(),
        strict=True,
        user_message="Show last month",
    )
    assert "Which month and year" in res_clar.text

    empty_dup = ToolResult(
        "bank_duplicate_transactions",
        None,
        "INR",
        "bank.duplicate_transactions.v1",
        status="available",
        report={
            "calculation_id": "bank.duplicate_transactions.v1",
            "duplicate_groups": [],
        },
    )
    res_empty = await _render_scoped_analysis_response(
        [empty_dup], _bank_data(), strict=True
    )
    assert "No potential duplicate" in res_empty.text

    with monkeypatch.context() as mp:
        mp.setattr(
            chatbot_mod,
            "verify_tool_results_text",
            lambda *_a, **_kw: SimpleNamespace(
                valid=False, issues=[SimpleNamespace(token="1", reason="bad")]
            ),
        )
        with pytest.raises(AIValidationError):
            await _render_scoped_analysis_response(
                [execute_tool("bank_monthly_cash_flow", {}, _bank_data())],
                _bank_data(),
                strict=True,
            )

    # Lines 633, 635-638, 641->646, 654->631: _render_calculated_reply
    monthly = execute_tool("bank_monthly_cash_flow", {}, _bank_data())
    audit = execute_tool("workspace_full_audit", {}, _bank_data())
    audit_with_monthly = ToolResult(
        name=audit.name,
        value=audit.value,
        unit=audit.unit,
        calculation_id=audit.calculation_id,
        status="available",
        report=audit.report,
        monthly_cash_flow=monthly,
    )
    unavail = ToolResult("bank_projections", None, "INR", "c", status="unavailable")
    dup_calc = execute_tool("bank_total_credit", {}, _bank_data())
    reply = await _render_calculated_reply(
        [monthly, unavail, dup_calc, dup_calc, audit_with_monthly, audit_with_monthly],
        _bank_data(),
        "audit",
    )
    assert "Bank projections is unavailable." in reply.text

    # Lines 711, 722-723, 731, 747, 752, 758: _requested_months
    assert _requested_months("May I ask?", {"2026-01"}) == ((), None)
    assert (
        "Which year did you mean for January?"
        in _requested_months("January", {"2025-01", "2026-01"})[1]
    )
    assert "unavailable for 2026-05" in _requested_months("2026-05", {"2026-01"})[1]
    assert (
        "part of that range"
        in _requested_months("2026-01 to 2026-03", {"2026-01", "2026-03"})[1]
    )
    rev_months, err = _requested_months(
        "2026-03 to 2026-01", {"2026-01", "2026-02", "2026-03"}
    )
    assert err is None and rev_months == ("2026-03", "2026-02", "2026-01")
    assert "Which month and year" in _requested_months("last month", {"2026-01"})[1]

    # Lines 769, 775, 788: _comparison_periods & _monthly_facts
    assert "Which two months" in _comparison_periods("compare", _bank_data())[1]
    assert (
        "Which month and year"
        in _comparison_periods("compare last month", _bank_data())[1]
    )
    assert "Which month and year" in _monthly_facts((), "last month")[1]

    # Lines 866, 871, 873, 880, 895, 969-970 via offline chat_with_workspace
    unconf = _StubProvider(configured=False)
    assert (
        await chat_with_workspace(
            "How much did I spend on coffee in the morning?",
            _bank_data(),
            provider=unconf,
        )
    ) is not None
    assert (
        "Monthly cash flow is unavailable"
        in (
            await chat_with_workspace(
                "How much did I spend on coffee in 2026-05?",
                _bank_data(),
                provider=unconf,
            )
        ).text
    )
    assert (
        "2026-01"
        in (
            await chat_with_workspace(
                "Which month had the highest spending?", _bank_data(), provider=unconf
            )
        ).text
    )
    with monkeypatch.context() as mp:
        mp.setattr(chatbot_mod, "_requested_months", lambda *_a, **_kw: ((), None))
        assert (
            "Which month and year"
            in (
                await chat_with_workspace(
                    "How much did I spend on coffee in 2026-01?",
                    _bank_data(),
                    provider=unconf,
                )
            ).text
        )
    assert (
        await chat_with_workspace(
            'How much did I spend on ""?', _bank_data(), provider=unconf
        )
    ) is not None
    assert (
        await chat_with_workspace(
            "How much did I spend on coffee and tea?", _bank_data(), provider=unconf
        )
    ) is not None
    res_monthly_off = await chat_with_workspace(
        "Show my monthly cash flow", _bank_data(), provider=unconf
    )
    assert "2026-01" in res_monthly_off.text


# ---------------------------------------------------------------------------
# 5. v2_evidence.py
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_v2_evidence_missing_branches(monkeypatch):
    data = _bank_data()
    tools = V2Tools(data)

    # Lines 78: cancelled
    tools.cancelled.set()
    with pytest.raises(TimeoutError):
        tools("bank_total_credit")
    tools.cancelled.clear()

    # Line 99 & 114: invalid projection horizon & valid projection
    with pytest.raises(ValueError):
        tools("bank_projections", {"months": 10})
    with monkeypatch.context() as mp:
        mp.setattr(
            v2_evidence_mod,
            "build_bank_projections",
            lambda *_a, **_kw: {
                "calculation_id": "bank.balance_projection.v1",
                "currency": "INR",
                "status": "available",
                "points": [],
                "runway": {"status": "unavailable"},
            },
        )
        proj_ok = tools("bank_projections", {"months": 2})
        assert proj_ok.status == "available"

    # Lines 134-136: detector TimeoutError
    with monkeypatch.context() as mp:
        mp.setattr(
            v2_evidence_mod,
            "detect_recurring_transactions",
            lambda *_a, **kw: (kw["checkpoint"](), {})[1],
        )
        # Trigger timeout by making monotonic jump
        calls = iter([0.0, 10.0])
        mp.setattr(v2_evidence_mod, "monotonic", lambda: next(calls, 10.0))
        res_to = tools("bank_recurring_transactions")
        assert res_to.status == "unavailable"

    # Line 153: scoped_claims with missing document scope
    assert v2_evidence_mod.scoped_claims([], {"transactions": []}) == ()

    # Line 177: verified_kpi_text with empty evidence
    assert verified_kpi_text(()) == ""

    # Lines 198-218: verified_report_text
    assert (
        verified_report_text(
            ToolResult(
                "bank_monthly_cash_flow", None, "INR", "c", status="unavailable"
            ),
            data,
        )
        == ""
    )
    assert (
        verified_report_text(
            ToolResult(
                "bank_total_credit",
                Decimal("10"),
                "INR",
                "bank.total_credit.v1",
                report={"calculation_id": "bank.total_credit.v1"},
            ),
            data,
        )
        == ""
    )
    monthly = execute_tool("bank_monthly_cash_flow", {}, data)
    assert verified_report_text(monthly, data) != ""

    with monkeypatch.context() as mp:
        mp.setattr(
            v2_evidence_mod,
            "verify_tool_results_text",
            lambda *_a, **_kw: SimpleNamespace(valid=False),
        )
        with pytest.raises(AIValidationError):
            verified_report_text(monthly, data)


# ---------------------------------------------------------------------------
# 6. summary_v2.py
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_summary_v2_missing_branches(monkeypatch):
    # Lines 60-61, 69->68
    assert _sum_to_decimal("bad") is None
    assert _refs_from_raw(["not-a-dict"]) == []

    # Lines 132, 143->130
    rows, _ = _compute_merchant_concentration(
        {
            "currency": "INR",
            "transactions": [
                "not-a-dict",
                {"debit": "100", "description": "Coffee", "source_row": 0},
            ],
        }
    )
    assert len(rows) == 1

    # Lines 202, 212
    with pytest.raises(ValueError, match="currency"):
        await generate_summary_v2(uuid4(), uuid4(), {"transactions": []})
    with pytest.raises(ValueError, match="Unsupported"):
        await generate_summary_v2(uuid4(), uuid4(), {"currency": "INR"})

    def _make_fake_v2_tools(report_data):
        class _FakeV2Tools:
            def __init__(self, _d):
                pass

            async def run_async(self, fn, *args):
                return fn(*args)

            def __call__(self, name, _args=None):
                return ToolResult(
                    name=name,
                    value=Decimal("0")
                    if name == "bank_simulate_scenario"
                    else Decimal("100"),
                    unit="INR",
                    calculation_id=f"c.{name}",
                    status="available",
                    report=report_data,
                )

        return _FakeV2Tools

    # Lines 319->369 (months_raw with 1 month), 691->715 (empty cat_list),
    # 716-734 (dup_list non-empty), 748 (unusual_list non-empty), 790->806 (sav == 0)
    monkeypatch.setattr(
        summary_v2_mod,
        "V2Tools",
        _make_fake_v2_tools(
            {
                "months": [
                    {
                        "month": "2026-01",
                        "total_credit": 100,
                        "total_debit": 50,
                        "net_cash_flow": 50,
                    }
                ],
                "categories": [],
                "duplicate_groups": [
                    {
                        "group_id": "g1",
                        "date": "2026-01-01",
                        "direction": "debit",
                        "amount": Decimal("50"),
                        "source_refs": [],
                    }
                ],
                "recurring_streams": [],
                "unusual_transactions": [
                    {
                        "date": "2026-01-02",
                        "amount": Decimal("99"),
                        "reasons": ["spike"],
                    }
                ],
                "points": [],
                "runway": {"status": "unavailable"},
            }
        ),
    )
    res_bank_1 = await _generate_bank_summary_v2(
        uuid4(), uuid4(), _bank_data(), provider=_StubProvider(configured=False)
    )
    assert any(f.id == "finding_duplicates" for f in res_bank_1.findings)
    assert any(f.id == "finding_unusual" for f in res_bank_1.findings)

    # Also test 319->369 (months_raw with missing month)
    with monkeypatch.context() as mp:
        mp.setattr(
            summary_v2_mod,
            "V2Tools",
            _make_fake_v2_tools(
                {
                    "months": [{"month": None}, {"month": "2026-01"}],
                    "categories": [],
                    "duplicate_groups": [],
                    "recurring_streams": [],
                    "unusual_transactions": [],
                    "points": [],
                    "runway": {"status": "unavailable"},
                }
            ),
        )
        res_bank_none_m = await _generate_bank_summary_v2(
            uuid4(), uuid4(), _bank_data(), provider=_StubProvider(configured=False)
        )
        assert res_bank_none_m.version == "2.0"

    # Also test 320-325 (months_raw with 2 valid months), 790->806 (cat_list non-empty, sim returns 0)
    with monkeypatch.context() as mp:
        mp.setattr(
            summary_v2_mod,
            "V2Tools",
            _make_fake_v2_tools(
                {
                    "months": [{"month": "2026-01"}, {"month": "2026-02"}],
                    "month_a": {
                        "month": "2026-01",
                        "total_credit": 100,
                        "total_debit": 50,
                        "net_cash_flow": 50,
                    },
                    "month_b": {
                        "month": "2026-02",
                        "total_credit": 120,
                        "total_debit": 60,
                        "net_cash_flow": 60,
                    },
                    "credit_difference": "20",
                    "debit_difference": "10",
                    "net_cash_flow_difference": "10",
                    "categories": [
                        {
                            "category": "Dining",
                            "amount": Decimal("100"),
                            "percentage": Decimal("100"),
                            "transaction_count": 1,
                            "source_refs": [],
                        }
                    ],
                    "duplicate_groups": [],
                    "recurring_streams": [],
                    "unusual_transactions": [],
                    "points": [],
                    "runway": {"status": "unavailable"},
                }
            ),
        )
        res_bank_2 = await _generate_bank_summary_v2(
            uuid4(), uuid4(), _bank_data(), provider=_StubProvider(configured=False)
        )
        assert not any(
            r.id == "rec_category_optimization" for r in res_bank_2.recommendations
        )

    # Lines 1039, 1068-1069: balance sheet cr < 1.0 and missing current assets/liabilities
    def _make_bs_v2_tools(wc_val, cr_val):
        class _FakeBSV2Tools:
            def __init__(self, _d):
                pass

            def __call__(self, name, _args=None):
                if name == "balance_sheet_verify_reconciliation":
                    return ToolResult(
                        name, Decimal("0"), "INR", "bs.recon.v1", status="available"
                    )
                if name == "balance_sheet_working_capital":
                    return ToolResult(
                        name,
                        wc_val,
                        "INR",
                        "bs.wc.v1",
                        status="available" if wc_val is not None else "unavailable",
                    )
                return ToolResult(
                    name,
                    cr_val,
                    "ratio",
                    "bs.cr.v1",
                    status="available" if cr_val is not None else "unavailable",
                )

        return _FakeBSV2Tools

    with monkeypatch.context() as mp:
        mp.setattr(
            summary_v2_mod,
            "V2Tools",
            _make_bs_v2_tools(Decimal("-200"), Decimal("0.33")),
        )
        res_bs_low = await _generate_balance_sheet_summary_v2(
            uuid4(),
            uuid4(),
            _bs_data(balanced=True, current_ratio_low=True),
            provider=_StubProvider(configured=False),
        )
        assert any(r.id == "rec_improve_liquidity" for r in res_bs_low.recommendations)

    with monkeypatch.context() as mp:
        mp.setattr(summary_v2_mod, "V2Tools", _make_bs_v2_tools(None, None))
        res_bs_unrel = await _generate_balance_sheet_summary_v2(
            uuid4(),
            uuid4(),
            _bs_data(balanced=True, missing_current=True),
            provider=_StubProvider(configured=False),
        )
        assert res_bs_unrel.version == "2.0"


# ---------------------------------------------------------------------------
# 7. chatbot_v2.py
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_chatbot_v2_helpers_and_blocks(monkeypatch):
    # Lines 89, 93, 96, 103, 107-108, 134
    stub = _StubProvider()
    assert _default_llm(stub) is stub
    monkeypatch.setattr(
        chatbot_v2_mod,
        "get_settings",
        lambda: Settings(llm_provider="gemini", gemini_api_key=None),
    )
    assert isinstance(_default_llm(None), GeminiProvider)
    monkeypatch.setattr(
        chatbot_v2_mod,
        "get_settings",
        lambda: Settings(llm_provider="groq", groq_api_key=None, gemini_api_key=None),
    )
    assert isinstance(_default_llm(None), GroqProvider)
    monkeypatch.setattr(
        chatbot_v2_mod,
        "get_settings",
        lambda: Settings(llm_provider="auto", groq_api_key=None, gemini_api_key=None),
    )
    assert isinstance(_default_llm(None), GroqProvider)
    assert _v2_to_decimal(True) is None
    assert _v2_to_decimal("bad") is None

    # Lines 156->158, 201, 208->653, 275-277, 319-323, 381, 419-424, 464-465, 501-502, 538-540, 565->653, 654-677
    blocks, lims = _blocks_from_tool_results(
        [
            ToolResult(
                "bank_total_credit",
                None,
                "INR",
                "c0",
                status="unavailable",
                reason=None,
            ),
            ToolResult(
                "bank_total_credit", Decimal("10"), "INR", "c1", status="available"
            ),
            ToolResult(
                "bank_monthly_cash_flow",
                None,
                "INR",
                "c3",
                status="available",
                report={"months": []},
            ),
            ToolResult(
                "bank_monthly_cash_flow",
                None,
                "INR",
                "c3",
                status="available",
                report={"months": []},
            ),
            ToolResult(
                "bank_spending_categories",
                None,
                "INR",
                "c2",
                status="available",
                report={"categories": []},
            ),
            ToolResult(
                "bank_compare_months",
                None,
                "INR",
                "c4",
                status="available",
                report={
                    "month_a": {"month": "2026-01"},
                    "month_b": {"month": "2026-02"},
                },
            ),
            ToolResult(
                "bank_category_transactions",
                None,
                "INR",
                "c5",
                status="available",
                report={
                    "categories": [
                        {
                            "category": "Dining",
                            "transactions": [
                                {
                                    "date": "2026-01-01",
                                    "amount": "50",
                                    "description": "Cafe",
                                }
                            ],
                        }
                    ]
                },
            ),
            ToolResult(
                "bank_recurring_transactions",
                None,
                "INR",
                "c6",
                status="available",
                report={"recurring_streams": []},
            ),
            ToolResult(
                "bank_duplicate_transactions",
                None,
                "INR",
                "c7",
                status="available",
                report={
                    "duplicate_groups": [
                        {
                            "group_id": "g1",
                            "date": "2026-01-01",
                            "direction": "debit",
                            "amount": "50",
                        }
                    ]
                },
            ),
            ToolResult(
                "bank_unusual_transactions",
                None,
                "INR",
                "c8",
                status="available",
                report={"unusual_transactions": []},
            ),
            ToolResult(
                "bank_projections",
                None,
                "INR",
                "c9",
                status="available",
                report={"points": []},
            ),
            ToolResult(
                "bank_projections",
                None,
                "INR",
                "c9b",
                status="available",
                report={"points": [{"month": "2026-03", "expected_balance": "100"}]},
            ),
            ToolResult(
                "unknown_tool",
                None,
                "INR",
                "c9c",
                status="available",
            ),
            ToolResult(
                "financial_calculator",
                Decimal("2"),
                "INR",
                "c10",
                status="available",
            ),
        ],
        "INR",
    )
    assert lims == []
    assert any(b.type == "findings" for b in blocks)
    blocks_proj, _ = _blocks_from_tool_results(
        [
            ToolResult(
                "bank_projections",
                None,
                "INR",
                "c9b",
                status="available",
                report={"points": [{"month": "2026-03", "expected_balance": "100"}]},
            )
        ],
        "INR",
    )
    assert any(b.type == "chart" for b in blocks_proj)

    # Lines 717->725, 733->741, 742
    sugg = _suggest_follow_ups(
        True,
        [
            ToolResult("bank_monthly_cash_flow", None, "INR", "c"),
            ToolResult("bank_unusual_transactions", None, "INR", "c"),
        ],
    )
    assert len(sugg) <= 3
    assert len(_suggest_follow_ups(False, [])) == 2

    # Lines 773->770, 775, 779-790
    assert (
        _category("tell me about it", [{"role": "user", "content": "nothing"}]) is None
    )
    assert (
        _transaction_keyword(
            "show those again",
            [
                {"role": "user", "content": "unrelated"},
                {"role": "assistant", "content": 'ignore "ignored"'},
                {"role": "user", "content": 'transactions for "Netflix"'},
            ],
        )
        == "netflix"
    )
    assert (
        _transaction_keyword(
            "show those again", [{"role": "assistant", "content": "hi"}]
        )
        is None
    )

    # Lines 794-812, 803->805, 846
    assert "Conditional closing balance" in _report_answer(
        ToolResult(
            "bank_projections",
            None,
            "INR",
            "c",
            report={
                "points": [{"month": "2026-03", "expected_balance": "100"}],
                "runway": {"value": None},
            },
        ),
        _bank_data(),
    )

    # Lines 794-812, 846
    assert "match the filters" in _report_answer(
        ToolResult(
            "bank_query_transactions",
            Decimal("100"),
            "INR",
            "c",
            report={"match_count": 1},
        ),
        _bank_data(),
    )
    assert "Recorded debit change" in _report_answer(
        ToolResult(
            "bank_compare_months",
            None,
            "INR",
            "c",
            report={
                "month_a": {"month": "2026-01"},
                "month_b": {"month": "2026-02"},
                "debit_difference": "50",
            },
        ),
        _bank_data(),
    )
    assert "Cash runway" in _report_answer(
        ToolResult(
            "bank_projections",
            None,
            "INR",
            "c",
            report={
                "points": [{"month": "2026-03", "expected_balance": "100"}],
                "runway": {"value": "4"},
            },
        ),
        _bank_data(),
    )
    assert "Detected 1 recurring" in _report_answer(
        ToolResult(
            "bank_recurring_transactions",
            None,
            "INR",
            "c",
            report={"recurring_streams": [{"direction": "debit"}]},
        ),
        _bank_data(),
    )
    assert (
        _scenario_text(
            ToolResult(
                "bank_simulate_scenario",
                None,
                "INR",
                "c",
                status="unavailable",
                reason="nope",
            )
        )
        == "nope"
    )
    assert _scenario_percentage("minus -10%") is None


@pytest.mark.anyio
async def test_chatbot_v2_offline_and_online_paths():
    unconf = _StubProvider(configured=False)
    bank = _bank_data()
    bs = _bs_data()

    # Lines 1191, 1193, 1195, 134 (validation + disconnect)
    with pytest.raises(ValueError, match="empty"):
        await chat_v2_with_workspace("   ", bank, provider=unconf)
    with pytest.raises(ValueError, match="2000"):
        await chat_v2_with_workspace("x" * 2001, bank, provider=unconf)
    with pytest.raises(ValueError, match="Unsupported"):
        await chat_v2_with_workspace("hi", {"currency": "INR"}, provider=unconf)
    with pytest.raises(RequestCancelledError):
        await chat_v2_with_workspace(
            "hi",
            bank,
            provider=unconf,
            is_disconnected=lambda: asyncio.sleep(0, result=True),
        )

    # Line 1202 (history > 12000 chars)
    long_hist = [
        {"role": "user", "content": "a" * 7000},
        {"role": "user", "content": "b" * 7000},
    ]
    await chat_v2_with_workspace("hello", bank, history=long_hist, provider=unconf)

    # Lines 914 (balance sheet scenario), 958-969 (top spending category), 984 (asked category)
    assert (
        "Debit scenarios require a bank statement"
        in (
            await chat_v2_with_workspace(
                "What if I reduce spending by 10%?", bs, provider=unconf
            )
        ).text
    )
    assert (
        await chat_v2_with_workspace(
            "Reduce my top spending category by 10%", bank, provider=unconf
        )
    ).text
    assert (
        await chat_v2_with_workspace("Reduce coffee by 10%", bank, provider=unconf)
    ).text

    # Lines 1029-1030, 1036-1040, 1044-1076, 1086->1153, 1092-1104, 1106-1111, 1138-1141, 1145-1148
    for q in [
        "Show my projections",
        "Check anomaly items",
        "Check duplicate transactions",
        "Check duplicate and unusual transactions",
        "Compare 2026-01 and 2026-02",
        "Show 2026-01 month",
        "Show those months",
        "Compare those months",
        "Show my spending categories",
        "Show debit transactions",
        "Show recurring subscriptions",
        "Give me an overview",
    ]:
        if q == "Show those months":
            hist = [
                {"role": "assistant", "content": "2026-01"},
                {"role": "user", "content": "no dates"},
                {"role": "user", "content": "Check 2026-01 and 2026-02"},
            ]
        elif q == "Compare those months":
            hist = [
                {"role": "assistant", "content": "2026-01"},
                {"role": "user", "content": "no dates"},
            ]
        else:
            hist = None
        res = await chat_v2_with_workspace(q, bank, history=hist, provider=unconf)
        assert res.text

    # Balance sheet overview (1145-1148)
    assert (
        await chat_v2_with_workspace("Give me an overview", bs, provider=unconf)
    ).text

    # Single-month bank data for 1076 ("Two recorded months are required") and empty categories for 969 & 1086->1153
    one_month_bank = _bank_data(
        txs=[
            {
                "date": "2026-01-01",
                "description": "Salary",
                "credit": Decimal("100.00"),
                "debit": Decimal("0.00"),
                "balance": Decimal("1100.00"),
                "source_row": 1,
            }
        ]
    )
    assert (
        await chat_v2_with_workspace(
            "Reduce my top spending category by 10%", one_month_bank, provider=unconf
        )
    ).text
    assert (
        "Two recorded months"
        in (
            await chat_v2_with_workspace(
                "Compare months", one_month_bank, provider=unconf
            )
        ).text
    )
    assert (
        await chat_v2_with_workspace(
            "Show spending categories", one_month_bank, provider=unconf
        )
    ).text

    # Online LLM paths: 1249->1326 (exhaust max_turns -> 1337), 1258 (>4 tool calls),
    # 1280->1318 (disallowed tool), 1291 (tool raises ValueError), 1315-1317 (verified_report_text),
    # 1342->1344, 1347-1354
    too_many_calls = [
        ToolCall(id=str(i), name="bank_total_credit", arguments={}) for i in range(5)
    ]
    with pytest.raises(AIValidationError, match="Too many tool requests"):
        await chat_v2_with_workspace(
            "Total credit?",
            bank,
            provider=_StubProvider(
                [
                    GroqResponse(
                        content=None,
                        tool_calls=too_many_calls,
                        finish_reason="tool_calls",
                    )
                ]
            ),
        )

    # Max turns exhausted -> reply is None -> line 1337
    with pytest.raises(AIValidationError, match="did not complete"):
        await chat_v2_with_workspace(
            "Total credit?",
            bank,
            max_turns=1,
            provider=_StubProvider(
                [
                    GroqResponse(
                        content=None,
                        tool_calls=[
                            ToolCall(id="1", name="disallowed_tool", arguments={})
                        ],
                        finish_reason="tool_calls",
                    )
                ]
            ),
        )

    # Tool raises ValueError (1291), monthly tool populates verified_facts (1315-1317),
    # simulate scenario + unavailable tool + report tool (1347-1354)
    llm_multi = _StubProvider(
        [
            GroqResponse(
                content=None,
                tool_calls=[
                    ToolCall(id="1", name="bank_projections", arguments={"months": 99}),
                    ToolCall(id="2", name="bank_monthly_cash_flow", arguments={}),
                    ToolCall(
                        id="3",
                        name="bank_simulate_scenario",
                        arguments={"reduce_percent": "10"},
                    ),
                    ToolCall(
                        id="4",
                        name="bank_compare_months",
                        arguments={"month_a": "2099-01", "month_b": "2099-02"},
                    ),
                ],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content=None,
                tool_calls=[
                    ToolCall(
                        id="5",
                        name="bank_unusual_transactions",
                        arguments={},
                    ),
                ],
                finish_reason="tool_calls",
            ),
            GroqResponse(
                content="Here is the verified breakdown.",
                tool_calls=[],
                finish_reason="stop",
            ),
        ]
    )
    res_online = await chat_v2_with_workspace("Analyze", bank, provider=llm_multi)
    assert "modeled debit reduction" in res_online.text
