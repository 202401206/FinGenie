"""Conversational Assistant V2: history-aware, multi-block, streaming & Number-Guard-verified."""

from __future__ import annotations

import json
import re
from collections.abc import Awaitable, Callable
from decimal import Decimal
from typing import Any

from app.ai.guard_retry import verify_and_retry_text
from app.ai.providers import GeminiProvider, GroqProvider, LLMProvider
from app.ai.tools import FINANCIAL_TOOLS, ToolResult, execute_tool, merge_source_refs
from app.core.config import get_settings
from app.schemas.ai_v2 import (
    ChartBlock,
    ChartData,
    ChartSeries,
    ChatV2Response,
    MetricCard,
    MetricsBlock,
    ResponseBlock,
    ScenarioBlock,
    ScenarioInput,
    ScenarioParameter,
    ScenarioResult,
    SuggestedAction,
    TableBlock,
    TableColumn,
    TableData,
    TextBlock,
    TransactionItem,
    TransactionsBlock,
    UnavailableBlock,
)
from app.schemas.responses import SourceRefModel

EventCallback = Callable[[str, dict[str, Any]], Awaitable[None]]
DisconnectCheck = Callable[[], Awaitable[bool]]

SYSTEM_CHAT_V2_PROMPT = (
    "You are FinGenie V2, an autonomous financial assistant helping users understand bank statements and balance sheets.\n"
    "ADAPTIVE RESPONSE LENGTH:\n"
    "- Match response length to the question: greetings or single-metric questions get 1-2 crisp sentences; "
    "analytical questions get concise explanations of the key drivers; full audits get structured highlights.\n"
    "- The UI renders charts, tables, metrics, transactions, and interactive scenarios automatically from your tool calls, "
    "so focus your prose on interpreting the numbers and answering the user's question directly.\n"
    "CONVERSATION CONTEXT:\n"
    "- Use the provided conversation history to resolve references like 'that', 'it', 'last month', or 'why is that so high?'.\n"
    "TOOLKIT & NUMBER GUARD (STRICT):\n"
    "- Never compute arithmetic in prose or invent numbers.\n"
    "- Cite ONLY exact verbatim numbers and currency/percent units from tool outputs.\n"
    "- Never output calendar years, ISO dates, or English number words ('one', 'two', 'three', 'zero', etc.).\n"
    "- Place negative signs directly before digits ('INR -500.00', never '-INR 500.00').\n"
    "- Only refuse external data not in the document (credit scores, stock prices, tax laws)."
)


class RequestCancelledError(Exception):
    """Raised when the client disconnects during streaming execution."""


def _default_llm(provider: LLMProvider | None) -> LLMProvider:
    if provider is not None:
        return provider
    cfg = get_settings()
    choice = (getattr(cfg, "llm_provider", "auto") or "auto").strip().lower()
    if choice == "gemini":
        return GeminiProvider(settings=cfg)
    groq = GroqProvider()
    if choice == "groq" or groq.is_configured:
        return groq
    gemini = GeminiProvider(settings=cfg)
    return gemini if gemini.is_configured else groq


def _to_decimal(val: Any) -> Decimal | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        return Decimal(str(val))
    except Exception:
        return None


def _refs_from_tool(tr: ToolResult) -> list[SourceRefModel]:
    return [
        SourceRefModel(
            document_id=str(r.document_id or ""),
            sheet_name=r.sheet_name,
            source_rows=list(r.source_rows),
            field_paths=list(r.field_paths),
        )
        for r in tr.source_refs
    ]


async def _emit(
    on_event: EventCallback | None,
    event: str,
    payload: dict[str, Any],
) -> None:
    if on_event is not None:
        await on_event(event, payload)


async def _check_cancelled(is_disconnected: DisconnectCheck | None) -> None:
    if is_disconnected is not None and await is_disconnected():
        raise RequestCancelledError("Client disconnected.")


