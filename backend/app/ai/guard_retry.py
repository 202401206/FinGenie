"""Numeric verification and bounded retry loop using Srujan's Number Guard."""

import json
import re
from collections.abc import Sequence
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from app.ai.claim_guard import evidence_from_tool_results, verify_claims_response
from app.ai.number_guard import verify_tool_results_text
from app.ai.providers.groq_provider import GroqProvider
from app.ai.tools import ToolResult


class AIValidationError(Exception):
    """Raised when generated AI text fails numeric verification against tool outputs."""

    def __init__(self, message: str, issues: list[str] | None = None) -> None:
        self.message = message
        self.issues = issues or []
        super().__init__(message)


def _normalize_llm_formatting(text: str) -> str:
    """Clean harmless LLM typography without altering numeric claims."""
    cleaned = re.sub(r"(?<=\d)[\u00a0\u202f\u2009](?=\d)", "", text)
    cleaned = re.sub(r"[\u00a0\u202f\u2009]", " ", cleaned).replace("\u2011", "-")
    cleaned = re.sub(
        r"\u2212(?=\s*(?:(?:INR|USD|EUR|GBP|CAD|AUD|JPY)\b|[₹$€£]|\*\*|\d))",
        "-",
        cleaned,
    )
    cleaned = re.sub(
        r"^([ \t>]*)\d{1,2}\.[ \t]+(?=[*A-Za-z])", r"\1- ", cleaned, flags=re.M
    )
    cleaned = re.sub(r"\(\s*(-\d[\d,]*(?:\.\d+)?)\s*\)", r"\1", cleaned)
    cleaned = re.sub(
        r"(?<![\w.])([+-])\s*(INR|USD|EUR|GBP|CAD|AUD|JPY)\s+(\d[\d,]*(?:\.\d+)?)",
        r"\2 \1\3",
        cleaned,
    )
    cleaned = re.sub(
        r"(?<![\w.])([+-])\s*([₹$€£])\s*(\d[\d,]*(?:\.\d+)?)",
        r"\2\1\3",
        cleaned,
    )
    cleaned = re.sub(
        r"(?<![\w*])([+-])\*\*(\d[\d,]*(?:\.\d+)?)\*\*",
        r"**\1\2**",
        cleaned,
    )
    cleaned = re.sub(
        r"(?<=\d)\s*/\s*(?:mo|month|months|yr|year|wk|week)\b",
        " per month",
        cleaned,
        flags=re.I,
    )
    cleaned = re.sub(r"(?<=\d)-(?=[A-Za-z])", " ", cleaned)
    return cleaned


async def verify_and_retry_text(
    initial_text: str,
    tool_results: Sequence[ToolResult],
    messages: list[dict[str, Any]],
    llm: GroqProvider,
    max_retries: int = 2,
) -> str:
    """Verifies generated text against tool results with bounded corrective retries.

    If the text contains unverified numbers, re-prompts the model up to max_retries
    times with the exact issue details. If verification still fails, raises AIValidationError.
    """
    current_text = initial_text
    conversation = list(messages)
    last_finish_reason = "stop"
    has_tool_calls = False

    for attempt in range(max_retries + 1):
        current_text = _normalize_llm_formatting(current_text)
        check = verify_tool_results_text(current_text, tool_results)
        if check.valid and last_finish_reason == "stop" and not has_tool_calls:
            return current_text

        if attempt == max_retries:
            if last_finish_reason != "stop" or has_tool_calls:
                reason = (
                    "with pending tool calls"
                    if has_tool_calls
                    else f"truncated with finish_reason='{last_finish_reason}'"
                )
                raise AIValidationError(
                    f"Generated financial response was incomplete ({reason}) during correction retry."
                )
            issue_summary = "; ".join(f"'{i.token}' ({i.reason})" for i in check.issues)
            raise AIValidationError(
                f"Generated financial response failed numeric verification: {issue_summary}",
                issues=[f"{i.token}: {i.reason}" for i in check.issues],
            )

        if last_finish_reason == "length":
            issue_details = (
                "Response was cut off mid-sentence due to token length limit"
            )
        elif has_tool_calls:
            issue_details = "Response requested tool calls instead of providing a final text correction"
        elif last_finish_reason != "stop":
            issue_details = f"Response finished unexpectedly with finish_reason='{last_finish_reason}'"
        else:
            issue_details = "; ".join(f"'{i.token}' ({i.reason})" for i in check.issues)

        corrective_prompt = (
            f"SECURITY REJECTION: Your previous response contained unverified numbers or disallowed formatting: "
            f"{issue_details}.\n"
            f"Rewrite your response strictly adhering to these rules:\n"
            f"- Use ONLY exact verbatim numbers and currency/percent units returned by the executed tools (never round decimals).\n"
            f"- Remove or rephrase qualitatively any flagged hypothetical numbers, benchmarks, or sample percentages.\n"
            f"- Do not include calendar years or numeric dates (use month names or 'this statement period').\n"
            f"- Use dash bullets ('-') instead of numbered lists.\n"
            f"- Place minus signs directly before digits (write 'INR -<amount>' or '**-<amount>**', never '-INR <amount>' or '-**<amount>**').\n"
            f"- Replace every English number word (such as 'one', 'one-off', 'one-third', 'two', 'three', 'three-month') with non-numeric phrasing ('single', 'standalone', 'a fraction', 'multi-month') or exact tool digits."
        )
        if current_text.strip():
            retry_messages = [
                {
                    "role": "system",
                    "content": (
                        "Rewrite the draft financial report to fix ONLY the listed Number Guard issues. "
                        "Preserve all Markdown tables, headings, and exact verified tool numbers. "
                        "Replace every flagged English number word (including hyphenated compounds like 'one-off' or 'three-month') with non-numeric phrasing such as 'single', 'standalone', or 'multi-month'. "
                        "Place negative signs directly touching the digits ('INR -X' or '**-X**', never '-INR X' or '-**X**'). "
                        "Write 'per month' instead of '/month', replace numbered lists with '-', and remove any flagged rounded/hypothetical number or benchmark."
                    ),
                },
                {
                    "role": "user",
                    "content": f"{corrective_prompt}\n\nDraft to fix:\n{current_text}",
                },
            ]
        else:
            retry_messages = list(conversation) + [
                {"role": "user", "content": corrective_prompt}
            ]

        retry_response = await llm.generate(
            messages=retry_messages, temperature=0.1, timeout=60.0
        )
        last_finish_reason = getattr(retry_response, "finish_reason", "stop") or "stop"
        has_tool_calls = bool(getattr(retry_response, "tool_calls", None))
        if retry_response.content and retry_response.content.strip():
            current_text = retry_response.content
        conversation.append({"role": "assistant", "content": current_text})
        conversation.append({"role": "user", "content": corrective_prompt})

    return current_text


