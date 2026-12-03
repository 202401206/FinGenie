"""AI Summary engine: generates concise, grounded executive summaries of financial data."""

from decimal import Decimal
from typing import Any

from app.ai.guard_retry import generate_verified_claims
from app.ai.providers import GeminiProvider, GroqProvider, LLMProvider
from app.ai.tools import ToolResult, execute_tool, merge_source_refs
from app.core.config import get_settings
from app.schemas.responses import SummaryResponse


async def generate_summary(
    workspace_data: dict[str, Any],
    provider: LLMProvider | None = None,
) -> SummaryResponse:
    """Calculate financial metrics and render a verified statement summary."""
    if "transactions" in workspace_data:
        generate = _generate_bank_summary
    elif "assets" in workspace_data:
        generate = _generate_balance_sheet_summary
    else:
        raise ValueError(
            "Unsupported or unrecognized workspace data format for summary."
        )
    if not workspace_data.get("currency"):
        raise ValueError("Summary requires a confirmed currency.")
    return await generate(workspace_data, provider)


def _default_provider() -> LLMProvider:
    cfg = get_settings()
    choice = (getattr(cfg, "llm_provider", "auto") or "auto").strip().lower()
    if choice == "gemini":
        return GeminiProvider(settings=cfg)
    groq = GroqProvider()
    if choice == "groq" or groq.is_configured:
        return groq
    gemini = GeminiProvider(settings=cfg)
    return gemini if gemini.is_configured else groq


async def _strict_summary(
    results: list[ToolResult], data: dict[str, Any], provider: LLMProvider | None
) -> SummaryResponse:
    text, shown = await generate_verified_claims(
        results, data, provider or _default_provider()
    )
    return SummaryResponse(
        text=text,
        calculation_ids=[result.calculation_id for result in shown],
        source_refs=merge_source_refs(shown),
    )


def _shown(result: ToolResult) -> bool:
    return (
        result.status == "available"
        and type(result.value) in (int, Decimal)
        and Decimal(result.value).is_finite()
    )


def _metric_text(result: ToolResult) -> str:
    if not _shown(result):
        return "unavailable"
    amount = (
        format(result.value, "f")
        if isinstance(result.value, Decimal)
        else str(result.value)
    )
    return amount if result.unit == "ratio" else f"{result.unit} {amount}"


def _regular_summary(text: str, *results: ToolResult) -> SummaryResponse:
    shown = [result for result in results if _shown(result)]
    return SummaryResponse(
        text=text,
        calculation_ids=[result.calculation_id for result in shown],
        source_refs=merge_source_refs(shown),
    )


async def _generate_bank_summary(
    data: dict[str, Any],
    provider: LLMProvider | None,
) -> SummaryResponse:
    credits = execute_tool("bank_total_credit", {}, data)
    debits = execute_tool("bank_total_debit", {}, data)
    net = execute_tool("bank_net_cash_flow", {}, data)
    closing = execute_tool("bank_closing_balance", {}, data)
    if get_settings().number_guard_strict:
        return await _strict_summary([credits, debits, net, closing], data, provider)

    return _regular_summary(
        f"For this statement period, total credits were {_metric_text(credits)} "
        f"and total debits were {_metric_text(debits)}. "
        f"Net cash flow was {_metric_text(net)} and the closing balance was "
        f"{_metric_text(closing)}.",
        credits,
        debits,
        net,
        closing,
    )


async def _generate_balance_sheet_summary(
    data: dict[str, Any],
    provider: LLMProvider | None,
) -> SummaryResponse:
    reconciliation = execute_tool("balance_sheet_verify_reconciliation", {}, data)
    working_capital = execute_tool("balance_sheet_working_capital", {}, data)
    current_ratio = execute_tool("balance_sheet_current_ratio", {}, data)
    reconciles = _shown(reconciliation) and reconciliation.value == 0
    if get_settings().number_guard_strict:
        if not reconciles:
            return SummaryResponse(
                text="This balance sheet could not be verified by reconciliation."
            )
        return await _strict_summary(
            [reconciliation, working_capital, current_ratio], data, provider
        )

    if not reconciles:
        return _regular_summary(
            f"Warning: This balance sheet is unreliable because the accounting "
            f"equation could not be verified. Discrepancy: {_metric_text(reconciliation)}.",
            reconciliation,
        )

    return _regular_summary(
        "The balance sheet is reconciled and balanced. "
        f"Working capital was {_metric_text(working_capital)} and the current ratio "
        f"was {_metric_text(current_ratio)}.",
        reconciliation,
        working_capital,
        current_ratio,
    )