def _blocks_from_tool_results(
    tool_results: list[ToolResult],
    currency: str,
) -> tuple[list[ResponseBlock], list[str]]:
    """Convert executed deterministic ToolResults into structured UI blocks."""
    blocks: list[ResponseBlock] = []
    limitations: list[str] = []
    metric_cards: list[MetricCard] = []
    idx = 1

    def next_id(prefix: str) -> str:
        nonlocal idx
        val = f"{prefix}_{idx}"
        idx += 1
        return val

    seen_tools: set[str] = set()
    for tr in tool_results:
        if tr.status == "unavailable":
            if tr.reason:
                limitations.append(tr.reason)
            blocks.append(
                UnavailableBlock(
                    id=next_id("unavail"),
                    topic=tr.name,
                    reason=tr.reason or f"{tr.name} is unavailable for this document.",
                    limitations=[tr.reason] if tr.reason else [],
                )
            )
            continue

        if tr.name in {
            "bank_total_credit",
            "bank_total_debit",
            "bank_net_cash_flow",
            "bank_closing_balance",
            "balance_sheet_working_capital",
            "balance_sheet_current_ratio",
            "balance_sheet_verify_reconciliation",
            "financial_calculator",
        }:
            val = tr.value if isinstance(tr.value, Decimal) else _to_decimal(tr.value)
            metric_cards.append(
                MetricCard(
                    id=tr.name,
                    label=tr.name.replace("bank_", "")
                    .replace("balance_sheet_", "")
                    .replace("_", " ")
                    .title(),
                    value=val,
                    unit=tr.unit,
                    description=f"Verified calculation ({tr.calculation_id}).",
                    status=tr.status,
                    reason=tr.reason,
                    calculation_id=tr.calculation_id,
                    source_refs=_refs_from_tool(tr),
                )
            )
            continue

        if tr.name in seen_tools and tr.name not in {
            "bank_simulate_scenario",
            "bank_query_transactions",
        }:
            continue
        seen_tools.add(tr.name)

        rep = tr.report or {}

        if tr.name == "bank_spending_categories":
            cats = [
                c
                for c in (rep.get("categories") or [])
                if (_to_decimal(c.get("amount")) or 0) > 0
            ]
            if cats:
                blocks.append(
                    ChartBlock(
                        id=next_id("chart"),
                        chart=ChartData(
                            id="spending_by_category",
                            title="Spending by Category",
                            chart_type="donut",
                            unit=currency,
                            labels=[str(c.get("category")) for c in cats],
                            series=[
                                ChartSeries(
                                    key="amount",
                                    label="Amount",
                                    data=[_to_decimal(c.get("amount")) for c in cats],
                                    percentages=[
                                        _to_decimal(c.get("percentage")) for c in cats
                                    ],
                                )
                            ],
                            calculation_id=tr.calculation_id,
                            source_refs=_refs_from_tool(tr),
                        ),
                    )
                )
                blocks.append(
                    TableBlock(
                        id=next_id("table"),
                        table=TableData(
                            id="spending_categories_table",
                            title="Category Breakdown",
                            columns=[
                                TableColumn(
                                    key="category", label="Category", type="string"
                                ),
                                TableColumn(
                                    key="amount",
                                    label="Amount",
                                    type="currency",
                                    unit=currency,
                                ),
                                TableColumn(
                                    key="percentage", label="Share %", type="percent"
                                ),
                                TableColumn(
                                    key="transaction_count",
                                    label="Count",
                                    type="number",
                                ),
                            ],
                            rows=[
                                {
                                    "category": c.get("category"),
                                    "amount": float(_to_decimal(c.get("amount")) or 0),
                                    "percentage": float(
                                        _to_decimal(c.get("percentage")) or 0
                                    ),
                                    "transaction_count": c.get("transaction_count"),
                                }
                                for c in cats
                            ],
                            calculation_id=tr.calculation_id,
                            source_refs=_refs_from_tool(tr),
                        ),
                    )
                )

        elif tr.name == "bank_monthly_cash_flow":
            months = rep.get("months") or []
            if months:
                blocks.append(
                    ChartBlock(
                        id=next_id("chart"),
                        chart=ChartData(
                            id="monthly_cash_flow",
                            title="Monthly Cash Flow",
                            chart_type="bar",
                            unit=currency,
                            labels=[str(m.get("month")) for m in months],
                            series=[
                                ChartSeries(
                                    key="credit",
                                    label="Credits",
                                    data=[
                                        _to_decimal(m.get("total_credit"))
                                        for m in months
                                    ],
                                ),
                                ChartSeries(
                                    key="debit",
                                    label="Debits",
                                    data=[
                                        _to_decimal(m.get("total_debit"))
                                        for m in months
                                    ],
                                ),
                                ChartSeries(
                                    key="net",
                                    label="Net",
                                    data=[
                                        _to_decimal(m.get("net_cash_flow"))
                                        for m in months
                                    ],
                                ),
                            ],
                            calculation_id=tr.calculation_id,
                            source_refs=_refs_from_tool(tr),
                        ),
                    )
                )

        elif tr.name == "bank_compare_months":
            ma = rep.get("month_a") or {}
            mb = rep.get("month_b") or {}
            ma_label = str(ma.get("month") or "Month A")
            mb_label = str(mb.get("month") or "Month B")
            blocks.append(
                TableBlock(
                    id=next_id("table"),
                    table=TableData(
                        id="month_comparison",
                        title=f"Comparison ({ma_label} vs {mb_label})",
                        columns=[
                            TableColumn(key="metric", label="Metric", type="string"),
                            TableColumn(
                                key="month_a",
                                label=ma_label,
                                type="currency",
                                unit=currency,
                            ),
                            TableColumn(
                                key="month_b",
                                label=mb_label,
                                type="currency",
                                unit=currency,
                            ),
                            TableColumn(
                                key="delta",
                                label="Delta",
                                type="currency",
                                unit=currency,
                            ),
                        ],
                        rows=[
                            {
                                "metric": "Credits",
                                "month_a": float(
                                    _to_decimal(ma.get("total_credit")) or 0
                                ),
                                "month_b": float(
                                    _to_decimal(mb.get("total_credit")) or 0
                                ),
                                "delta": float(
                                    _to_decimal(rep.get("credit_difference")) or 0
                                ),
                            },
                            {
                                "metric": "Debits",
                                "month_a": float(
                                    _to_decimal(ma.get("total_debit")) or 0
                                ),
                                "month_b": float(
                                    _to_decimal(mb.get("total_debit")) or 0
                                ),
                                "delta": float(
                                    _to_decimal(rep.get("debit_difference")) or 0
                                ),
                            },
                            {
                                "metric": "Net Cash Flow",
                                "month_a": float(
                                    _to_decimal(ma.get("net_cash_flow")) or 0
                                ),
                                "month_b": float(
                                    _to_decimal(mb.get("net_cash_flow")) or 0
                                ),
                                "delta": float(
                                    _to_decimal(rep.get("net_cash_flow_difference"))
                                    or 0
                                ),
                            },
                        ],
                        calculation_id=tr.calculation_id,
                        source_refs=_refs_from_tool(tr),
                    ),
                )
            )

        elif tr.name in {"bank_query_transactions", "bank_category_transactions"}:
            txs = rep.get("transactions") or []
            if not txs and rep.get("categories"):
                txs = [
                    t for c in rep["categories"] for t in (c.get("transactions") or [])
                ]
            items = [
                TransactionItem(
                    date=str(t.get("date") or ""),
                    description=str(t.get("description") or ""),
                    amount=_to_decimal(
                        t.get("amount") or t.get("debit") or t.get("credit")
                    )
                    or Decimal("0"),
                    direction="credit"
                    if str(t.get("direction") or "").lower() == "credit"
                    else "debit",
                    category=t.get("category"),
                    flags=[],
                )
                for t in txs[:25]
            ]
            blocks.append(
                TransactionsBlock(
                    id=next_id("txs"),
                    title="Matching Transactions",
                    currency=currency,
                    total_count=len(txs),
                    items=items,
                    calculation_id=tr.calculation_id,
                )
            )

        elif tr.name == "bank_recurring_transactions":
            streams = rep.get("recurring_streams") or []
            blocks.append(
                TableBlock(
                    id=next_id("table"),
                    table=TableData(
                        id="recurring_streams",
                        title="Recurring Payments",
                        columns=[
                            TableColumn(
                                key="description", label="Description", type="string"
                            ),
                            TableColumn(key="cadence", label="Cadence", type="string"),
                            TableColumn(
                                key="average_amount",
                                label="Avg Amount",
                                type="currency",
                                unit=currency,
                            ),
                            TableColumn(
                                key="occurrence_count",
                                label="Occurrences",
                                type="number",
                            ),
                        ],
                        rows=[
                            {
                                "description": s.get("description"),
                                "cadence": s.get("cadence"),
                                "average_amount": float(
                                    _to_decimal(s.get("average_amount")) or 0
                                ),
                                "occurrence_count": s.get("occurrence_count"),
                            }
                            for s in streams
                        ],
                        calculation_id=tr.calculation_id,
                        source_refs=_refs_from_tool(tr),
                    ),
                )
            )

        elif tr.name == "bank_duplicate_transactions":
            groups = rep.get("duplicate_groups") or []
            blocks.append(
                TableBlock(
                    id=next_id("table"),
                    table=TableData(
                        id="duplicate_groups",
                        title="Potential Duplicate Transactions",
                        columns=[
                            TableColumn(key="group_id", label="Group", type="string"),
                            TableColumn(key="date", label="Date", type="date"),
                            TableColumn(
                                key="direction", label="Direction", type="string"
                            ),
                            TableColumn(
                                key="amount",
                                label="Amount",
                                type="currency",
                                unit=currency,
                            ),
                        ],
                        rows=[
                            {
                                "group_id": g.get("group_id"),
                                "date": str(g.get("date") or ""),
                                "direction": g.get("direction"),
                                "amount": float(_to_decimal(g.get("amount")) or 0),
                            }
                            for g in groups
                        ],
                        calculation_id=tr.calculation_id,
                        source_refs=_refs_from_tool(tr),
                    ),
                )
            )

        elif tr.name == "bank_unusual_transactions":
            unusual = rep.get("unusual_transactions") or []
            blocks.append(
                TableBlock(
                    id=next_id("table"),
                    table=TableData(
                        id="unusual_transactions",
                        title="Unusual Transactions",
                        columns=[
                            TableColumn(key="date", label="Date", type="date"),
                            TableColumn(
                                key="description", label="Description", type="string"
                            ),
                            TableColumn(
                                key="amount",
                                label="Amount",
                                type="currency",
                                unit=currency,
                            ),
                            TableColumn(key="reasons", label="Reasons", type="string"),
                        ],
                        rows=[
                            {
                                "date": str(u.get("date") or ""),
                                "description": u.get("description"),
                                "amount": float(_to_decimal(u.get("amount")) or 0),
                                "reasons": "; ".join(u.get("reasons") or []),
                            }
                            for u in unusual
                        ],
                        calculation_id=tr.calculation_id,
                        source_refs=_refs_from_tool(tr),
                    ),
                )
            )

        elif tr.name == "bank_projections":
            pts = rep.get("points") or rep.get("projected_balances") or []
            if pts:
                blocks.append(
                    ChartBlock(
                        id=next_id("chart"),
                        chart=ChartData(
                            id="projected_balances",
                            title="Projected Closing Balance",
                            chart_type="line",
                            unit=currency,
                            labels=[str(p.get("month")) for p in pts],
                            series=[
                                ChartSeries(
                                    key="expected_balance",
                                    label="Expected Balance",
                                    data=[
                                        _to_decimal(p.get("expected_balance"))
                                        for p in pts
                                    ],
                                )
                            ],
                            calculation_id=tr.calculation_id,
                            source_refs=_refs_from_tool(tr),
                        ),
                    )
                )

        elif tr.name == "bank_simulate_scenario":
            sav = _to_decimal(rep.get("estimated_savings")) or Decimal("0")
            curr_debit = _to_decimal(rep.get("current_total_debit")) or Decimal("0")
            curr_net = _to_decimal(rep.get("current_net_cash_flow")) or Decimal("0")
            proj_net = _to_decimal(rep.get("projected_net_cash_flow")) or Decimal("0")
            pct = _to_decimal(rep.get("reduce_percent"))
            params: list[ScenarioParameter] = []
            formulas = [
                "projected_net_cash_flow = current_net_cash_flow + estimated_savings"
            ]
            if pct is not None:
                params.append(
                    ScenarioParameter(
                        key="reduce_percent",
                        label="Reduction %",
                        type="number",
                        unit="percent",
                        min=Decimal("0"),
                        max=Decimal("100"),
                        step=Decimal("5"),
                        default=pct,
                        current_value=pct,
                    )
                )
                formulas.insert(
                    0, "estimated_savings = target_spend * (reduce_percent / 100)"
                )
            blocks.append(
                ScenarioBlock(
                    id=next_id("scenario"),
                    title="What-If Savings Scenario",
                    description="Interactive simulation backed by verified statement totals.",
                    verified_inputs=[
                        ScenarioInput(
                            key="current_total_debit",
                            label="Current Total Debits",
                            value=curr_debit,
                            unit=currency,
                            calculation_id="bank.total_debit.v1",
                            source_refs=_refs_from_tool(tr),
                        ),
                        ScenarioInput(
                            key="current_net_cash_flow",
                            label="Current Net Cash Flow",
                            value=curr_net,
                            unit=currency,
                            calculation_id="bank.net_cash_flow.v1",
                            source_refs=_refs_from_tool(tr),
                        ),
                    ],
                    parameters=params,
                    formulas=formulas,
                    results=[
                        ScenarioResult(
                            key="estimated_savings",
                            label="Estimated Savings",
                            value=sav,
                            unit=currency,
                            calculation_id=tr.calculation_id,
                        ),
                        ScenarioResult(
                            key="projected_net_cash_flow",
                            label="Projected Net Cash Flow",
                            value=proj_net,
                            unit=currency,
                            calculation_id=tr.calculation_id,
                        ),
                    ],
                    source_refs=_refs_from_tool(tr),
                )
            )

    if metric_cards:
        blocks.insert(
            0,
            MetricsBlock(id="metrics_0", title="Verified Metrics", items=metric_cards),
        )

    return blocks, list(dict.fromkeys(limitations))


