"""Numeric verification and bounded retry loop using Srujan's Number Guard."""

import json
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

    for attempt in range(max_retries + 1):
        check = verify_tool_results_text(current_text, tool_results)
        if check.valid:
            return current_text

        if attempt == max_retries:
            issue_summary = "; ".join(f"'{i.token}' ({i.reason})" for i in check.issues)
            raise AIValidationError(
                f"Generated financial response failed numeric verification: {issue_summary}",
                issues=[f"{i.token}: {i.reason}" for i in check.issues],
            )

        issue_details = "; ".join(f"'{i.token}' ({i.reason})" for i in check.issues)
        corrective_prompt = (
            f"SECURITY REJECTION: Your previous response contained unverified numbers or disallowed formatting: "
            f"{issue_details}.\n"
            f"Rewrite your response strictly adhering to these rules:\n"
            f"1. Use ONLY the exact numbers and currency returned by the executed tools.\n"
            f"2. Do not invent, guess, or extrapolate any numbers.\n"
            f"3. Do not include calendar years or dates with numbers (use 'this statement period').\n"
            f"4. Do not use numbered lists (1., 2.); use bullet dashes (-) if needed.\n"
            f"5. Do not use number words (e.g. write 5,000, not 'five thousand')."
        )
        conversation.append({"role": "assistant", "content": current_text})
        conversation.append({"role": "user", "content": corrective_prompt})

        retry_response = await llm.generate(messages=conversation, temperature=0.0)
        current_text = retry_response.content or ""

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
