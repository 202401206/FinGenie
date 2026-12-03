"""Duplicate transaction detector for bank statements.

Pure Python module implementing deterministic duplicate transaction detection
using exact calendar date, direction, Decimal amount matching, and normalized
description similarity.
No database, HTTP, Supabase, environment-secret, or LLM dependencies.

Grouping Strategy and Limitations:
- Transactions are first partitioned into candidate buckets by (date, direction, exact Decimal amount).
- Within each bucket, duplicate groups are formed using a greedy clique-formation heuristic:
  an anchor transaction seeds a group, and subsequent unassigned candidates are admitted only if
  their pairwise similarity with every existing group member meets or exceeds the similarity threshold.
  This strictly prevents transitive chaining (e.g. A ~ B and B ~ C with A !~ C).
- Deterministic behavior: candidates are processed strictly in their original input order.
- Limitations of greedy matching: an anchor commits candidates to the first compatible group encountered
  in input order. When a transaction could theoretically belong to multiple distinct cliques, input
  ordering dictates group assignment rather than a global maximum-weight clique optimization.
"""

from __future__ import annotations

import difflib
import math
import re
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any

from app.analysis.bank_kpis import (
    STATUS_AVAILABLE,
    STATUS_UNAVAILABLE,
    WARNING_MISSING_CURRENCY,
    _build_source_ref,
    _get_source_metadata,
    _is_valid_currency,
    _is_valid_source_row,
    _parse_transaction_date,
    _to_decimal,
)

CALCULATION_ID_DUPLICATE_DETECTOR = "bank.duplicate_transactions.v1"
DEFAULT_SIMILARITY_THRESHOLD = 0.85