def _suggest_follow_ups(
    is_bank: bool, executed_tools: list[ToolResult]
) -> list[SuggestedAction]:
    names = {t.name for t in executed_tools}
    if is_bank:
        suggestions: list[SuggestedAction] = []
        if "bank_spending_categories" not in names:
            suggestions.append(
                SuggestedAction(
                    label="Spending breakdown",
                    prompt="Show my spending categories",
                    action_type="query",
                )
            )
        if "bank_monthly_cash_flow" not in names:
            suggestions.append(
                SuggestedAction(
                    label="Monthly cash flow",
                    prompt="Break down my monthly cash flow",
                    action_type="query",
                )
            )
        if "bank_simulate_scenario" not in names:
            suggestions.append(
                SuggestedAction(
                    label="Simulate 20% cut",
                    prompt="What if I reduce my top spending category by 20%?",
                    action_type="scenario",
                )
            )
        if "bank_unusual_transactions" not in names:
            suggestions.append(
                SuggestedAction(
                    label="Check anomalies",
                    prompt="Flag any unusual or duplicate transactions",
                    action_type="query",
                )
            )
        return suggestions[:3]
    return [
        SuggestedAction(
            label="Check liquidity",
            prompt="What is my working capital and current ratio?",
            action_type="query",
        ),
        SuggestedAction(
            label="Verify reconciliation",
            prompt="Is the balance sheet balanced?",
            action_type="query",
        ),
    ]


