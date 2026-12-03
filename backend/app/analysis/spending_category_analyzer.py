"""Spending category analyzer for bank statements.

Pure Python module implementing deterministic spending category classification
using keyword matching, merchant overrides, longest-phrase conflict resolution,
and priority rules.
No database, HTTP, Supabase, environment-secret, or LLM dependencies.
"""

from __future__ import annotations

import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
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
from app.analysis.duplicate_detector import _normalize_description

CALCULATION_ID_SPENDING_CATEGORIES = "bank.spending_categories.v1"

ORDERED_CATEGORIES = (
    "Food and Groceries",
    "Shopping",
    "Travel and Transport",
    "Bills and Utilities",
    "Healthcare",
    "Entertainment",
    "Other",
)

CATEGORY_PRIORITY = {
    "Healthcare": 1,
    "Bills and Utilities": 2,
    "Food and Groceries": 3,
    "Travel and Transport": 4,
    "Entertainment": 5,
    "Shopping": 6,
    "Other": 7,
}

# Multi-word merchant overrides applied before general keyword matching
RAW_MERCHANT_OVERRIDES = [
    ("uber eats", "Food and Groceries"),
    ("amazon fresh", "Food and Groceries"),
    ("amazon pantry", "Food and Groceries"),
    ("google play", "Entertainment"),
    ("apple tv", "Entertainment"),
    ("prime video", "Entertainment"),
]

MERCHANT_OVERRIDES = [
    (re.compile(r"\b" + re.escape(_normalize_description(phrase)) + r"\b"), category)
    for phrase, category in RAW_MERCHANT_OVERRIDES
]

RAW_CATEGORY_KEYWORDS: dict[str, list[str]] = {
    "Food and Groceries": [
        "groceries",
        "grocery",
        "supermarket",
        "hypermarket",
        "mart",
        "provisions",
        "vegetables",
        "fruits",
        "bakery",
        "dairy",
        "meat",
        "food",
        "restaurant",
        "cafe",
        "dining",
        "swiggy",
        "zomato",
        "blinkit",
        "zepto",
        "instamart",
        "bigbasket",
        "mcdonald",
        "starbucks",
        "subway",
        "domino",
        "pizza",
        "burger",
    ],
    "Shopping": [
        "amazon",
        "flipkart",
        "myntra",
        "ajio",
        "meesho",
        "nykaa",
        "tata cliq",
        "retail",
        "store",
        "clothing",
        "apparel",
        "footwear",
        "fashion",
        "electronics",
        "croma",
        "reliance digital",
        "ikea",
        "mall",
        "boutique",
        "books",
        "hardware",
    ],
    "Travel and Transport": [
        "uber",
        "ola",
        "rapido",
        "taxi",
        "cab",
        "metro",
        "train",
        "irctc",
        "railway",
        "flight",
        "airline",
        "indigo",
        "air india",
        "spicejet",
        "vistara",
        "fuel",
        "petrol",
        "diesel",
        "gas station",
        "parking",
        "toll",
        "fastag",
        "bus",
        "redbus",
        "makemytrip",
        "cleartrip",
        "booking.com",
        "hotel",
        "airbnb",
    ],
    "Bills and Utilities": [
        "electricity",
        "power",
        "water",
        "gas",
        "utility",
        "utilities",
        "broadband",
        "wifi",
        "internet",
        "telecom",
        "airtel",
        "jio",
        "vodafone",
        "vi",
        "recharge",
        "dth",
        "tata play",
        "postpaid",
        "rent",
        "maintenance",
        "society maintenance",
        "piped gas",
        "lpg",
        "cylinder",
    ],
    "Healthcare": [
        "hospital",
        "clinic",
        "doctor",
        "pharmacy",
        "chemist",
        "medical",
        "medicine",
        "apollo",
        "1mg",
        "pharmeasy",
        "netmeds",
        "diagnostics",
        "pathology",
        "lab",
        "dental",
        "opticals",
        "healthcare",
        "health",
        "insurance",
        "mediclaim",
    ],
    "Entertainment": [
        "netflix",
        "spotify",
        "disney",
        "hotstar",
        "hulu",
        "youtube",
        "apple music",
        "audible",
        "movie",
        "cinema",
        "pvr",
        "inox",
        "bookmyshow",
        "gaming",
        "playstation",
        "steam",
        "nintendo",
        "concert",
        "amusement",
        "theatre",
    ],
}

# Compile category keyword patterns: (pattern, normalized_keyword, category)
CATEGORY_PATTERNS: list[tuple[re.Pattern[str], str, str]] = []
for cat, kw_list in RAW_CATEGORY_KEYWORDS.items():
    for raw_kw in kw_list:
        norm_kw = _normalize_description(raw_kw)
        pattern = re.compile(r"\b" + re.escape(norm_kw) + r"\b")
        CATEGORY_PATTERNS.append((pattern, norm_kw, cat))


