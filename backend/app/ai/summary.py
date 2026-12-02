"""AI Summary engine: generates concise, grounded executive summaries of financial data."""

from typing import Any

from app.ai.guard_retry import generate_verified_claims, verify_and_retry_text
from app.ai.providers import GeminiProvider, GroqProvider, LLMProvider
from app.ai.tools import ToolResult, execute_tool, merge_source_refs
from app.core.config import get_settings
from app.schemas.responses import SummaryResponse

SYSTEM_SUMMARY_PROMPT = (
    "You are FinGenie's financial assistant. Write a factual, concise 2-sentence executive summary "
    "based ONLY on the verified metrics below. Do NOT assume, invent, or extrapolate new numbers. "
    "Only cite the given numbers with their exact currency or unit. "
    "Do not output numeric years or dates; refer to the period as 'this statement period'."
)


async def generate_summary(
    workspace_data: dict[str, Any],
    provider: LLMProvider | None = None,
) -> SummaryResponse:
    """Calculates key financial metrics and synthesizes a validated natural language summary."""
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
    if not isinstance(GroqProvider, type):
        return GroqProvider()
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


async def _generate_bank_summary(
    data: dict[str, Any],
    provider: LLMProvider | None,
) -> SummaryResponse:
    # 1. Execute deterministic tools
    credit_res = execute_tool("bank_total_credit", {}, data)
    debit_res = execute_tool("bank_total_debit", {}, data)
    net_res = execute_tool("bank_net_cash_flow", {}, data)
    closing_res = execute_tool("bank_closing_balance", {}, data)

    tool_results = [credit_res, debit_res, net_res, closing_res]
    if get_settings().number_guard_strict:
        return await _strict_summary(tool_results, data, provider)

    calculation_ids = [res.calculation_id for res in tool_results]
    source_refs = merge_source_refs(tool_results)

    currency = data["currency"]
    credit_val = credit_res.value
    debit_val = debit_res.value
    net_val = net_res.value
    closing_val = closing_res.value

    # 2. Try online LLM synthesis if provider is configured
    llm = provider or _default_provider()
    if llm.is_configured:
        prompt = (
            f"Verified Bank Metrics:\n"
            f"- Total Deposits / Credits: {credit_val} {currency}\n"
            f"- Total Withdrawals / Debits: {debit_val} {currency}\n"
            f"- Net Cash Flow: {net_val} {currency}\n"
            f"- Closing Balance: {closing_val} {currency}\n"
        )
        messages = [
            {"role": "system", "content": SYSTEM_SUMMARY_PROMPT},
            {"role": "user", "content": prompt},
        ]
        response = await llm.generate(messages=messages, temperature=0.1)
        finish_reason = getattr(response, "finish_reason", "stop")
        tool_calls = getattr(response, "tool_calls", [])
        if (hasattr(response, "finish_reason") and finish_reason != "stop") or bool(
            tool_calls
        ):
            flow_word = "positive" if (net_val or 0) >= 0 else "negative"
            summary_text = (
                f"For this statement period, total deposits were {currency} {credit_val} and total "
                f"withdrawals were {currency} {debit_val}, resulting in a {flow_word} net cash flow of "
                f"{currency} {net_val}. The closing balance is {currency} {closing_val}."
            )
        else:
            summary_text = await verify_and_retry_text(
                initial_text=response.content or "",
                tool_results=tool_results,
                messages=messages,
                llm=llm,
                max_retries=2,
            )
    else:
        # Deterministic offline template fallback
        flow_word = "positive" if (net_val or 0) >= 0 else "negative"
        summary_text = (
            f"For this statement period, total deposits were {currency} {credit_val} and total "
            f"withdrawals were {currency} {debit_val}, resulting in a {flow_word} net cash flow of "
            f"{currency} {net_val}. The closing balance is {currency} {closing_val}."
        )

    return SummaryResponse(
        text=summary_text.strip(),
        calculation_ids=calculation_ids,
        source_refs=source_refs,
        disclaimer="This is not financial advice.",
    )


async def _generate_balance_sheet_summary(
    data: dict[str, Any],
    provider: LLMProvider | None,
) -> SummaryResponse:
    # 1. Execute deterministic tools
    recon_res = execute_tool("balance_sheet_verify_reconciliation", {}, data)
    wc_res = execute_tool("balance_sheet_working_capital", {}, data)
    cr_res = execute_tool("balance_sheet_current_ratio", {}, data)

    tool_results = [recon_res, wc_res, cr_res]
    if get_settings().number_guard_strict:
        if recon_res.status != "available" or recon_res.value != 0:
            return SummaryResponse(
                text="This balance sheet could not be verified by reconciliation."
            )
        return await _strict_summary(tool_results, data, provider)

    calculation_ids = [res.calculation_id for res in tool_results]
    source_refs = merge_source_refs(tool_results)

    currency = data["currency"]

    # If the balance sheet does not reconcile (Assets != Liabilities + Equity), flag unreliable!
    if recon_res.status == "unavailable" or (recon_res.value or 0) != 0:
        warning_text = (
            f"Warning: This balance sheet is unreliable because total assets do not equal total liabilities "
            f"plus equity. Discrepancy is {currency} {recon_res.value}."
        )
        return SummaryResponse(
            text=warning_text,
            calculation_ids=calculation_ids,
            source_refs=source_refs,
            disclaimer="This is not financial advice.",
        )

    # 2. Try online LLM synthesis if provider is configured
    llm = provider or _default_provider()
    if llm.is_configured:
        prompt = (
            f"Verified Balance Sheet Metrics:\n"
            f"- Balance Sheet Reconciliation: Verified (Assets = Liabilities + Equity)\n"
            f"- Working Capital: {wc_res.value} {currency}\n"
            f"- Current Ratio: {cr_res.value} (Benchmark: >= 1.0)\n"
        )
        messages = [
            {"role": "system", "content": SYSTEM_SUMMARY_PROMPT},
            {"role": "user", "content": prompt},
        ]
        response = await llm.generate(messages=messages, temperature=0.1)
        finish_reason = getattr(response, "finish_reason", "stop")
        tool_calls = getattr(response, "tool_calls", [])
        if (hasattr(response, "finish_reason") and finish_reason != "stop") or bool(
            tool_calls
        ):
            summary_text = (
                f"The balance sheet is reconciled and balanced. The business reports a working capital of "
                f"{currency} {wc_res.value} with a current ratio of {cr_res.value}."
            )
        else:
            summary_text = await verify_and_retry_text(
                initial_text=response.content or "",
                tool_results=tool_results,
                messages=messages,
                llm=llm,
                max_retries=2,
            )
    else:
        # Deterministic offline template fallback
        summary_text = (
            f"The balance sheet is reconciled and balanced. The business reports a working capital of "
            f"{currency} {wc_res.value} with a current ratio of {cr_res.value}."
        )

    return SummaryResponse(
        text=summary_text.strip(),
        calculation_ids=calculation_ids,
        source_refs=source_refs,
        disclaimer="This is not financial advice.",
    )