def _resolve_history_topic(history: list[dict[str, str]] | None) -> str:
    if not history:
        return ""
    return " ".join(str(t.get("content") or "") for t in history[-4:]).casefold()


async def _offline_chat_v2(
    message: str,
    data: dict[str, Any],
    history: list[dict[str, str]] | None,
    on_event: EventCallback | None,
    is_disconnected: DisconnectCheck | None,
) -> ChatV2Response:
    await _check_cancelled(is_disconnected)
    is_bank = "transactions" in data
    currency = str(data.get("currency") or "unknown")
    q = message.casefold().strip()
    hist_text = _resolve_history_topic(history)

    if q in {"hi", "hello", "hey", "help"}:
        return ChatV2Response(
            text="Hello! Ask me about your cash flow, spending categories, recurring payments, anomalies, or what-if savings scenarios."
            if is_bank
            else "Hello! Ask me about your balance sheet reconciliation, working capital, current ratio, or asset composition.",
            blocks=[
                TextBlock(
                    id="txt_1",
                    markdown="Hello! Ask me about your financial document and I will run verified calculations for you.",
                )
            ],
            suggestions=_suggest_follow_ups(is_bank, []),
        )

    if any(w in q for w in ("credit score", "stock price", "tax law", "crypto")):
        return ChatV2Response(
            text="I can only analyze verified data inside your uploaded financial document.",
            blocks=[
                UnavailableBlock(
                    id="unavail_1",
                    topic="external_data",
                    reason="External data such as credit scores, stock prices, or tax rules is not in your workspace document.",
                    limitations=[
                        "FinGenie only answers from verified workspace documents."
                    ],
                )
            ],
            suggestions=_suggest_follow_ups(is_bank, []),
        )

    executed: list[ToolResult] = []
    narrative_parts: list[str] = []

    async def run(name: str, args: dict[str, Any] | None = None) -> ToolResult:
        await _check_cancelled(is_disconnected)
        await _emit(
            on_event, "tool_start", {"tool": name, "message": f"Running {name}..."}
        )
        res = execute_tool(name, args or {}, data)
        executed.append(res)
        await _emit(
            on_event,
            "tool_result",
            {"tool": name, "status": res.status, "calculation_id": res.calculation_id},
        )
        return res

    if is_bank:
        if any(w in q for w in ("what if", "simulate", "reduce", "cut", "save")):
            pct_match = re.search(r"(\d+(?:\.\d+)?)\s*%", q)
            pct = float(pct_match.group(1)) if pct_match else 20.0
            cats = await run("bank_spending_categories")
            cat_list = [
                c
                for c in ((cats.report or {}).get("categories") or [])
                if (_to_decimal(c.get("amount")) or 0) > 0
            ]
            target_cat = (
                str(cat_list[0].get("category")) if cat_list else "Food and Groceries"
            )
            for c in cat_list:
                cname = str(c.get("category") or "")
                if cname.casefold() in q or cname.casefold() in hist_text:
                    target_cat = cname
                    break
            sim = await run(
                "bank_simulate_scenario",
                {"reduce_category": target_cat, "reduce_percent": pct},
            )
            sav = sim.value
            proj_net = (sim.report or {}).get("projected_net_cash_flow")
            narrative_parts.append(
                f"Reducing {target_cat} by {pct}% saves {currency} {sav} and brings net cash flow to {currency} {proj_net}."
            )
        elif any(w in q for w in ("why", "high", "driver", "merchant")) and (
            "food" in q or "spending" in hist_text or "food" in hist_text
        ):
            cats = await run("bank_spending_categories")
            cat_list = [
                c
                for c in ((cats.report or {}).get("categories") or [])
                if (_to_decimal(c.get("amount")) or 0) > 0
            ]
            target_cat = (
                str(cat_list[0].get("category")) if cat_list else "Food and Groceries"
            )
            txs = await run("bank_category_transactions", {"category": target_cat})
            rep = txs.report or {}
            tx_items = rep.get("transactions") or [
                t
                for c in (rep.get("categories") or [])
                for t in (c.get("transactions") or [])
            ]
            narrative_parts.append(
                f"{target_cat} contains {len(tx_items)} matching transactions totaling {currency} {txs.value}."
            )
        elif "projection" in q or "runway" in q or "forecast" in q:
            proj = await run("bank_projections", {"months": 3})
            narrative_parts.append(
                "Generated 3-month balance projection."
                if proj.status == "available"
                else (proj.reason or "Projections unavailable.")
            )
        elif "compare" in q or "last month" in q or "month" in q:
            monthly = await run("bank_monthly_cash_flow")
            months = (monthly.report or {}).get("months") or []
            if len(months) >= 2:
                cmp_res = await run(
                    "bank_compare_months",
                    {"month_a": months[-2]["month"], "month_b": months[-1]["month"]},
                )
                narrative_parts.append(
                    f"Comparing {months[-2]['month']} to {months[-1]['month']}: debit change is {currency} {(cmp_res.report or {}).get('debit_difference')}."
                )
            else:
                narrative_parts.append("Only one month is present in this statement.")
        elif any(w in q for w in ("category", "categories", "spend", "spending")):
            cats = await run("bank_spending_categories")
            cat_list = [
                c
                for c in ((cats.report or {}).get("categories") or [])
                if (_to_decimal(c.get("amount")) or 0) > 0
            ]
            if cat_list:
                top = cat_list[0]
                narrative_parts.append(
                    f"Top spending category is {top.get('category')} at {currency} {top.get('amount')} ({top.get('percentage')}%)."
                )
        elif "recurring" in q or "subscription" in q:
            rec = await run("bank_recurring_transactions")
            cnt = (rec.report or {}).get("recurring_streams_count", 0)
            narrative_parts.append(f"Detected {cnt} recurring payment stream(s).")
        elif "duplicate" in q:
            dups = await run("bank_duplicate_transactions")
            cnt = (dups.report or {}).get("duplicate_groups_count", 0)
            narrative_parts.append(f"Detected {cnt} potential duplicate group(s).")
        elif "unusual" in q or "anomal" in q:
            un = await run("bank_unusual_transactions")
            cnt = (un.report or {}).get("unusual_transactions_count", 0)
            narrative_parts.append(f"Flagged {cnt} unusual transaction(s).")
        else:
            cr = await run("bank_total_credit")
            dr = await run("bank_total_debit")
            net = await run("bank_net_cash_flow")
            narrative_parts.append(
                f"Total credits: {currency} {cr.value}; total debits: {currency} {dr.value}; net cash flow: {currency} {net.value}."
            )
    else:
        wc = await run("balance_sheet_working_capital")
        cr = await run("balance_sheet_current_ratio")
        rec = await run("balance_sheet_verify_reconciliation")
        narrative_parts.append(
            f"Balance difference is {currency} {rec.value}. Working capital is {currency} {wc.value} and current ratio is {cr.value}."
        )

    await _emit(
        on_event,
        "verifying",
        {"stage": "number_guard", "message": "Verifying numeric claims..."},
    )
    text = " ".join(narrative_parts).strip()
    blocks, limitations = _blocks_from_tool_results(executed, currency)
    blocks.insert(0, TextBlock(id="txt_0", markdown=text))

    return ChatV2Response(
        text=text,
        blocks=blocks,
        suggestions=_suggest_follow_ups(is_bank, executed),
        limitations=limitations,
        calculation_ids=list(dict.fromkeys(t.calculation_id for t in executed)),
        source_refs=merge_source_refs(executed),
    )