def _classify_description(norm_desc: str) -> str:
    """Classify a normalized description into one of seven spending categories.

    Order of resolution:
    1. Multi-word merchant overrides (e.g. 'uber eats' -> Food and Groceries).
    2. Longest matching keyword phrase across categories.
    3. Category priority order when keyword phrase lengths tie:
       Healthcare -> Bills and Utilities -> Food and Groceries -> Travel and Transport -> Entertainment -> Shopping -> Other.
    4. Defaults to 'Other' if no keywords match.
    """
    # 1. Multi-word overrides
    for pattern, override_cat in MERCHANT_OVERRIDES:
        if pattern.search(norm_desc):
            return override_cat

    # 2. General keyword matches
    matches: list[tuple[int, int, str, str]] = []
    for pattern, norm_kw, cat in CATEGORY_PATTERNS:
        if pattern.search(norm_desc):
            kw_len = len(norm_kw)
            priority_rank = CATEGORY_PRIORITY[cat]
            # Sort key: (-kw_len, priority_rank) -> longest kw first, lower priority rank (higher priority) first
            matches.append((kw_len, priority_rank, cat, norm_kw))

    if not matches:
        return "Other"

    # Sort descending by kw_len, ascending by priority_rank
    matches.sort(key=lambda m: (-m[0], m[1]))
    return matches[0][2]


def analyze_spending_categories(
    statement_data: dict[str, Any],
) -> dict[str, Any]:
    """Classify bank statement debit spending into deterministic spending categories.

    Returns a deterministic dictionary conforming to FinGenie analysis conventions:
    - Exactly 7 categories returned in fixed order: Food and Groceries, Shopping,
      Travel and Transport, Bills and Utilities, Healthcare, Entertainment, Other.
    - Credits are ignored from spending totals.
    - Zero-value and dual-positive movements are excluded with diagnostic warnings.
    - Percentages use Decimal arithmetic rounded to two decimal places (0.00 when zero total spending).
    - Preserves 1-based source rows and field paths.
    - Never mutates input.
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

    # Structural statement validation
    if not isinstance(statement_data, dict) or "transactions" not in statement_data:
        reason = "Missing required 'transactions' in statement data."
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_SPENDING_CATEGORIES,
            "total_transactions_evaluated": 0,
            "total_debit_transactions": 0,
            "total_spending": Decimal("0"),
            "categories": [],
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
            "calculation_id": CALCULATION_ID_SPENDING_CATEGORIES,
            "total_transactions_evaluated": 0,
            "total_debit_transactions": 0,
            "total_spending": Decimal("0"),
            "categories": [],
            "warnings": [reason],
            "source_refs": empty_refs,
        }

    total_transactions_evaluated = len(raw_transactions)
    warnings: list[str] = []

    # Initialize buckets for all 7 ordered categories
    category_buckets: dict[str, list[dict[str, Any]]] = {
        cat: [] for cat in ORDERED_CATEGORIES
    }

    total_debit_transactions = 0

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

        # Direction checks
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

        # Ignore credit transactions (credits are not spending/expenses)
        if credit_amount > Decimal("0"):
            continue

        # Valid debit spending transaction
        total_debit_transactions += 1
        category = _classify_description(norm_desc)

        if category == "Other":
            warnings.append(
                f"Transaction at index {idx} ('{raw_desc}') could not be matched to a specific spending category and was classified as 'Other'."
            )

        category_buckets[category].append(
            {
                "transaction_index": idx,
                "date": date_str,
                "description": raw_desc,
                "amount": debit_amount,
                "source_row": source_row,
            }
        )

    # Compute totals
    total_spending = sum(
        (sum(t["amount"] for t in txs) for txs in category_buckets.values()),
        Decimal("0"),
    )

    categories_output: list[dict[str, Any]] = []

    for cat_name in ORDERED_CATEGORIES:
        cat_txs = category_buckets[cat_name]
        cat_amount = (
            sum((t["amount"] for t in cat_txs), Decimal("0"))
            if cat_txs
            else Decimal("0")
        )
        cat_count = len(cat_txs)

        if total_spending == Decimal("0"):
            percentage = Decimal("0.00")
        else:
            percentage = ((cat_amount / total_spending) * Decimal("100")).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )

        cat_source_rows = sorted(
            [t["source_row"] for t in cat_txs if t["source_row"] is not None]
        )
        cat_field_paths: list[str] = []
        for t in cat_txs:
            cat_field_paths.append(
                f"transactions[{t['transaction_index']}].description"
            )
            cat_field_paths.append(f"transactions[{t['transaction_index']}].debit")

        cat_source_refs = _build_source_ref(
            doc_id, sheet_name, cat_source_rows, cat_field_paths
        )

        categories_output.append(
            {
                "category": cat_name,
                "amount": cat_amount,
                "percentage": percentage,
                "transaction_count": cat_count,
                "transactions": cat_txs,
                "source_refs": cat_source_refs,
            }
        )

    # Build consolidated root source_refs
    root_source_rows = sorted(
        list(
            set(
                sr
                for c in categories_output
                for ref in c["source_refs"]
                for sr in ref["source_rows"]
            )
        )
    )
    root_field_paths: list[str] = []
    for c in categories_output:
        for ref in c["source_refs"]:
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
        "calculation_id": CALCULATION_ID_SPENDING_CATEGORIES,
        "total_transactions_evaluated": total_transactions_evaluated,
        "total_debit_transactions": total_debit_transactions,
        "total_spending": total_spending,
        "categories": categories_output,
        "warnings": warnings,
        "source_refs": root_source_refs,
    }
