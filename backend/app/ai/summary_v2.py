"""AI Summary V2 engine: detailed, structured, Number-Guard-verified financial assessment."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import UUID

from app.ai.guard_retry import verify_and_retry_text
from app.ai.providers import LLMProvider
from app.ai.summary import _default_provider
from app.ai.tools import SourceRef, ToolResult, execute_tool, merge_source_refs
from app.analysis.dashboard_metrics import DEBT_FIELDS
from app.analysis.duplicate_detector import _normalize_description
from app.schemas.ai_v2 import (
    ChartData,
    ChartSeries,
    ExecutiveAssessment,
    FindingItem,
    MetricCard,
    PotentialImpact,
    RecommendationItem,
    SummarySection,
    SummaryV2Response,
    SupportingMetric,
    TableColumn,
    TableData,
)
from app.schemas.common import DocumentType
from app.schemas.responses import SourceRefModel

SYSTEM_SUMMARY_V2_PROMPT = (
    "You are FinGenie's senior financial analyst. Write a clear, factual 3-to-4 sentence executive assessment "
    "based ONLY on the verified metrics and findings below.\n"
    "STRICT NUMBER GUARD RULES:\n"
    "- Cite ONLY exact verbatim numbers and currency/percent units from the verified metrics.\n"
    "- Never round decimals, never invent benchmarks or target numbers, and never output numeric calendar years or ISO dates.\n"
    "- Never write English number words ('one', 'two', 'three', 'zero', etc.) — use digits from tool results or qualitative phrasing.\n"
    "- Place negative signs directly before digits ('INR -500.00', never '-INR 500.00')."
)


def _q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _to_decimal(val: Any) -> Decimal | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        return Decimal(str(val))
    except Exception:
        return None


def _refs_from_raw(raw_refs: Any) -> list[SourceRefModel]:
    out: list[SourceRefModel] = []
    if not isinstance(raw_refs, list):
        return out
    for ref in raw_refs:
        if isinstance(ref, dict):
            out.append(
                SourceRefModel(
                    document_id=str(ref.get("document_id") or ""),
                    sheet_name=ref.get("sheet_name"),
                    source_rows=list(ref.get("source_rows") or []),
                    field_paths=list(ref.get("field_paths") or []),
                )
            )
    return out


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


def _metric_card_from_tool(
    metric_id: str,
    label: str,
    description: str,
    tr: ToolResult,
) -> MetricCard:
    val = tr.value if isinstance(tr.value, Decimal) else _to_decimal(tr.value)
    return MetricCard(
        id=metric_id,
        label=label,
        value=val if tr.status == "available" else None,
        unit=tr.unit,
        description=description,
        status=tr.status,
        reason=tr.reason,
        calculation_id=tr.calculation_id,
        source_refs=_refs_from_tool(tr),
    )


def _compute_merchant_concentration(
    data: dict[str, Any],
) -> tuple[list[dict[str, Any]], ToolResult]:
    """Deterministically group debit transactions by normalized merchant description."""
    meta = data.get("source_metadata") or {}
    doc_id = str(meta.get("document_id") or "")
    sheet_name = meta.get("sheet_name")
    currency = str(data.get("currency") or "unknown")
    transactions = data.get("transactions") or []

    merchant_totals: dict[str, Decimal] = defaultdict(Decimal)
    merchant_counts: dict[str, int] = defaultdict(int)
    merchant_labels: dict[str, str] = {}
    merchant_rows: dict[str, list[int]] = defaultdict(list)
    total_debit = Decimal("0")
    all_rows: list[int] = []

    for tx in transactions:
        if not isinstance(tx, dict):
            continue
        dr = _to_decimal(tx.get("debit")) or Decimal("0")
        if dr <= 0:
            continue
        total_debit += dr
        raw_desc = str(tx.get("description") or "Unknown").strip()
        norm = _normalize_description(raw_desc) or raw_desc.casefold()
        merchant_totals[norm] += dr
        merchant_counts[norm] += 1
        merchant_labels.setdefault(norm, raw_desc)
        row = tx.get("source_row")
        if isinstance(row, int) and row > 0:
            merchant_rows[norm].append(row)
            all_rows.append(row)

    rows_out: list[dict[str, Any]] = []
    for norm, amt in sorted(
        merchant_totals.items(), key=lambda kv: kv[1], reverse=True
    )[:10]:
        share = (
            _q2(amt / total_debit * Decimal("100"))
            if total_debit > 0
            else Decimal("0.00")
        )
        rows_out.append(
            {
                "merchant": merchant_labels[norm],
                "amount": float(_q2(amt)),
                "share_percent": float(share),
                "tx_count": merchant_counts[norm],
                "source_refs": [
                    SourceRefModel(
                        document_id=doc_id,
                        sheet_name=sheet_name,
                        source_rows=sorted(set(merchant_rows[norm])),
                        field_paths=[],
                    ).model_dump()
                ],
            }
        )

    tr = ToolResult(
        name="bank_merchant_concentration",
        value=rows_out[0]["amount"] if rows_out else Decimal("0"),
        unit=currency,
        calculation_id="bank.merchant_concentration.v1",
        status="available" if rows_out else "unavailable",
        reason=None
        if rows_out
        else "No debit transactions found for merchant concentration.",
        source_refs=[
            SourceRef(
                document_id=doc_id,
                sheet_name=sheet_name,
                source_rows=sorted(set(all_rows)),
                field_paths=[],
            )
        ],
    )
    return rows_out, tr


async def generate_summary_v2(
    workspace_id: UUID,
    document_id: UUID,
    workspace_data: dict[str, Any],
    provider: LLMProvider | None = None,
) -> SummaryV2Response:
    """Generate a comprehensive, structured V2 financial assessment."""
    if not workspace_data.get("currency"):
        raise ValueError("Summary requires a confirmed currency.")

    if "transactions" in workspace_data:
        return await _generate_bank_summary_v2(
            workspace_id, document_id, workspace_data, provider
        )
    if "assets" in workspace_data:
        return await _generate_balance_sheet_summary_v2(
            workspace_id, document_id, workspace_data, provider
        )
    raise ValueError("Unsupported or unrecognized workspace data format for summary.")


async def _synthesize_narrative(
    prompt: str,
    fallback_text: str,
    tool_results: list[ToolResult],
    provider: LLMProvider | None,
) -> str:
    llm = provider or _default_provider()
    if not llm.is_configured:
        return fallback_text
    messages = [
        {"role": "system", "content": SYSTEM_SUMMARY_V2_PROMPT},
        {"role": "user", "content": prompt},
    ]
    response = await llm.generate(messages=messages, temperature=0.1)
    return await verify_and_retry_text(
        initial_text=response.content or "",
        tool_results=tool_results,
        messages=messages,
        llm=llm,
        max_retries=2,
    )


async def _generate_bank_summary_v2(
    workspace_id: UUID,
    document_id: UUID,
    data: dict[str, Any],
    provider: LLMProvider | None,
) -> SummaryV2Response:
    currency = str(data["currency"])
    credit = execute_tool("bank_total_credit", {}, data)
    debit = execute_tool("bank_total_debit", {}, data)
    net = execute_tool("bank_net_cash_flow", {}, data)
    closing = execute_tool("bank_closing_balance", {}, data)
    monthly = execute_tool("bank_monthly_cash_flow", {}, data)
    cats = execute_tool("bank_spending_categories", {}, data)
    rec = execute_tool("bank_recurring_transactions", {}, data)
    dups = execute_tool("bank_duplicate_transactions", {}, data)
    unusual = execute_tool("bank_unusual_transactions", {}, data)
    proj = execute_tool("bank_projections", {"months": 3}, data)
    merchant_rows, merchant_tr = _compute_merchant_concentration(data)

    tool_results: list[ToolResult] = [
        credit,
        debit,
        net,
        closing,
        monthly,
        cats,
        rec,
        dups,
        unusual,
        proj,
        merchant_tr,
    ]

    # Savings rate
    savings_rate_tr: ToolResult | None = None
    if (
        credit.status == "available"
        and net.status == "available"
        and isinstance(credit.value, Decimal)
        and credit.value > 0
        and isinstance(net.value, Decimal)
    ):
        sr_val = _q2(net.value / credit.value * Decimal("100"))
        savings_rate_tr = ToolResult(
            name="savings_rate",
            value=sr_val,
            unit="percent",
            calculation_id="bank.savings_rate.v1",
            status="available",
            source_refs=credit.source_refs + net.source_refs,
        )
        tool_results.append(savings_rate_tr)

    # Top-level metric cards
    metrics = [
        _metric_card_from_tool(
            "total_credit", "Total Credits", "Sum of all deposits/credits.", credit
        ),
        _metric_card_from_tool(
            "total_debit", "Total Debits", "Sum of all withdrawals/debits.", debit
        ),
        _metric_card_from_tool(
            "net_cash_flow", "Net Cash Flow", "Total credits minus total debits.", net
        ),
        _metric_card_from_tool(
            "closing_balance", "Closing Balance", "Ending statement balance.", closing
        ),
    ]
    if savings_rate_tr is not None:
        metrics.append(
            _metric_card_from_tool(
                "savings_rate",
                "Savings Rate",
                "Net cash flow as a percentage of total credits.",
                savings_rate_tr,
            )
        )

    # 1. Cash flow trends & month-over-month comparison
    months_raw = (monthly.report or {}).get("months") or []
    mom_table: TableData | None = None
    if len(months_raw) >= 2:
        prev_m = months_raw[-2].get("month")
        curr_m = months_raw[-1].get("month")
        if prev_m and curr_m:
            cmp_tr = execute_tool(
                "bank_compare_months", {"month_a": prev_m, "month_b": curr_m}, data
            )
            tool_results.append(cmp_tr)
            cmp_rep = cmp_tr.report or {}
            ma = cmp_rep.get("month_a") or {}
            mb = cmp_rep.get("month_b") or {}
            mom_table = TableData(
                id="mom_comparison",
                title=f"Month-over-Month ({prev_m} vs {curr_m})",
                columns=[
                    TableColumn(key="metric", label="Metric", type="string"),
                    TableColumn(
                        key="previous",
                        label=str(prev_m),
                        type="currency",
                        unit=currency,
                    ),
                    TableColumn(
                        key="current", label=str(curr_m), type="currency", unit=currency
                    ),
                    TableColumn(
                        key="delta", label="Change", type="currency", unit=currency
                    ),
                ],
                rows=[
                    {
                        "metric": "Credits",
                        "previous": float(_to_decimal(ma.get("total_credit")) or 0),
                        "current": float(_to_decimal(mb.get("total_credit")) or 0),
                        "delta": float(
                            _to_decimal(cmp_rep.get("credit_difference")) or 0
                        ),
                    },
                    {
                        "metric": "Debits",
                        "previous": float(_to_decimal(ma.get("total_debit")) or 0),
                        "current": float(_to_decimal(mb.get("total_debit")) or 0),
                        "delta": float(
                            _to_decimal(cmp_rep.get("debit_difference")) or 0
                        ),
                    },
                    {
                        "metric": "Net Cash Flow",
                        "previous": float(_to_decimal(ma.get("net_cash_flow")) or 0),
                        "current": float(_to_decimal(mb.get("net_cash_flow")) or 0),
                        "delta": float(
                            _to_decimal(cmp_rep.get("net_cash_flow_difference")) or 0
                        ),
                    },
                ],
                status=cmp_tr.status,
                reason=cmp_tr.reason,
                calculation_id=cmp_tr.calculation_id,
                source_refs=_refs_from_tool(cmp_tr),
            )

    cash_flow_chart = ChartData(
        id="monthly_cash_flow",
        title="Monthly Cash Flow",
        chart_type="bar",
        unit=currency,
        status=monthly.status if months_raw else "unavailable",
        reason=monthly.reason if not months_raw else None,
        labels=[str(m.get("month")) for m in months_raw],
        series=[
            ChartSeries(
                key="credit",
                label="Credits",
                data=[_to_decimal(m.get("total_credit")) for m in months_raw],
            ),
            ChartSeries(
                key="debit",
                label="Debits",
                data=[_to_decimal(m.get("total_debit")) for m in months_raw],
            ),
            ChartSeries(
                key="net",
                label="Net Cash Flow",
                data=[_to_decimal(m.get("net_cash_flow")) for m in months_raw],
            ),
        ]
        if months_raw
        else [],
        calculation_id=monthly.calculation_id,
        source_refs=_refs_from_tool(monthly),
    )

    cash_flow_section = SummarySection(
        status="available" if months_raw else "unavailable",
        reason=None
        if months_raw
        else (monthly.reason or "Monthly breakdown unavailable."),
        methodology="Calendar-month aggregation of credits, debits, and net cash flow.",
        limitations=(
            ["At least two months are required for month-over-month comparison."]
            if len(months_raw) < 2
            else []
        ),
        charts=[cash_flow_chart],
        tables=[mom_table] if mom_table else [],
    )

    # 2. Spending categories & merchant concentration
    cat_list = [
        c
        for c in ((cats.report or {}).get("categories") or [])
        if (_to_decimal(c.get("amount")) or Decimal("0")) > 0
    ]
    spending_chart = ChartData(
        id="spending_by_category",
        title="Spending by Category",
        chart_type="donut",
        unit=currency,
        status=cats.status if cat_list else "unavailable",
        reason=cats.reason if not cat_list else None,
        labels=[str(c.get("category")) for c in cat_list],
        series=[
            ChartSeries(
                key="amount",
                label="Amount",
                data=[_to_decimal(c.get("amount")) for c in cat_list],
                percentages=[_to_decimal(c.get("percentage")) for c in cat_list],
            )
        ]
        if cat_list
        else [],
        calculation_id=cats.calculation_id,
        source_refs=_refs_from_tool(cats),
    )
    merchant_table = TableData(
        id="merchant_concentration",
        title="Top Merchants by Spend",
        columns=[
            TableColumn(key="merchant", label="Merchant", type="string"),
            TableColumn(
                key="amount", label="Total Spend", type="currency", unit=currency
            ),
            TableColumn(key="share_percent", label="Share %", type="percent"),
            TableColumn(key="tx_count", label="Transactions", type="number"),
        ],
        rows=merchant_rows,
        status=merchant_tr.status,
        reason=merchant_tr.reason,
        calculation_id=merchant_tr.calculation_id,
        source_refs=_refs_from_tool(merchant_tr),
    )
    spending_section = SummarySection(
        status="available" if cat_list else "unavailable",
        reason=None if cat_list else "No categorized debit spending found.",
        methodology="Keyword & merchant-override classification with normalized merchant grouping.",
        limitations=[
            "Generic merchant descriptions without category keywords fall into 'Other'."
        ],
        charts=[spending_chart],
        tables=[merchant_table],
    )

    # 3. Recurring payments
    streams = (rec.report or {}).get("recurring_streams") or []
    rec_table = TableData(
        id="recurring_payments",
        title="Recurring Payments & Subscriptions",
        columns=[
            TableColumn(key="description", label="Description", type="string"),
            TableColumn(key="cadence", label="Cadence", type="string"),
            TableColumn(
                key="average_amount",
                label="Average Amount",
                type="currency",
                unit=currency,
            ),
            TableColumn(
                key="total_amount", label="Total Amount", type="currency", unit=currency
            ),
            TableColumn(key="occurrence_count", label="Occurrences", type="number"),
        ],
        rows=[
            {
                "description": s.get("description"),
                "cadence": s.get("cadence"),
                "average_amount": float(_to_decimal(s.get("average_amount")) or 0),
                "total_amount": float(_to_decimal(s.get("total_amount")) or 0),
                "occurrence_count": s.get("occurrence_count"),
            }
            for s in streams
        ],
        status=rec.status,
        reason=rec.reason,
        calculation_id=rec.calculation_id,
        source_refs=_refs_from_tool(rec),
    )
    recurring_section = SummarySection(
        status=rec.status,
        reason=rec.reason,
        methodology="Cadence (weekly/monthly/quarterly/annual) and amount-tolerance stream detection.",
        limitations=[],
        tables=[rec_table],
    )

    # 4. Unusual transactions & duplicates
    unusual_list = (unusual.report or {}).get("unusual_transactions") or []
    dup_list = (dups.report or {}).get("duplicate_groups") or []
    unusual_table = TableData(
        id="unusual_transactions",
        title="Unusual Transactions",
        columns=[
            TableColumn(key="date", label="Date", type="date"),
            TableColumn(key="description", label="Description", type="string"),
            TableColumn(key="amount", label="Amount", type="currency", unit=currency),
            TableColumn(key="reasons", label="Reasons", type="string"),
        ],
        rows=[
            {
                "date": str(u.get("date") or ""),
                "description": u.get("description"),
                "amount": float(_to_decimal(u.get("amount")) or 0),
                "reasons": "; ".join(u.get("reasons") or []),
            }
            for u in unusual_list
        ],
        status=unusual.status,
        reason=unusual.reason,
        calculation_id=unusual.calculation_id,
        source_refs=_refs_from_tool(unusual),
    )
    dup_table = TableData(
        id="duplicate_groups",
        title="Potential Duplicate Transactions",
        columns=[
            TableColumn(key="group_id", label="Group", type="string"),
            TableColumn(key="date", label="Date", type="date"),
            TableColumn(key="direction", label="Direction", type="string"),
            TableColumn(key="amount", label="Amount", type="currency", unit=currency),
        ],
        rows=[
            {
                "group_id": g.get("group_id"),
                "date": str(g.get("date") or ""),
                "direction": g.get("direction"),
                "amount": float(_to_decimal(g.get("amount")) or 0),
            }
            for g in dup_list
        ],
        status=dups.status,
        reason=dups.reason,
        calculation_id=dups.calculation_id,
        source_refs=_refs_from_tool(dups),
    )
    anomalies_section = SummarySection(
        status="available"
        if (unusual.status == "available" or dups.status == "available")
        else "unavailable",
        reason=unusual.reason if unusual.status == "unavailable" else None,
        methodology="IQR 1.5x upper fence, 30% category spike detection, fee/penalty matching, and same-day duplicate grouping.",
        limitations=[],
        tables=[unusual_table, dup_table],
    )

    # 5. Projections & cash runway
    proj_points = (
        (proj.report or {}).get("points")
        or (proj.report or {}).get("projected_balances")
        or []
    )
    runway = (
        (proj.report or {}).get("runway")
        or (proj.report or {}).get("cash_runway")
        or {}
    )
    runway_months = (
        _to_decimal(runway.get("value") if "value" in runway else runway.get("months"))
        if isinstance(runway, dict)
        else None
    )
    proj_chart = ChartData(
        id="balance_projection",
        title="Projected Closing Balance (3 Months)",
        chart_type="line",
        unit=currency,
        status=proj.status if proj_points else "unavailable",
        reason=proj.reason if not proj_points else None,
        labels=[str(p.get("month")) for p in proj_points],
        series=[
            ChartSeries(
                key="expected_balance",
                label="Expected Balance",
                data=[_to_decimal(p.get("expected_balance")) for p in proj_points],
            )
        ]
        if proj_points
        else [],
        calculation_id=proj.calculation_id,
        source_refs=_refs_from_tool(proj),
    )
    proj_limitations: list[str] = []
    if runway_months is None:
        proj_limitations.append(
            "Cash runway is only computed when average monthly net cash flow is negative."
        )
    projections_section = SummarySection(
        status="partial"
        if (proj.status == "available" and runway_months is None)
        else proj.status,
        reason=proj.reason,
        methodology="Rolling average monthly net cash flow applied to verified closing balance.",
        limitations=proj_limitations,
        charts=[proj_chart],
    )

    # Findings & Recommendations
    findings: list[FindingItem] = []
    recommendations: list[RecommendationItem] = []

    if cat_list:
        top_cat = max(
            cat_list, key=lambda c: _to_decimal(c.get("amount")) or Decimal("0")
        )
        top_amt = _to_decimal(top_cat.get("amount")) or Decimal("0")
        top_pct = _to_decimal(top_cat.get("percentage")) or Decimal("0")
        findings.append(
            FindingItem(
                id="finding_top_category",
                title=f"Highest Spending Category: {top_cat.get('category')}",
                explanation=f"{top_cat.get('category')} accounts for {top_pct}% of total debits ({currency} {top_amt}).",
                importance="high" if top_pct >= Decimal("35") else "medium",
                category="spending_patterns",
                supporting_metrics=[
                    SupportingMetric(
                        label="Category Spend", value=top_amt, unit=currency
                    ),
                    SupportingMetric(
                        label="Share of Debits", value=top_pct, unit="percent"
                    ),
                ],
                calculation_ids=[cats.calculation_id],
                source_refs=_refs_from_raw(top_cat.get("source_refs")),
            )
        )

    if dup_list:
        first_dup = dup_list[0]
        dup_amt = _to_decimal(first_dup.get("amount")) or Decimal("0")
        findings.append(
            FindingItem(
                id="finding_duplicates",
                title="Potential Duplicate Transactions Detected",
                explanation=f"Detected {len(dup_list)} potential duplicate group(s), including {currency} {dup_amt}.",
                importance="high",
                category="anomalies",
                supporting_metrics=[
                    SupportingMetric(
                        label="Sample Duplicate Amount", value=dup_amt, unit=currency
                    )
                ],
                calculation_ids=[dups.calculation_id],
                source_refs=_refs_from_tool(dups),
            )
        )
        recommendations.append(
            RecommendationItem(
                id="rec_review_duplicates",
                title="Review Flagged Duplicate Charges",
                action=f"Verify whether the repeated {currency} {dup_amt} transaction was billed twice.",
                reasoning="Same-day transactions with matching amount, direction, and normalized description were detected.",
                priority="high",
                potential_impact=PotentialImpact(
                    value=dup_amt,
                    unit=currency,
                    basis="Reversal of single duplicate debit",
                ),
                calculation_ids=[dups.calculation_id],
                source_refs=_refs_from_tool(dups),
            )
        )

    if unusual_list:
        findings.append(
            FindingItem(
                id="finding_unusual",
                title="Unusual Transactions Flagged",
                explanation=f"Flagged {len(unusual_list)} unusual transaction(s) based on outlier/spike/fee rules.",
                importance="medium",
                category="anomalies",
                calculation_ids=[unusual.calculation_id],
                source_refs=_refs_from_tool(unusual),
            )
        )

    if isinstance(net.value, Decimal) and net.value < 0:
        overall_health = "caution"
        recommendations.append(
            RecommendationItem(
                id="rec_negative_cash_flow",
                title="Address Negative Net Cash Flow",
                action=f"Reduce discretionary outflows to close the {currency} {abs(net.value)} net deficit.",
                reasoning="Total debits exceeded total credits during the statement period.",
                priority="high",
                potential_impact=PotentialImpact(
                    value=abs(net.value),
                    unit=currency,
                    basis="Break-even cash flow target",
                ),
                calculation_ids=[net.calculation_id],
                source_refs=_refs_from_tool(net),
            )
        )
    else:
        overall_health = (
            "strong"
            if (
                savings_rate_tr and Decimal(str(savings_rate_tr.value)) >= Decimal("20")
            )
            else "stable"
        )

    if cat_list and not recommendations:
        top_cat = max(
            cat_list, key=lambda c: _to_decimal(c.get("amount")) or Decimal("0")
        )
        top_amt = _to_decimal(top_cat.get("amount")) or Decimal("0")
        sim = execute_tool(
            "bank_simulate_scenario",
            {"reduce_category": str(top_cat.get("category")), "reduce_percent": 10},
            data,
        )
        tool_results.append(sim)
        sav = _to_decimal(sim.value) or Decimal("0")
        if sav > 0:
            recommendations.append(
                RecommendationItem(
                    id="rec_category_optimization",
                    title=f"Optimize {top_cat.get('category')} Spending",
                    action=f"A 10% reduction in {top_cat.get('category')} would save {currency} {sav}.",
                    reasoning=f"{top_cat.get('category')} is currently the largest spending category at {currency} {top_amt}.",
                    priority="medium",
                    potential_impact=PotentialImpact(
                        value=sav, unit=currency, basis="10% category reduction"
                    ),
                    calculation_ids=[cats.calculation_id, sim.calculation_id],
                    source_refs=_refs_from_tool(sim),
                )
            )

    fallback_narrative = (
        f"For this statement period, total credits were {currency} {credit.value} and total debits were "
        f"{currency} {debit.value}, resulting in a net cash flow of {currency} {net.value} and a closing "
        f"balance of {currency} {closing.value}."
    )
    prompt = (
        f"Verified Bank Metrics ({currency}):\n"
        f"- Total Credits: {currency} {credit.value}\n"
        f"- Total Debits: {currency} {debit.value}\n"
        f"- Net Cash Flow: {currency} {net.value}\n"
        f"- Closing Balance: {currency} {closing.value}\n"
        + (f"- Savings Rate: {savings_rate_tr.value}%\n" if savings_rate_tr else "")
    )
    narrative = await _synthesize_narrative(
        prompt, fallback_narrative, tool_results, provider
    )

    all_calc_ids = list(dict.fromkeys(tr.calculation_id for tr in tool_results))
    all_refs = merge_source_refs(tool_results)

    return SummaryV2Response(
        workspace_id=workspace_id,
        document_id=document_id,
        document_type=DocumentType.BANK_STATEMENT,
        currency=currency,
        generated_at=datetime.now(timezone.utc),
        executive_assessment=ExecutiveAssessment(
            headline=f"{'Positive' if (net.value or 0) >= 0 else 'Negative'} net cash flow of {currency} {net.value}",
            narrative=narrative.strip(),
            overall_health=overall_health,
            calculation_ids=[
                credit.calculation_id,
                debit.calculation_id,
                net.calculation_id,
                closing.calculation_id,
            ],
            source_refs=merge_source_refs([credit, debit, net, closing]),
        ),
        metrics=metrics,
        sections={
            "cash_flow_trends": cash_flow_section,
            "spending_analysis": spending_section,
            "recurring_payments": recurring_section,
            "anomalies_and_duplicates": anomalies_section,
            "projections_and_runway": projections_section,
        },
        findings=findings,
        recommendations=recommendations,
        limitations=proj_limitations,
        calculation_ids=all_calc_ids,
        source_refs=all_refs,
    )


async def _generate_balance_sheet_summary_v2(
    workspace_id: UUID,
    document_id: UUID,
    data: dict[str, Any],
    provider: LLMProvider | None,
) -> SummaryV2Response:
    currency = str(data["currency"])
    scale = _to_decimal(data.get("unit_scale")) or Decimal("1")

    recon = execute_tool("balance_sheet_verify_reconciliation", {}, data)
    wc = execute_tool("balance_sheet_working_capital", {}, data)
    cr = execute_tool("balance_sheet_current_ratio", {}, data)
    tool_results: list[ToolResult] = [recon, wc, cr]

    assets = data.get("assets") or {}
    liabilities = data.get("liabilities") or {}
    equity = data.get("equity") or {}

    assets_total = (_to_decimal(assets.get("total")) or Decimal("0")) * scale
    liab_total = (_to_decimal(liabilities.get("total")) or Decimal("0")) * scale
    eq_total = (_to_decimal(equity.get("total")) or Decimal("0")) * scale

    curr_assets = (
        sum(
            (
                _to_decimal(i.get("value")) or Decimal("0")
                for i in (assets.get("current") or [])
            ),
            Decimal("0"),
        )
        * scale
    )
    non_curr_assets = (
        sum(
            (
                _to_decimal(i.get("value")) or Decimal("0")
                for i in (assets.get("non_current") or [])
            ),
            Decimal("0"),
        )
        * scale
    )
    curr_liab = (
        sum(
            (
                _to_decimal(i.get("value")) or Decimal("0")
                for i in (liabilities.get("current") or [])
            ),
            Decimal("0"),
        )
        * scale
    )
    non_curr_liab = (
        sum(
            (
                _to_decimal(i.get("value")) or Decimal("0")
                for i in (liabilities.get("non_current") or [])
            ),
            Decimal("0"),
        )
        * scale
    )

    # Debt-to-equity calculation
    debt_sum = Decimal("0")
    for sec in ("current", "non_current"):
        for item in liabilities.get(sec) or []:
            if item.get("canonical_field") in DEBT_FIELDS:
                debt_sum += (_to_decimal(item.get("value")) or Decimal("0")) * scale

    if eq_total != 0:
        dte_val = _q2(debt_sum / eq_total)
        dte_tr = ToolResult(
            name="debt_to_equity",
            value=dte_val,
            unit="ratio",
            calculation_id="balance_sheet.debt_to_equity.v1",
            status="available",
            source_refs=recon.source_refs,
        )
    else:
        dte_tr = ToolResult(
            name="debt_to_equity",
            value=None,
            unit="ratio",
            calculation_id="balance_sheet.debt_to_equity.v1",
            status="unavailable",
            reason="Total equity must be nonzero to compute debt-to-equity.",
        )
    tool_results.append(dte_tr)

    # Register composition totals as ToolResult so Number Guard recognizes them
    comp_tr = ToolResult(
        name="balance_composition",
        value=assets_total,
        unit=currency,
        calculation_id="balance_sheet.composition.v1",
        status="available",
        source_refs=recon.source_refs,
    )
    tool_results.append(comp_tr)

    metrics = [
        _metric_card_from_tool(
            "working_capital",
            "Working Capital",
            "Current assets minus current liabilities.",
            wc,
        ),
        _metric_card_from_tool(
            "current_ratio",
            "Current Ratio",
            "Current assets divided by current liabilities.",
            cr,
        ),
        _metric_card_from_tool(
            "debt_to_equity",
            "Debt-to-Equity",
            "Total debt divided by total equity.",
            dte_tr,
        ),
        _metric_card_from_tool(
            "balance_difference",
            "Balance Difference",
            "Assets minus (Liabilities + Equity).",
            recon,
        ),
    ]

    reconciled = recon.status == "available" and recon.value == Decimal("0")

    pos_table = TableData(
        id="position_summary",
        title="Balance Sheet Position",
        columns=[
            TableColumn(key="section", label="Section", type="string"),
            TableColumn(key="amount", label="Amount", type="currency", unit=currency),
        ],
        rows=[
            {"section": "Total Assets", "amount": float(assets_total)},
            {"section": "Total Liabilities", "amount": float(liab_total)},
            {"section": "Total Equity", "amount": float(eq_total)},
            {"section": "Balance Difference", "amount": float(recon.value or 0)},
        ],
        status=recon.status,
        reason=recon.reason,
        calculation_id=recon.calculation_id,
        source_refs=_refs_from_tool(recon),
    )

    comp_chart = ChartData(
        id="balance_components",
        title="Asset & Liability Composition",
        chart_type="bar",
        unit=currency,
        status="available",
        labels=[
            "Current Assets",
            "Non-Current Assets",
            "Current Liabilities",
            "Non-Current Liabilities",
            "Equity",
        ],
        series=[
            ChartSeries(
                key="amount",
                label="Base Currency",
                data=[curr_assets, non_curr_assets, curr_liab, non_curr_liab, eq_total],
            )
        ],
        calculation_id="balance_sheet.composition.v1",
        source_refs=_refs_from_tool(recon),
    )

    findings: list[FindingItem] = []
    recommendations: list[RecommendationItem] = []

    if not reconciled:
        overall_health = "unreliable"
        findings.append(
            FindingItem(
                id="finding_reconciliation_mismatch",
                title="Balance Sheet Reconciliation Discrepancy",
                explanation=f"Total assets do not equal total liabilities plus equity; discrepancy is {currency} {recon.value}.",
                importance="critical",
                category="reconciliation",
                supporting_metrics=[
                    SupportingMetric(
                        label="Balance Difference",
                        value=recon.value or Decimal("0"),
                        unit=currency,
                    )
                ],
                calculation_ids=[recon.calculation_id],
                source_refs=_refs_from_tool(recon),
            )
        )
        recommendations.append(
            RecommendationItem(
                id="rec_fix_reconciliation",
                title="Resolve Accounting Discrepancy",
                action=f"Audit line-item classifications to resolve the {currency} {recon.value} imbalance before relying on ratios.",
                reasoning="An unreconciled balance sheet indicates missing or misclassified entries.",
                priority="high",
                calculation_ids=[recon.calculation_id],
                source_refs=_refs_from_tool(recon),
            )
        )
        fallback_narrative = (
            f"Warning: this balance sheet is unreliable because assets do not equal liabilities plus equity, "
            f"with a discrepancy of {currency} {recon.value}."
        )
    else:
        cr_val = cr.value if isinstance(cr.value, Decimal) else Decimal("0")
        overall_health = (
            "strong"
            if cr_val >= Decimal("1.5")
            else ("stable" if cr_val >= Decimal("1.0") else "caution")
        )
        findings.append(
            FindingItem(
                id="finding_liquidity",
                title="Short-Term Liquidity Assessment",
                explanation=f"The balance sheet is reconciled with working capital of {currency} {wc.value} and a current ratio of {cr.value}.",
                importance="info" if cr_val >= Decimal("1.0") else "high",
                category="liquidity",
                supporting_metrics=[
                    SupportingMetric(
                        label="Working Capital",
                        value=wc.value or Decimal("0"),
                        unit=currency,
                    ),
                    SupportingMetric(label="Current Ratio", value=cr_val, unit="ratio"),
                ],
                calculation_ids=[wc.calculation_id, cr.calculation_id],
                source_refs=_refs_from_tool(wc),
            )
        )
        if cr_val < Decimal("1.0"):
            recommendations.append(
                RecommendationItem(
                    id="rec_improve_liquidity",
                    title="Strengthen Short-Term Liquidity",
                    action="Increase current asset reserves or refinance short-term obligations.",
                    reasoning=f"Current ratio is {cr.value}, indicating current liabilities exceed current assets.",
                    priority="high",
                    calculation_ids=[cr.calculation_id],
                    source_refs=_refs_from_tool(cr),
                )
            )
        else:
            recommendations.append(
                RecommendationItem(
                    id="rec_maintain_position",
                    title="Monitor Working Capital & Leverage",
                    action="Maintain current liquidity buffers while tracking debt-to-equity.",
                    reasoning=f"Working capital stands at {currency} {wc.value} with a current ratio of {cr.value}.",
                    priority="low",
                    calculation_ids=[wc.calculation_id, cr.calculation_id],
                    source_refs=_refs_from_tool(wc),
                )
            )
        fallback_narrative = (
            f"The balance sheet is reconciled with zero discrepancy. Working capital is {currency} {wc.value} "
            f"and the current ratio is {cr.value}."
        )

    prompt = (
        f"Verified Balance Sheet Metrics ({currency}):\n"
        f"- Reconciled: {reconciled} (Balance Difference: {currency} {recon.value})\n"
        f"- Working Capital: {currency} {wc.value}\n"
        f"- Current Ratio: {cr.value}\n"
        + (
            f"- Debt-to-Equity: {dte_tr.value}\n"
            if dte_tr.status == "available"
            else ""
        )
    )
    narrative = await _synthesize_narrative(
        prompt, fallback_narrative, tool_results, provider
    )

    return SummaryV2Response(
        workspace_id=workspace_id,
        document_id=document_id,
        document_type=DocumentType.BALANCE_SHEET,
        currency=currency,
        generated_at=datetime.now(timezone.utc),
        executive_assessment=ExecutiveAssessment(
            headline="Reconciled balance sheet"
            if reconciled
            else "Unreconciled balance sheet requires review",
            narrative=narrative.strip(),
            overall_health=overall_health,
            calculation_ids=[
                recon.calculation_id,
                wc.calculation_id,
                cr.calculation_id,
            ],
            source_refs=merge_source_refs([recon, wc, cr]),
        ),
        metrics=metrics,
        sections={
            "position_and_reconciliation": SummarySection(
                status=recon.status,
                reason=recon.reason,
                methodology="Verifies Assets - (Liabilities + Equity) == 0 in base currency.",
                tables=[pos_table],
            ),
            "asset_liability_composition": SummarySection(
                status="available",
                methodology="Aggregates current and non-current line items scaled by unit_scale.",
                charts=[comp_chart],
            ),
            "liquidity_and_leverage": SummarySection(
                status="available"
                if (wc.status == "available" and cr.status == "available")
                else "partial",
                methodology="Working capital, current ratio, and classified borrowing leverage.",
                metrics=[
                    m
                    for m in metrics
                    if m.id in {"working_capital", "current_ratio", "debt_to_equity"}
                ],
            ),
        },
        findings=findings,
        recommendations=recommendations,
        limitations=[
            m.reason for m in metrics if m.status == "unavailable" and m.reason
        ],
        calculation_ids=list(dict.fromkeys(tr.calculation_id for tr in tool_results)),
        source_refs=merge_source_refs(tool_results),
    )