async def generate_verified_claims(
    tool_results: list[ToolResult],
    data: dict[str, Any],
    llm: GroqProvider | None = None,
) -> tuple[str, list[ToolResult]]:
    """Render verified claims and return only the calculations shown in the answer."""
    metadata = data.get("source_metadata")
    document_id = metadata.get("document_id") if isinstance(metadata, dict) else None
    if isinstance(document_id, UUID):
        document_id = str(document_id)
    if "transactions" in data:
        start, end = data.get("period_start"), data.get("period_end")
    else:
        start = end = data.get("reporting_date")
    start = start.isoformat() if type(start) is date else start
    end = end.isoformat() if type(end) is date else end
    if not isinstance(document_id, str) or not document_id.strip():
        return "I need a verified source document to show these figures.", []
    if not isinstance(start, str) or not isinstance(end, str):
        return "I need the document's reporting dates to show verified figures.", []

    available = [
        result
        for result in tool_results
        if result.status == "available"
        and type(result.value) in (Decimal, int)
        and Decimal(result.value).is_finite()
    ]
    if not available:
        return "The requested figures are unavailable for this document.", []
    evidence = evidence_from_tool_results(
        available, document_id=document_id, period_start=start, period_end=end
    )
    candidate_json = json.dumps(
        {
            "claims": [
                {
                    "metric": item.metric,
                    "value": format(item.value, "f"),
                    "unit": item.unit,
                    "document_id": item.document_id,
                    "period_start": item.period_start,
                    "period_end": item.period_end,
                }
                for item in evidence
            ]
        }
    )
    # Validate the evidence and render only server-owned labels and values.
    local = verify_claims_response(
        candidate_json, evidence, finish_reason="stop", require_all=True
    )
    if not local.valid or local.text is None:
        return "I could not verify the reporting context for these figures.", []

    text = local.text
    if llm is not None and llm.is_configured:
        conversation = [
            {
                "role": "system",
                "content": (
                    "Return only one JSON object with a claims array. Copy every "
                    "claim exactly once. Do not add prose, fields or markdown."
                ),
            },
            {"role": "user", "content": f"Verified claims:\n{candidate_json}"},
        ]
        for attempt in range(3):
            response = await llm.generate(messages=conversation, temperature=0.0)
            check = verify_claims_response(
                response.content or "",
                evidence,
                finish_reason=getattr(response, "finish_reason", ""),
                has_tool_calls=bool(getattr(response, "tool_calls", [])),
                require_all=True,
            )
            if check.valid:
                # The model can reorder claims. Keep server formatting and a stable
                # order that matches the returned calculation IDs.
                break
            if attempt < 2:
                reason = check.issues[0].reason
                conversation.append(
                    {
                        "role": "user",
                        "content": f"Previous answer rejected. {reason} Try again.",
                    }
                )
        else:
            raise AIValidationError(
                "The AI did not return a complete, verified financial answer."
            )

    if len(available) != len(tool_results):
        text += "\nSome requested figures are unavailable for this document."
    return text, available
