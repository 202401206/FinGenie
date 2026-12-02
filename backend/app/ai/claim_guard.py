"""Strict, opt-in verification of structured financial claims.

Unlike numeric membership, this binds each value to its metric and context.
Only server-rendered text is returned. Never append unchecked model prose.
"""

import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.ai.analysis_evidence import AnalysisEvidence, AnalysisFact
from app.ai.number_guard import GuardIssue

LABELS = {
    "bank_total_credit": "Total credits",
    "bank_total_debit": "Total debits",
    "bank_net_cash_flow": "Net cash flow",
    "bank_closing_balance": "Closing balance",
    "balance_sheet_working_capital": "Working capital",
    "balance_sheet_current_ratio": "Current ratio",
    "balance_sheet_verify_reconciliation": "Balance difference",
}
FIELDS = {"metric", "value", "unit", "document_id", "period_start", "period_end"}
DECIMAL_TEXT = re.compile(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?\Z")


@dataclass(frozen=True)
class ClaimEvidence:
    """Trusted server calculation plus document and period scope.

    Build from executed tool results and validated document metadata, never
    from model output or user-supplied claims. Dates are inclusive.
    """

    metric: str
    value: Decimal | int | None
    unit: str
    status: str
    document_id: str
    period_start: str
    period_end: str


@dataclass(frozen=True)
class ClaimVerification:
    text: str | None
    issues: tuple[GuardIssue, ...]
    analysis_facts: tuple[AnalysisFact, ...] = ()

    @property
    def valid(self) -> bool:
        return self.text is not None and not self.issues


def _period_valid(start: object, end: object) -> bool:
    if not isinstance(start, str) or not isinstance(end, str):
        return False
    try:
        first, last = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        return False
    return first.isoformat() == start and last.isoformat() == end and first <= last


def _unique_object(pairs: list[tuple[str, object]]) -> dict:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def _key(item: ClaimEvidence) -> tuple[str, str, str, str]:
    return item.metric, item.document_id, item.period_start, item.period_end


def verify_claims_response(
    content: str,
    evidence: Sequence[ClaimEvidence],
    *,
    finish_reason: str,
    has_tool_calls: bool = False,
    require_all: bool = False,
    allow_empty: bool = False,
) -> ClaimVerification:
    """Validate a complete JSON response and render it, or return no text.

    The response must contain only {"claims": [{...FIELDS...}]}. Values must
    be plain decimal strings. All claims must pass. Numeric equality alone is
    insufficient. The caller supplies provider finish_reason and tool-call state.
    Existing free-text Number Guard APIs remain unchanged.
    """

    def reject(reason: str) -> ClaimVerification:
        return ClaimVerification(None, (GuardIssue("", reason),))

    if finish_reason != "stop" or has_tool_calls is not False:
        return reject("The provider response is incomplete or requests more tools.")
    if not isinstance(content, str) or not content.strip() or len(content) > 20000:
        return reject("Expected a nonempty JSON response of at most 20000 characters.")
    try:
        payload = json.loads(content, object_pairs_hook=_unique_object)
    except (ValueError, RecursionError):
        return reject("Malformed JSON or duplicate JSON keys.")
    if not isinstance(payload, dict) or set(payload) != {"claims"}:
        return reject("The response must contain only a claims list, with no prose.")
    claims = payload["claims"]
    if allow_empty and not require_all and claims == []:
        return ClaimVerification(
            "I do not have a verified calculation that answers this question.", ()
        )
    if not isinstance(claims, list) or not 1 <= len(claims) <= 50:
        return reject("Expected between 1 and 50 claims.")

    # Reject ambiguous evidence rather than picking whichever value matches.
    if not isinstance(evidence, Sequence) or isinstance(evidence, (str, bytes)):
        return reject("Expected a sequence of trusted evidence objects.")
    known = {}
    documents = set()
    for item in evidence:
        if not isinstance(item, ClaimEvidence):
            return reject("Invalid evidence object.")
        if (
            not isinstance(item.metric, str)
            or item.metric not in LABELS
            or not isinstance(item.document_id, str)
            or not item.document_id.strip()
            or not _period_valid(item.period_start, item.period_end)
            or not isinstance(item.unit, str)
            or not re.fullmatch(r"[A-Z]{3}|ratio", item.unit)
        ):
            return reject(
                "Evidence requires a supported metric, unit, document and period."
            )
        if (item.metric == "balance_sheet_current_ratio") != (item.unit == "ratio"):
            return reject("Evidence unit does not match the metric type.")
        documents.add(item.document_id)
        if len(documents) > 1:
            return reject(
                "Verify one document at a time to keep rendered claims unambiguous."
            )
        key = _key(item)
        if key in known:
            return reject(
                "Duplicate evidence for the same metric, document and period."
            )
        known[key] = item

    lines = []
    seen = set()
    for claim in claims:
        if (
            not isinstance(claim, dict)
            or set(claim) != FIELDS
            or any(not isinstance(v, str) for v in claim.values())
        ):
            return reject(
                "Each claim requires exactly the six documented string fields."
            )
        key = (
            claim["metric"],
            claim["document_id"],
            claim["period_start"],
            claim["period_end"],
        )
        if key in seen:
            return reject("Repeated claim for the same metric, document and period.")
        seen.add(key)
        item = known.get(key)
        if item is None:
            return reject(
                "No evidence matches the claimed metric, document and period."
            )
        if (
            item.status != "available"
            or type(item.value) not in (Decimal, int)
            or not Decimal(item.value).is_finite()
        ):
            return reject("The claimed metric has no available finite calculation.")
        raw = claim["value"]
        if len(raw) > 128 or not DECIMAL_TEXT.fullmatch(raw):
            return reject("Claim values must be plain decimal strings without scaling.")
        value = Decimal(raw)
        if value != Decimal(item.value) or claim["unit"] != item.unit:
            return reject(
                "The amount or unit does not match this metric's calculation."
            )
        amount = format(value, "f")
        if item.unit != "ratio":
            amount = f"{item.unit} {amount}"
        # Labels are fixed by the server, dates are validated evidence dates.
        # No free-form AI labels or prose survive verification.
        lines.append(
            f"{LABELS[item.metric]} ({item.period_start} to {item.period_end}): {amount}."
        )
    if require_all and seen != set(known):
        return reject("The answer must include every supplied metric.")
    return ClaimVerification("\n".join(lines), ())


def evidence_from_tool_results(
    tool_results: Sequence,
    *,
    document_id: str,
    period_start: str,
    period_end: str,
) -> tuple[ClaimEvidence, ...]:
    """Adapt existing ToolResults without changing the shared tool contract.

    Context must come from the same validated document used to execute tools.
    For a balance-sheet snapshot, both dates are its as-of date. This adapter
    preserves unavailable values and statuses; verification never replaces them
    with zero. Source citations remain on the original ToolResults.
    """
    return tuple(
        ClaimEvidence(
            metric=result.name,
            value=result.value,
            unit=result.unit,
            status=result.status,
            document_id=document_id,
            period_start=period_start,
            period_end=period_end,
        )
        for result in tool_results
    )


def verify_analysis_claims_response(
    content: str,
    evidence: AnalysisEvidence,
    *,
    finish_reason: str,
    has_tool_calls: bool = False,
    require_all: bool = False,
) -> ClaimVerification:
    """Verify contextual claims and render only the matched server facts."""

    def reject(reason: str) -> ClaimVerification:
        return ClaimVerification(None, (GuardIssue("", reason),))

    if finish_reason != "stop" or has_tool_calls is not False:
        return reject("The provider response is incomplete or requests more tools.")
    if not isinstance(content, str) or not content.strip() or len(content) > 20000:
        return reject("Expected a nonempty JSON response of at most 20000 characters.")
    try:
        payload = json.loads(content, object_pairs_hook=_unique_object)
    except (ValueError, RecursionError):
        return reject("Malformed JSON or duplicate JSON keys.")
    if not isinstance(payload, dict) or set(payload) != {"claims"}:
        return reject("The response must contain only a claims list.")
    claims = payload["claims"]
    if not isinstance(claims, list) or not 1 <= len(claims) <= 50:
        return reject("Expected between 1 and 50 claims.")

    known = {fact.key: fact for fact in evidence.facts}
    selected = {}
    for claim in claims:
        if not isinstance(claim, dict) or not isinstance(key := claim.get("key"), str):
            return reject("An analysis claim requires a string key.")
        fact = known.get(key)
        if fact is None or claim != evidence.claim(fact):
            return reject("The claim does not match a scoped analysis fact.")
        if key in selected:
            return reject("Repeated analysis claim.")
        selected[key] = fact

    if require_all and selected.keys() != known.keys():
        return reject("The answer must include every supplied analysis fact.")
    matches = tuple(selected.values())
    return ClaimVerification("\n".join(fact.line for fact in matches), (), matches)