def _normalize_description(desc: str) -> str:
    """Normalize transaction description deterministically.

    Steps:
    1. Lowercase
    2. Replace punctuation and underscores with spaces, preserving letters and numbers
    3. Collapse repeated whitespace and strip ends
    """
    cleaned = desc.lower()
    cleaned = re.sub(r"[^\w\s]|_", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _calculate_similarity(desc1_norm: str, desc2_norm: str) -> float:
    """Calculate similarity ratio between two normalized descriptions.

    Exact matches return 1.0 shortcutting difflib.
    Otherwise uses standard library SequenceMatcher.
    """
    if desc1_norm == desc2_norm:
        return 1.0
    return difflib.SequenceMatcher(None, desc1_norm, desc2_norm).ratio()


def _is_valid_similarity_threshold(val: Any) -> bool:
    """Validate that similarity threshold is a finite number between 0.0 and 1.0.

    Rejects booleans, non-finite values (NaN, Inf), non-numerics, and out-of-range numbers.
    """
    if isinstance(val, bool):
        return False
    if isinstance(val, (int, float)):
        if math.isnan(val) or math.isinf(val):
            return False
        return 0.0 <= float(val) <= 1.0
    if isinstance(val, Decimal):
        if val.is_nan() or val.is_infinite():
            return False
        return Decimal("0.0") <= val <= Decimal("1.0")
    return False


@dataclass
class _CandidateTransaction:
    index: int
    date_str: str
    direction: str
    amount: Decimal
    raw_description: str
    norm_description: str
    source_row: int | None


def detect_duplicate_transactions(
    statement_data: dict[str, Any],
    *,
    similarity_threshold: float = DEFAULT_SIMILARITY_THRESHOLD,
    checkpoint: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """Detect duplicate transaction candidates in a bank statement.

    A pair of transactions is eligible only when:
    - Both have valid dates representing the exact same calendar date.
    - Both have the same transaction direction (credit vs debit).
    - Both have the exact same monetary amount using Decimal.
    - Both have valid, non-empty descriptions.
    - Their normalized description similarity is >= similarity_threshold (default 0.85).

    Invalid transactions are excluded with diagnostic warnings.
    Non-transitive clique grouping ensures every pair in a duplicate group satisfies the threshold.
    """
    raw_currency = (
        statement_data.get("currency") if isinstance(statement_data, dict) else None
    )
    currency = raw_currency if _is_valid_currency(raw_currency) else None
    doc_id, sheet_name = (
        _get_source_metadata(statement_data)
        if isinstance(statement_data, dict)
        else (None, None)
    )
    empty_refs = _build_source_ref(doc_id, sheet_name, [], [])

    if not isinstance(statement_data, dict) or "transactions" not in statement_data:
        reason = "Missing required 'transactions' in statement data."
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_DUPLICATE_DETECTOR,
            "total_transactions_evaluated": 0,
            "duplicate_groups_count": 0,
            "duplicate_transactions_count": 0,
            "duplicate_groups": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    raw_transactions = statement_data.get("transactions")
    if raw_transactions is None or not isinstance(raw_transactions, list):
        reason = "'transactions' must be a non-null list."
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_DUPLICATE_DETECTOR,
            "total_transactions_evaluated": 0,
            "duplicate_groups_count": 0,
            "duplicate_transactions_count": 0,
            "duplicate_groups": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    total_transactions_evaluated = len(raw_transactions)

    if not _is_valid_similarity_threshold(similarity_threshold):
        reason = (
            f"Invalid similarity_threshold: {similarity_threshold!r}. "
            "Threshold must be a finite number between 0.0 and 1.0."
        )
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_DUPLICATE_DETECTOR,
            "total_transactions_evaluated": total_transactions_evaluated,
            "duplicate_groups_count": 0,
            "duplicate_transactions_count": 0,
            "duplicate_groups": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    threshold_float = float(similarity_threshold)
    warnings: list[str] = []
    candidates: list[_CandidateTransaction] = []

    for idx, tx in enumerate(raw_transactions):
        if not isinstance(tx, dict):
            warnings.append(f"Transaction at index {idx} must be a dictionary.")
            continue

        source_row: int | None = None
        if "source_row" in tx and tx["source_row"] is not None:
            if not _is_valid_source_row(tx["source_row"]):
                warnings.append(
                    f"Transaction at index {idx} has invalid source_row: {tx['source_row']!r} "
                    "(must be a positive integer >= 1)."
                )
                continue
            source_row = tx["source_row"]

        # Date validation
        if "date" not in tx or tx["date"] is None:
            warnings.append(
                f"Transaction at index {idx} is missing required 'date' field."
            )
            continue
        parsed_date = _parse_transaction_date(tx["date"])
        if parsed_date is None:
            warnings.append(
                f"Transaction at index {idx} has invalid date: {tx['date']!r}."
            )
            continue
        date_str = parsed_date.isoformat()

        # Description validation
        if "description" not in tx or tx["description"] is None:
            warnings.append(
                f"Transaction at index {idx} is missing required 'description' field."
            )
            continue
        raw_desc = tx["description"]
        if not isinstance(raw_desc, str) or not raw_desc.strip():
            warnings.append(
                f"Transaction at index {idx} has invalid description: {raw_desc!r}."
            )
            continue
        norm_desc = _normalize_description(raw_desc)
        if not norm_desc:
            warnings.append(
                f"Transaction at index {idx} description contains no alphanumeric characters: {raw_desc!r}."
            )
            continue

        # Credit validation
        if "credit" not in tx or tx["credit"] is None:
            warnings.append(
                f"Transaction at index {idx} is missing required 'credit' field."
            )
            continue
        try:
            credit_amount = _to_decimal(tx["credit"])
        except (InvalidOperation, TypeError):
            warnings.append(
                f"Transaction at index {idx} has invalid non-numeric credit: {tx['credit']!r}."
            )
            continue
        if credit_amount < Decimal("0"):
            warnings.append(
                f"Transaction at index {idx} has negative credit magnitude: {tx['credit']}."
            )
            continue

        # Debit validation
        if "debit" not in tx or tx["debit"] is None:
            warnings.append(
                f"Transaction at index {idx} is missing required 'debit' field."
            )
            continue
        try:
            debit_amount = _to_decimal(tx["debit"])
        except (InvalidOperation, TypeError):
            warnings.append(
                f"Transaction at index {idx} has invalid non-numeric debit: {tx['debit']!r}."
            )
            continue
        if debit_amount < Decimal("0"):
            warnings.append(
                f"Transaction at index {idx} has negative debit magnitude: {tx['debit']}."
            )
            continue

        # Direction determination
        if credit_amount == Decimal("0") and debit_amount == Decimal("0"):
            warnings.append(
                f"Transaction at index {idx} has zero credit and debit (zero-value transaction)."
            )
            continue
        if credit_amount > Decimal("0") and debit_amount > Decimal("0"):
            warnings.append(
                f"Transaction at index {idx} has both credit and debit positive."
            )
            continue

        if credit_amount > Decimal("0"):
            direction = "credit"
            amount = credit_amount
        else:
            direction = "debit"
            amount = debit_amount

        candidates.append(
            _CandidateTransaction(
                index=idx,
                date_str=date_str,
                direction=direction,
                amount=amount,
                raw_description=raw_desc,
                norm_description=norm_desc,
                source_row=source_row,
            )
        )

    # Partition into buckets by (date_str, direction, amount)
    buckets: dict[tuple[str, str, Decimal], list[_CandidateTransaction]] = {}
    for cand in candidates:
        key = (cand.date_str, cand.direction, cand.amount)
        buckets.setdefault(key, []).append(cand)

    raw_duplicate_groups: list[list[_CandidateTransaction]] = []

    for _bucket_key, bucket_txs in buckets.items():
        if len(bucket_txs) < 2:
            continue

        assigned_indices: set[int] = set()

        for i, anchor in enumerate(bucket_txs):
            if checkpoint is not None:
                checkpoint()
            if anchor.index in assigned_indices:
                continue

            candidate_group = [anchor]
            for candidate in bucket_txs[i + 1 :]:
                if checkpoint is not None:
                    checkpoint()
                if candidate.index in assigned_indices:
                    continue

                # Clique condition: must satisfy similarity >= threshold with all group members
                if all(
                    _calculate_similarity(
                        m.norm_description, candidate.norm_description
                    )
                    >= threshold_float
                    for m in candidate_group
                ):
                    candidate_group.append(candidate)

            if len(candidate_group) >= 2:
                for member in candidate_group:
                    assigned_indices.add(member.index)
                raw_duplicate_groups.append(candidate_group)

    # Sort groups deterministically by the index of their first transaction
    raw_duplicate_groups.sort(key=lambda g: g[0].index)

    duplicate_groups: list[dict[str, Any]] = []
    total_duplicate_txs = 0

    for group_idx, group_members in enumerate(raw_duplicate_groups, start=1):
        total_duplicate_txs += len(group_members)

        # Compute pairwise similarities for all distinct pairs in group
        pairwise_similarities: list[float] = []
        for a_idx in range(len(group_members)):
            if checkpoint is not None:
                checkpoint()
            for b_idx in range(a_idx + 1, len(group_members)):
                sim = _calculate_similarity(
                    group_members[a_idx].norm_description,
                    group_members[b_idx].norm_description,
                )
                pairwise_similarities.append(sim)

        avg_similarity = sum(pairwise_similarities) / len(pairwise_similarities)
        min_similarity = min(pairwise_similarities)

        confidence_score = Decimal(str(round(avg_similarity, 4)))
        description_similarity = Decimal(str(round(min_similarity, 4)))

        group_source_rows = sorted(
            [m.source_row for m in group_members if m.source_row is not None]
        )
        group_field_paths: list[str] = []
        for m in group_members:
            group_field_paths.append(f"transactions[{m.index}].description")
            group_field_paths.append(f"transactions[{m.index}].{m.direction}")

        group_source_refs = _build_source_ref(
            doc_id, sheet_name, group_source_rows, group_field_paths
        )

        transactions_detail = [
            {
                "transaction_index": m.index,
                "date": m.date_str,
                "description": m.raw_description,
                "direction": m.direction,
                "amount": m.amount,
                "source_row": m.source_row,
            }
            for m in group_members
        ]

        duplicate_groups.append(
            {
                "group_id": f"dup-group-{group_idx}",
                "date": group_members[0].date_str,
                "direction": group_members[0].direction,
                "amount": group_members[0].amount,
                "confidence_score": confidence_score,
                "description_similarity": description_similarity,
                "review_recommended": True,
                "transactions": transactions_detail,
                "source_refs": group_source_refs,
            }
        )

    # Build root source_refs
    root_source_rows = sorted(
        list(
            set(
                sr
                for group in duplicate_groups
                for ref in group["source_refs"]
                for sr in ref["source_rows"]
            )
        )
    )
    root_field_paths: list[str] = []
    for group in duplicate_groups:
        for ref in group["source_refs"]:
            for fp in ref["field_paths"]:
                if fp not in root_field_paths:
                    root_field_paths.append(fp)

    root_source_refs = _build_source_ref(
        doc_id, sheet_name, root_source_rows, root_field_paths
    )

    status = STATUS_AVAILABLE if currency is not None else STATUS_UNAVAILABLE
    reason = None if currency is not None else WARNING_MISSING_CURRENCY

    if currency is None and WARNING_MISSING_CURRENCY not in warnings:
        warnings.insert(0, WARNING_MISSING_CURRENCY)

    return {
        "status": status,
        "reason": reason,
        "currency": currency,
        "calculation_id": CALCULATION_ID_DUPLICATE_DETECTOR,
        "total_transactions_evaluated": total_transactions_evaluated,
        "duplicate_groups_count": len(duplicate_groups),
        "duplicate_transactions_count": total_duplicate_txs,
        "duplicate_groups": duplicate_groups,
        "warnings": warnings,
        "source_refs": root_source_refs,
    }