async def chat_v2_with_workspace(
    message: str,
    workspace_data: dict[str, Any],
    *,
    history: list[dict[str, str]] | None = None,
    provider: LLMProvider | None = None,
    max_turns: int = 6,
    on_event: EventCallback | None = None,
    is_disconnected: DisconnectCheck | None = None,
) -> ChatV2Response:
    """History-aware, multi-block Chat V2 engine with real processing events & cancellation."""
    cleaned_msg = message.strip()
    if not cleaned_msg:
        raise ValueError("Message must not be empty.")
    if len(cleaned_msg) > 2000:
        raise ValueError("Message exceeds maximum length of 2000 characters.")
    if "transactions" not in workspace_data and "assets" not in workspace_data:
        raise ValueError("Unsupported or unrecognized workspace data format.")

    await _emit(
        on_event,
        "status",
        {"stage": "retrieving_data", "message": "Loaded verified workspace data."},
    )
    await _check_cancelled(is_disconnected)

    llm = _default_llm(provider)
    if not llm.is_configured:
        return await _offline_chat_v2(
            cleaned_msg, workspace_data, history, on_event, is_disconnected
        )

    is_bank = "transactions" in workspace_data
    currency = str(workspace_data.get("currency") or "unknown")
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": SYSTEM_CHAT_V2_PROMPT}
    ]
    if history:
        for turn in history[-20:]:
            role = turn.get("role")
            content = turn.get("content")
            if (
                role in ("user", "assistant")
                and isinstance(content, str)
                and content.strip()
            ):
                messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": cleaned_msg})

    executed_tools: list[ToolResult] = []
    final_text = ""

    for _ in range(max_turns):
        await _check_cancelled(is_disconnected)
        response = await llm.generate(
            messages=messages, tools=FINANCIAL_TOOLS, temperature=0.1, timeout=60.0
        )
        if not response.tool_calls:
            final_text = response.content or ""
            break

        messages.append(
            {
                "role": "assistant",
                "content": response.content,
                "tool_calls": [
                    {
                        "id": tc.id,
                        "type": "function",
                        "function": {
                            "name": tc.name,
                            "arguments": json.dumps(tc.arguments),
                        },
                    }
                    for tc in response.tool_calls
                ],
            }
        )
        for tc in response.tool_calls:
            await _check_cancelled(is_disconnected)
            await _emit(
                on_event,
                "tool_start",
                {"tool": tc.name, "message": f"Executing {tc.name}..."},
            )
            try:
                res = execute_tool(tc.name, tc.arguments, workspace_data)
                executed_tools.append(res)
                tool_content = json.dumps(res.to_llm_dict())
                await _emit(
                    on_event,
                    "tool_result",
                    {
                        "tool": tc.name,
                        "status": res.status,
                        "calculation_id": res.calculation_id,
                    },
                )
            except Exception as exc:
                tool_content = json.dumps({"error": str(exc), "status": "unavailable"})
                await _emit(
                    on_event, "tool_result", {"tool": tc.name, "status": "unavailable"}
                )
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc.id,
                    "name": tc.name,
                    "content": tool_content,
                }
            )

    await _check_cancelled(is_disconnected)
    await _emit(
        on_event,
        "verifying",
        {"stage": "number_guard", "message": "Verifying numeric claims..."},
    )

    verified_text = await verify_and_retry_text(
        initial_text=final_text,
        tool_results=executed_tools,
        messages=messages,
        llm=llm,
        max_retries=2,
    )

    blocks, limitations = _blocks_from_tool_results(executed_tools, currency)
    blocks.insert(0, TextBlock(id="txt_0", markdown=verified_text.strip()))

    return ChatV2Response(
        text=verified_text.strip(),
        blocks=blocks,
        suggestions=_suggest_follow_ups(is_bank, executed_tools),
        limitations=limitations,
        calculation_ids=list(dict.fromkeys(t.calculation_id for t in executed_tools)),
        source_refs=merge_source_refs(executed_tools),
    )


def format_sse_event(event: str, data: dict[str, Any]) -> str:
    """Format a Server-Sent Events frame."""
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"
