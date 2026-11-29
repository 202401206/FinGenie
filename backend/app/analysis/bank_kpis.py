"""Bank statement KPI calculations and balance reconciliation.

Pure Python module implementing deterministic financial metrics for bank statements
using Decimal arithmetic, strict source traceability, and safe missing-data handling.
No database, HTTP, Supabase, environment-secret, or LLM dependencies.
"""

import math
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

CALCULATION_ID_TOTAL_CREDIT = "bank.total_credit.v1"
CALCULATION_ID_TOTAL_DEBIT = "bank.total_debit.v1"
CALCULATION_ID_NET_CASH_FLOW = "bank.net_cash_flow.v1"
CALCULATION_ID_OPENING_BALANCE = "bank.opening_balance.v1"
CALCULATION_ID_CLOSING_BALANCE = "bank.closing_balance.v1"
CALCULATION_ID_BALANCE_RECONCILIATION = "bank.balance_reconciliation.v1"
CALCULATION_ID_MONTHLY_CASH_FLOW = "bank.monthly_cash_flow.v1"
CALCULATION_ID_HIGHEST_INCOME_MONTH = "bank.highest_income_month.v1"
CALCULATION_ID_HIGHEST_EXPENSE_MONTH = "bank.highest_expense_month.v1"
CALCULATION_ID_AVERAGE_MONTHLY_EXPENSES = "bank.average_monthly_expenses.v1"
CALCULATION_ID_MOM_CASH_FLOW_CHANGE = "bank.mom_cash_flow_change.v1"

STATUS_AVAILABLE = "available"
STATUS_UNAVAILABLE = "unavailable"

RELIABILITY_VALID = "valid"
RELIABILITY_UNRELIABLE = "unreliable"
RELIABILITY_INSUFFICIENT_DATA = "insufficient_data"

WARNING_MISSING_CURRENCY = "Missing statement currency; monetary units unconfirmed."

INTERNATIONAL_GROUPING_RE = re.compile(r"^\d{1,3}(,\d{3})+$")
INDIAN_GROUPING_RE = re.compile(r"^\d{1,2}(,\d{2})+(,\d{3})+$")
PLAIN_INTEGER_RE = re.compile(r"^\d+$")
DECIMAL_PART_RE = re.compile(r"^\d+$")


def _is_valid_currency(val: Any) -> bool:
    """Return True if val is a non-empty string."""
    return isinstance(val, str) and bool(val.strip())


def _to_decimal(val: Any) -> Decimal:
    """Convert an int, str, float, or Decimal to Decimal safely.

    Supports plain numbers as well as valid International ('1,500.00')
    and Indian ('1,50,000.00', '10,00,000.50') grouping formats.
    Rejects malformed grouping, NaN, Infinity, booleans, and invalid numeric strings.
    """
    if isinstance(val, bool):
        raise InvalidOperation("Boolean value cannot be converted to money Decimal.")

    if isinstance(val, Decimal):
        if val.is_nan() or val.is_infinite():
            raise InvalidOperation("NaN or Infinite Decimal is not allowed.")
        return val

    if isinstance(val, int):
        return Decimal(val)

    if isinstance(val, float):
        if math.isnan(val) or math.isinf(val):
            raise InvalidOperation("NaN or Infinity float is not allowed.")
        return Decimal(str(val))

    if isinstance(val, str):
        cleaned = val.strip()
        if not cleaned:
            raise InvalidOperation("Empty numeric string.")

        lower_cleaned = cleaned.lower()
        if "nan" in lower_cleaned or "inf" in lower_cleaned:
            raise InvalidOperation("NaN or Infinity string is not allowed.")

        sign = ""
        if cleaned[0] in ("+", "-"):
            sign = cleaned[0]
            cleaned = cleaned[1:]

        if not cleaned:
            raise InvalidOperation("Sign without numeric digits.")

        if "." in cleaned:
            parts = cleaned.split(".")
            if len(parts) != 2:
                raise InvalidOperation("Multiple decimal points in number string.")
            int_part, dec_part = parts
            if not DECIMAL_PART_RE.match(dec_part):
                raise InvalidOperation(
                    f"Invalid fractional digits in number string: {val!r}."
                )
        else:
            int_part = cleaned
            dec_part = None

        if "," in int_part:
            if not (
                INTERNATIONAL_GROUPING_RE.match(int_part)
                or INDIAN_GROUPING_RE.match(int_part)
            ):
                raise InvalidOperation(
                    f"Malformed comma grouping in number string: {val!r}."
                )
            clean_int = int_part.replace(",", "")
        else:
            if not PLAIN_INTEGER_RE.match(int_part):
                raise InvalidOperation(
                    f"Invalid integer part in number string: {val!r}."
                )
            clean_int = int_part

        clean_str = (
            f"{sign}{clean_int}.{dec_part}"
            if dec_part is not None
            else f"{sign}{clean_int}"
        )
        d = Decimal(clean_str)
        if d.is_nan() or d.is_infinite():
            raise InvalidOperation("NaN or Infinite Decimal is not allowed.")
        return d

    raise InvalidOperation(f"Unsupported type {type(val)!r} for Decimal conversion.")


def _is_valid_source_row(val: Any) -> bool:
    """Check if val is a valid positive integer representing a 1-based source row."""
    return isinstance(val, int) and not isinstance(val, bool) and val >= 1


def _get_source_metadata(
    statement_data: dict[str, Any],
) -> tuple[str | None, str | None]:
    """Extract document_id and sheet_name from statement source_metadata."""
    if not isinstance(statement_data, dict):
        return None, None
    metadata = statement_data.get("source_metadata")
    if isinstance(metadata, dict):
        return metadata.get("document_id"), metadata.get("sheet_name")
    return None, None


def _build_source_ref(
    document_id: str | None,
    sheet_name: str | None,
    source_rows: list[int],
    field_paths: list[str],
) -> list[dict[str, Any]]:
    """Build a list containing a single source_ref contract dictionary."""
    return [
        {
            "document_id": document_id,
            "sheet_name": sheet_name,
            "source_rows": source_rows,
            "field_paths": field_paths,
        }
    ]


def calculate_total_credit(statement_data: dict[str, Any]) -> dict[str, Any]:
    """Calculate total credit by summing non-negative credit fields from transactions.

    Traceability:
        - Only transactions with credit > 0 contribute to source_rows and field_paths.
        - Preserves document_id and sheet_name from source_metadata.
        - Validates source_row as a positive integer (>= 1) when present.

    Safety:
        - Never silently replaces missing, null, or invalid credit with zero.
        - Rejects NaN, Infinity, negative values, and malformed numeric strings.
        - If currency is missing, marks status='unavailable' while preserving source refs.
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

    if not isinstance(statement_data, dict) or "transactions" not in statement_data:
        return {
            "key": "total_credit",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "Missing required 'transactions' in statement data.",
            "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
        }

    transactions = statement_data.get("transactions")
    if transactions is None or not isinstance(transactions, list):
        return {
            "key": "total_credit",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "'transactions' must be a non-null list.",
            "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
        }

    total_credit = Decimal("0")
    source_rows: list[int] = []
    field_paths: list[str] = []

    for idx, tx in enumerate(transactions):
        if not isinstance(tx, dict):
            return {
                "key": "total_credit",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} must be a dictionary.",
                "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
            }

        if "source_row" in tx and tx["source_row"] is not None:
            sr = tx["source_row"]
            if not _is_valid_source_row(sr):
                return {
                    "key": "total_credit",
                    "value": None,
                    "unit": currency,
                    "status": STATUS_UNAVAILABLE,
                    "reason": (
                        f"Transaction at index {idx} has invalid source_row: {sr!r} "
                        "(must be a positive integer >= 1)."
                    ),
                    "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
                    "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
                }

        if "credit" not in tx or tx["credit"] is None:
            source_row_info = (
                f" (source_row: {tx.get('source_row')})"
                if tx.get("source_row") is not None
                else ""
            )
            return {
                "key": "total_credit",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx}{source_row_info} is missing required 'credit' field.",
                "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
            }

        try:
            credit_amount = _to_decimal(tx["credit"])
        except (InvalidOperation, TypeError):
            return {
                "key": "total_credit",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} has invalid non-numeric credit: {tx['credit']!r}.",
                "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
            }

        if credit_amount < Decimal("0"):
            return {
                "key": "total_credit",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} has negative credit magnitude: {tx['credit']}.",
                "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
            }

        if credit_amount > Decimal("0"):
            total_credit += credit_amount
            field_paths.append(f"transactions[{idx}].credit")
            if tx.get("source_row") is not None:
                source_rows.append(tx["source_row"])

    if currency is None:
        return {
            "key": "total_credit",
            "value": None,
            "unit": None,
            "status": STATUS_UNAVAILABLE,
            "reason": WARNING_MISSING_CURRENCY,
            "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, source_rows, field_paths
            ),
        }

    return {
        "key": "total_credit",
        "value": total_credit,
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": None,
        "calculation_id": CALCULATION_ID_TOTAL_CREDIT,
        "source_refs": _build_source_ref(doc_id, sheet_name, source_rows, field_paths),
    }


def calculate_total_debit(statement_data: dict[str, Any]) -> dict[str, Any]:
    """Calculate total debit by summing non-negative debit fields from transactions.

    Traceability:
        - Only transactions with debit > 0 contribute to source_rows and field_paths.
        - Preserves document_id and sheet_name from source_metadata.
        - Validates source_row as a positive integer (>= 1) when present.

    Safety:
        - Never silently replaces missing, null, or invalid debit with zero.
        - Rejects NaN, Infinity, negative values, and malformed numeric strings.
        - If currency is missing, marks status='unavailable' while preserving source refs.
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

    if not isinstance(statement_data, dict) or "transactions" not in statement_data:
        return {
            "key": "total_debit",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "Missing required 'transactions' in statement data.",
            "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
        }

    transactions = statement_data.get("transactions")
    if transactions is None or not isinstance(transactions, list):
        return {
            "key": "total_debit",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "'transactions' must be a non-null list.",
            "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
        }

    total_debit = Decimal("0")
    source_rows: list[int] = []
    field_paths: list[str] = []

    for idx, tx in enumerate(transactions):
        if not isinstance(tx, dict):
            return {
                "key": "total_debit",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} must be a dictionary.",
                "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
            }

        if "source_row" in tx and tx["source_row"] is not None:
            sr = tx["source_row"]
            if not _is_valid_source_row(sr):
                return {
                    "key": "total_debit",
                    "value": None,
                    "unit": currency,
                    "status": STATUS_UNAVAILABLE,
                    "reason": (
                        f"Transaction at index {idx} has invalid source_row: {sr!r} "
                        "(must be a positive integer >= 1)."
                    ),
                    "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
                    "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
                }

        if "debit" not in tx or tx["debit"] is None:
            source_row_info = (
                f" (source_row: {tx.get('source_row')})"
                if tx.get("source_row") is not None
                else ""
            )
            return {
                "key": "total_debit",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx}{source_row_info} is missing required 'debit' field.",
                "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
            }

        try:
            debit_amount = _to_decimal(tx["debit"])
        except (InvalidOperation, TypeError):
            return {
                "key": "total_debit",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} has invalid non-numeric debit: {tx['debit']!r}.",
                "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
            }

        if debit_amount < Decimal("0"):
            return {
                "key": "total_debit",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} has negative debit magnitude: {tx['debit']}.",
                "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
            }

        if debit_amount > Decimal("0"):
            total_debit += debit_amount
            field_paths.append(f"transactions[{idx}].debit")
            if tx.get("source_row") is not None:
                source_rows.append(tx["source_row"])

    if currency is None:
        return {
            "key": "total_debit",
            "value": None,
            "unit": None,
            "status": STATUS_UNAVAILABLE,
            "reason": WARNING_MISSING_CURRENCY,
            "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, source_rows, field_paths
            ),
        }

    return {
        "key": "total_debit",
        "value": total_debit,
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": None,
        "calculation_id": CALCULATION_ID_TOTAL_DEBIT,
        "source_refs": _build_source_ref(doc_id, sheet_name, source_rows, field_paths),
    }


def calculate_net_cash_flow(
    statement_data: dict[str, Any],
    total_credit_metric: dict[str, Any] | None = None,
    total_debit_metric: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Calculate net cash flow = total_credit - total_debit.

    Traceability:
        - Combines source_rows from both contributing credit and debit transactions.
        - Preserves field_paths from credit followed by debit.

    Safety:
        - If either credit or debit is unavailable, net cash flow is marked unavailable.
        - If currency is missing, marked unavailable with the unconfirmed units warning.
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

    if total_credit_metric is None:
        total_credit_metric = calculate_total_credit(statement_data)
    if total_debit_metric is None:
        total_debit_metric = calculate_total_debit(statement_data)

    # Aggregate contributing source rows (preserving unique sorted order)
    credit_refs = total_credit_metric.get("source_refs", [{}])[0]
    debit_refs = total_debit_metric.get("source_refs", [{}])[0]

    credit_rows = credit_refs.get("source_rows", [])
    debit_rows = debit_refs.get("source_rows", [])
    combined_rows = sorted(list(dict.fromkeys(credit_rows + debit_rows)))

    credit_paths = credit_refs.get("field_paths", [])
    debit_paths = debit_refs.get("field_paths", [])
    combined_paths = list(dict.fromkeys(credit_paths + debit_paths))

    if currency is None:
        return {
            "key": "net_cash_flow",
            "value": None,
            "unit": None,
            "status": STATUS_UNAVAILABLE,
            "reason": WARNING_MISSING_CURRENCY,
            "calculation_id": CALCULATION_ID_NET_CASH_FLOW,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, combined_rows, combined_paths
            ),
        }

    if (
        total_credit_metric.get("status") != STATUS_AVAILABLE
        or total_debit_metric.get("status") != STATUS_AVAILABLE
    ):
        reasons = []
        if total_credit_metric.get("reason"):
            reasons.append(f"total_credit: {total_credit_metric['reason']}")
        if total_debit_metric.get("reason"):
            reasons.append(f"total_debit: {total_debit_metric['reason']}")
        reason_msg = "Net cash flow unavailable: " + (
            "; ".join(reasons) if reasons else "underlying metrics unavailable."
        )
        return {
            "key": "net_cash_flow",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": reason_msg,
            "calculation_id": CALCULATION_ID_NET_CASH_FLOW,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, combined_rows, combined_paths
            ),
        }

    credit_val: Decimal = total_credit_metric["value"]
    debit_val: Decimal = total_debit_metric["value"]
    net_val = credit_val - debit_val

    return {
        "key": "net_cash_flow",
        "value": net_val,
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": None,
        "calculation_id": CALCULATION_ID_NET_CASH_FLOW,
        "source_refs": _build_source_ref(
            doc_id, sheet_name, combined_rows, combined_paths
        ),
    }


def calculate_opening_balance(statement_data: dict[str, Any]) -> dict[str, Any]:
    """Calculate and validate the statement opening balance.

    Traceability:
        - Uses source_locations.opening_balance to identify source_row if available.
        - Preserves document_id and sheet_name from source_metadata.
        - field_paths: ["opening_balance"].

    Safety:
        - Never silently replaces missing or null opening_balance with zero.
        - Rejects NaN, Infinity, booleans, and malformed numeric strings.
        - If currency is missing, marks status='unavailable' with the unconfirmed units warning.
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

    source_rows: list[int] = []
    field_paths: list[str] = ["opening_balance"]

    if not isinstance(statement_data, dict):
        return {
            "key": "opening_balance",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "Invalid statement data type (expected dict).",
            "calculation_id": CALCULATION_ID_OPENING_BALANCE,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], field_paths),
        }

    # Validate source_locations if present
    if (
        "source_locations" in statement_data
        and statement_data["source_locations"] is not None
    ):
        source_locations = statement_data["source_locations"]
        if not isinstance(source_locations, dict):
            return {
                "key": "opening_balance",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": (
                    f"Expected 'source_locations' to be a dict, got {type(source_locations).__name__}."
                ),
                "calculation_id": CALCULATION_ID_OPENING_BALANCE,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], field_paths),
            }

        opening_loc = source_locations.get("opening_balance")
        if opening_loc is not None:
            if not isinstance(opening_loc, dict):
                return {
                    "key": "opening_balance",
                    "value": None,
                    "unit": currency,
                    "status": STATUS_UNAVAILABLE,
                    "reason": (
                        "Expected 'source_locations.opening_balance' to be a dict, "
                        f"got {type(opening_loc).__name__}."
                    ),
                    "calculation_id": CALCULATION_ID_OPENING_BALANCE,
                    "source_refs": _build_source_ref(
                        doc_id, sheet_name, [], field_paths
                    ),
                }
            if "source_row" in opening_loc and opening_loc["source_row"] is not None:
                sr = opening_loc["source_row"]
                if not _is_valid_source_row(sr):
                    return {
                        "key": "opening_balance",
                        "value": None,
                        "unit": currency,
                        "status": STATUS_UNAVAILABLE,
                        "reason": (
                            f"Invalid 'source_row' in source_locations.opening_balance: {sr!r} "
                            "(must be a positive integer >= 1)."
                        ),
                        "calculation_id": CALCULATION_ID_OPENING_BALANCE,
                        "source_refs": _build_source_ref(
                            doc_id, sheet_name, [], field_paths
                        ),
                    }
                source_rows = [sr]

    if (
        "opening_balance" not in statement_data
        or statement_data["opening_balance"] is None
    ):
        return {
            "key": "opening_balance",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "Missing required 'opening_balance' in statement data.",
            "calculation_id": CALCULATION_ID_OPENING_BALANCE,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, source_rows, field_paths
            ),
        }

    try:
        opening_balance = _to_decimal(statement_data["opening_balance"])
    except (InvalidOperation, TypeError):
        return {
            "key": "opening_balance",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": f"Invalid non-numeric 'opening_balance': {statement_data['opening_balance']!r}.",
            "calculation_id": CALCULATION_ID_OPENING_BALANCE,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, source_rows, field_paths
            ),
        }

    if currency is None:
        return {
            "key": "opening_balance",
            "value": None,
            "unit": None,
            "status": STATUS_UNAVAILABLE,
            "reason": WARNING_MISSING_CURRENCY,
            "calculation_id": CALCULATION_ID_OPENING_BALANCE,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, source_rows, field_paths
            ),
        }

    return {
        "key": "opening_balance",
        "value": opening_balance,
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": None,
        "calculation_id": CALCULATION_ID_OPENING_BALANCE,
        "source_refs": _build_source_ref(doc_id, sheet_name, source_rows, field_paths),
    }


def calculate_closing_balance(statement_data: dict[str, Any]) -> dict[str, Any]:
    """Calculate and validate the statement closing balance.

    Traceability:
        - Uses source_locations.closing_balance to identify source_row if available.
        - Preserves document_id and sheet_name from source_metadata.
        - field_paths: ["closing_balance"].

    Safety:
        - Never silently replaces missing or null closing_balance with zero.
        - Rejects NaN, Infinity, booleans, and malformed numeric strings.
        - If currency is missing, marks status='unavailable' with the unconfirmed units warning.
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

    source_rows: list[int] = []
    field_paths: list[str] = ["closing_balance"]

    if not isinstance(statement_data, dict):
        return {
            "key": "closing_balance",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "Invalid statement data type (expected dict).",
            "calculation_id": CALCULATION_ID_CLOSING_BALANCE,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], field_paths),
        }

    # Validate source_locations if present
    if (
        "source_locations" in statement_data
        and statement_data["source_locations"] is not None
    ):
        source_locations = statement_data["source_locations"]
        if not isinstance(source_locations, dict):
            return {
                "key": "closing_balance",
                "value": None,
                "unit": currency,
                "status": STATUS_UNAVAILABLE,
                "reason": (
                    f"Expected 'source_locations' to be a dict, got {type(source_locations).__name__}."
                ),
                "calculation_id": CALCULATION_ID_CLOSING_BALANCE,
                "source_refs": _build_source_ref(doc_id, sheet_name, [], field_paths),
            }

        closing_loc = source_locations.get("closing_balance")
        if closing_loc is not None:
            if not isinstance(closing_loc, dict):
                return {
                    "key": "closing_balance",
                    "value": None,
                    "unit": currency,
                    "status": STATUS_UNAVAILABLE,
                    "reason": (
                        "Expected 'source_locations.closing_balance' to be a dict, "
                        f"got {type(closing_loc).__name__}."
                    ),
                    "calculation_id": CALCULATION_ID_CLOSING_BALANCE,
                    "source_refs": _build_source_ref(
                        doc_id, sheet_name, [], field_paths
                    ),
                }
            if "source_row" in closing_loc and closing_loc["source_row"] is not None:
                sr = closing_loc["source_row"]
                if not _is_valid_source_row(sr):
                    return {
                        "key": "closing_balance",
                        "value": None,
                        "unit": currency,
                        "status": STATUS_UNAVAILABLE,
                        "reason": (
                            f"Invalid 'source_row' in source_locations.closing_balance: {sr!r} "
                            "(must be a positive integer >= 1)."
                        ),
                        "calculation_id": CALCULATION_ID_CLOSING_BALANCE,
                        "source_refs": _build_source_ref(
                            doc_id, sheet_name, [], field_paths
                        ),
                    }
                source_rows = [sr]

    if (
        "closing_balance" not in statement_data
        or statement_data["closing_balance"] is None
    ):
        return {
            "key": "closing_balance",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "Missing required 'closing_balance' in statement data.",
            "calculation_id": CALCULATION_ID_CLOSING_BALANCE,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, source_rows, field_paths
            ),
        }

    try:
        closing_balance = _to_decimal(statement_data["closing_balance"])
    except (InvalidOperation, TypeError):
        return {
            "key": "closing_balance",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": f"Invalid non-numeric 'closing_balance': {statement_data['closing_balance']!r}.",
            "calculation_id": CALCULATION_ID_CLOSING_BALANCE,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, source_rows, field_paths
            ),
        }

    if currency is None:
        return {
            "key": "closing_balance",
            "value": None,
            "unit": None,
            "status": STATUS_UNAVAILABLE,
            "reason": WARNING_MISSING_CURRENCY,
            "calculation_id": CALCULATION_ID_CLOSING_BALANCE,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, source_rows, field_paths
            ),
        }

    return {
        "key": "closing_balance",
        "value": closing_balance,
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": None,
        "calculation_id": CALCULATION_ID_CLOSING_BALANCE,
        "source_refs": _build_source_ref(doc_id, sheet_name, source_rows, field_paths),
    }


def calculate_balance_reconciliation(
    statement_data: dict[str, Any],
    total_credit_metric: dict[str, Any] | None = None,
    total_debit_metric: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Calculate balance reconciliation and verify equation:
    opening_balance + total_credit - total_debit = closing_balance.

    Value:
        Discrepancy difference = (opening_balance + total_credit - total_debit) - closing_balance.
        A difference of Decimal("0") indicates perfect balance.

    Traceability:
        - Points to opening_balance source_row, contributing transactions, and closing_balance source_row.
        - field_paths: ["opening_balance", ...transactions..., "closing_balance"].

    Safety:
        - Never silently replaces missing opening_balance or closing_balance with zero.
        - Rejects NaN, Infinity, and malformed numeric values.
        - Returns status='unavailable' when required balances are absent, malformed, or currency is unconfirmed.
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

    if not isinstance(statement_data, dict):
        return {
            "key": "balance_reconciliation",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "Invalid statement data type (expected dict).",
            "calculation_id": CALCULATION_ID_BALANCE_RECONCILIATION,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
        }

    # Validate opening_balance and closing_balance existence
    missing_balances = []
    if (
        "opening_balance" not in statement_data
        or statement_data["opening_balance"] is None
    ):
        missing_balances.append("opening_balance")
    if (
        "closing_balance" not in statement_data
        or statement_data["closing_balance"] is None
    ):
        missing_balances.append("closing_balance")

    if missing_balances:
        return {
            "key": "balance_reconciliation",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": f"Missing required balance field(s): {', '.join(missing_balances)}.",
            "calculation_id": CALCULATION_ID_BALANCE_RECONCILIATION,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
        }

    opening_metric = calculate_opening_balance(statement_data)
    if (
        opening_metric.get("status") != STATUS_AVAILABLE
        and opening_metric.get("reason") != WARNING_MISSING_CURRENCY
    ):
        return {
            "key": "balance_reconciliation",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": opening_metric["reason"],
            "calculation_id": CALCULATION_ID_BALANCE_RECONCILIATION,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
        }

    closing_metric = calculate_closing_balance(statement_data)
    if (
        closing_metric.get("status") != STATUS_AVAILABLE
        and closing_metric.get("reason") != WARNING_MISSING_CURRENCY
    ):
        return {
            "key": "balance_reconciliation",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": closing_metric["reason"],
            "calculation_id": CALCULATION_ID_BALANCE_RECONCILIATION,
            "source_refs": _build_source_ref(doc_id, sheet_name, [], []),
        }

    if total_credit_metric is None:
        total_credit_metric = calculate_total_credit(statement_data)
    if total_debit_metric is None:
        total_debit_metric = calculate_total_debit(statement_data)

    credit_refs = total_credit_metric.get("source_refs", [{}])[0]
    debit_refs = total_debit_metric.get("source_refs", [{}])[0]

    credit_rows = credit_refs.get("source_rows", [])
    debit_rows = debit_refs.get("source_rows", [])
    opening_rows = opening_metric.get("source_refs", [{}])[0].get("source_rows", [])
    closing_rows = closing_metric.get("source_refs", [{}])[0].get("source_rows", [])

    reconciliation_rows = sorted(
        list(dict.fromkeys(opening_rows + credit_rows + debit_rows + closing_rows))
    )

    credit_paths = credit_refs.get("field_paths", [])
    debit_paths = debit_refs.get("field_paths", [])
    reconciliation_paths = (
        ["opening_balance"]
        + list(dict.fromkeys(credit_paths + debit_paths))
        + ["closing_balance"]
    )

    if currency is None:
        return {
            "key": "balance_reconciliation",
            "value": None,
            "unit": None,
            "status": STATUS_UNAVAILABLE,
            "reason": WARNING_MISSING_CURRENCY,
            "calculation_id": CALCULATION_ID_BALANCE_RECONCILIATION,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, reconciliation_rows, reconciliation_paths
            ),
        }

    if (
        total_credit_metric.get("status") != STATUS_AVAILABLE
        or total_debit_metric.get("status") != STATUS_AVAILABLE
        or opening_metric.get("status") != STATUS_AVAILABLE
        or closing_metric.get("status") != STATUS_AVAILABLE
    ):
        return {
            "key": "balance_reconciliation",
            "value": None,
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": "Balance reconciliation unavailable because total_credit, total_debit, or balance inputs are unavailable.",
            "calculation_id": CALCULATION_ID_BALANCE_RECONCILIATION,
            "source_refs": _build_source_ref(
                doc_id, sheet_name, reconciliation_rows, reconciliation_paths
            ),
        }

    opening_balance: Decimal = opening_metric["value"]
    closing_balance: Decimal = closing_metric["value"]
    total_credit: Decimal = total_credit_metric["value"]
    total_debit: Decimal = total_debit_metric["value"]

    expected_closing = opening_balance + total_credit - total_debit
    difference = expected_closing - closing_balance

    reason = None
    if difference != Decimal("0"):
        reason = (
            f"Balance reconciliation mismatch: opening_balance ({opening_balance}) + "
            f"total_credit ({total_credit}) - total_debit ({total_debit}) = "
            f"{expected_closing}, but closing_balance is {closing_balance} "
            f"(difference: {difference})."
        )

    return {
        "key": "balance_reconciliation",
        "value": difference,
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": reason,
        "calculation_id": CALCULATION_ID_BALANCE_RECONCILIATION,
        "source_refs": _build_source_ref(
            doc_id, sheet_name, reconciliation_rows, reconciliation_paths
        ),
    }


def calculate_bank_kpis(
    statement_data: dict[str, Any],
    *,
    include_reconciliation_metric: bool = False,
    include_balance_metrics: bool = False,
) -> list[dict[str, Any]]:
    """Compute bank statement metrics (total credit, total debit, net cash flow, and optional balances/reconciliation)."""
    credit_metric = calculate_total_credit(statement_data)
    debit_metric = calculate_total_debit(statement_data)
    net_metric = calculate_net_cash_flow(statement_data, credit_metric, debit_metric)

    metrics = [credit_metric, debit_metric, net_metric]
    if include_balance_metrics:
        opening_metric = calculate_opening_balance(statement_data)
        closing_metric = calculate_closing_balance(statement_data)
        metrics.extend([opening_metric, closing_metric])
    if include_reconciliation_metric:
        recon_metric = calculate_balance_reconciliation(
            statement_data, credit_metric, debit_metric
        )
        metrics.append(recon_metric)

    return metrics


def analyze_bank_statement(
    statement_data: dict[str, Any],
    workspace_id: str | None = None,
    *,
    include_reconciliation_metric: bool = False,
    include_balance_metrics: bool = False,
) -> dict[str, Any]:
    """Execute complete bank statement analysis following the financial-analysis envelope contract.

    Envelope structure:
        - workspace_id: Provided UUID or workspace identifier.
        - document_type: "bank_statement".
        - currency: Statement currency code (e.g. "INR") or None.
        - reliability: "valid", "unreliable", or "insufficient_data".
        - metrics: List of calculated metric objects.
        - warnings: List of warning strings if reconciliation fails or data is incomplete.

    Reconciliation & Reliability Policy:
        Balance reconciliation (opening_balance + total_credit - total_debit = closing_balance)
        is intentionally calculated in all cases to determine the document's overall reliability
        status ("valid", "unreliable", or "insufficient_data") and generate warnings,
        even when include_reconciliation_metric=False.
        When currency is missing, sets reliability to 'insufficient_data' and adds
        'Missing statement currency; monetary units unconfirmed.' warning.
    """
    credit_metric = calculate_total_credit(statement_data)
    debit_metric = calculate_total_debit(statement_data)
    net_metric = calculate_net_cash_flow(statement_data, credit_metric, debit_metric)
    recon_metric = calculate_balance_reconciliation(
        statement_data, credit_metric, debit_metric
    )

    raw_currency = (
        statement_data.get("currency") if isinstance(statement_data, dict) else None
    )
    currency = raw_currency if _is_valid_currency(raw_currency) else None

    warnings: list[str] = []

    if currency is None:
        warnings.append(WARNING_MISSING_CURRENCY)

    # Assess reliability and warnings
    if (
        currency is None
        or credit_metric.get("status") != STATUS_AVAILABLE
        or debit_metric.get("status") != STATUS_AVAILABLE
        or net_metric.get("status") != STATUS_AVAILABLE
        or recon_metric.get("status") != STATUS_AVAILABLE
    ):
        reliability = RELIABILITY_INSUFFICIENT_DATA
        for m in (credit_metric, debit_metric, net_metric, recon_metric):
            if (
                m.get("status") != STATUS_AVAILABLE
                and m.get("reason")
                and m["reason"] != WARNING_MISSING_CURRENCY
                and m["reason"] not in warnings
            ):
                warnings.append(m["reason"])
    elif recon_metric.get("value") != Decimal("0"):
        reliability = RELIABILITY_UNRELIABLE
        if recon_metric.get("reason") and recon_metric["reason"] not in warnings:
            warnings.append(recon_metric["reason"])
    else:
        reliability = RELIABILITY_VALID

    metrics = [credit_metric, debit_metric, net_metric]
    if include_balance_metrics:
        opening_metric = calculate_opening_balance(statement_data)
        closing_metric = calculate_closing_balance(statement_data)
        metrics.extend([opening_metric, closing_metric])
    if include_reconciliation_metric:
        metrics.append(recon_metric)

    resolved_workspace_id = (
        workspace_id
        if workspace_id is not None
        else (
            statement_data.get("workspace_id")
            if isinstance(statement_data, dict)
            else None
        )
    )

    return {
        "workspace_id": resolved_workspace_id,
        "document_type": "bank_statement",
        "currency": currency,
        "reliability": reliability,
        "metrics": metrics,
        "warnings": warnings,
    }


def serialize_analysis_result(analysis_result: dict[str, Any]) -> dict[str, Any]:
    """Convert Decimal metric values in an analysis result dict to JSON numbers.

    Converts integral Decimals to int (e.g. Decimal("5000") -> 5000) and
    fractional Decimals to float (e.g. Decimal("50.25") -> 50.25) to preserve
    the agreed numeric JSON contract when served by FastAPI or Pydantic.
    """
    if not isinstance(analysis_result, dict):
        return analysis_result

    serialized = dict(analysis_result)
    metrics = serialized.get("metrics")
    if isinstance(metrics, list):
        serialized_metrics = []
        for m in metrics:
            if isinstance(m, dict):
                m_copy = dict(m)
                val = m_copy.get("value")
                if isinstance(val, Decimal):
                    m_copy["value"] = int(val) if val % 1 == 0 else float(val)
                serialized_metrics.append(m_copy)
            else:
                serialized_metrics.append(m)
        serialized["metrics"] = serialized_metrics

    return serialized


def _parse_transaction_date(val: Any) -> date | None:
    """Parse transaction date supporting date, datetime, and common date strings."""
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    if isinstance(val, str):
        cleaned = val.strip()
        if not cleaned:
            return None
        try:
            if "T" in cleaned or " " in cleaned:
                return datetime.fromisoformat(cleaned.replace("Z", "")).date()
            return date.fromisoformat(cleaned)
        except ValueError:
            pass
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y/%m/%d"):
            try:
                return datetime.strptime(cleaned, fmt).date()
            except ValueError:
                continue
    return None


def _generate_month_sequence(
    start_year: int, start_month: int, end_year: int, end_month: int
) -> list[str]:
    """Generate chronological list of 'YYYY-MM' strings between start and end inclusive."""
    months = []
    y, m = start_year, start_month
    while (y < end_year) or (y == end_year and m <= end_month):
        months.append(f"{y:04d}-{m:02d}")
        m += 1
        if m > 12:
            m = 1
            y += 1
    return months


def calculate_monthly_cash_flow(statement_data: dict[str, Any]) -> dict[str, Any]:
    """Calculate monthly cash flow metrics, gap-month filling, and month-over-month changes.

    Calculations:
        - Groups transactions by calendar month (YYYY-MM).
        - Generates the complete contiguous sequence of calendar months between the
          first and last transaction, filling gap months with zero values.
        - For each month, calculates total_credit, total_debit, and net_cash_flow.
        - Calculates month-over-month (MoM) credit, debit, and net cash flow changes
          between consecutive calendar months.
        - Identifies highest-income month and highest-expense month (ties broken
          deterministically by selecting the earliest calendar month).
        - Calculates average monthly expenses across the complete calendar-month span.

    Traceability:
        - Only transactions with credit > 0 or debit > 0 contribute to source_rows and field_paths.
        - Month-over-month comparisons combine unique sorted source_rows from both months.
        - Preserves document_id and sheet_name from source_metadata.

    Safety:
        - Rejects missing, null, or unparseable transaction dates (returns status='unavailable').
        - Supports date objects, datetime objects, and ISO date strings.
        - Handles empty statements safely without division-by-zero errors.
        - If currency is missing, marks status='unavailable' with WARNING_MISSING_CURRENCY
          while preserving all calculated source references and monthly breakdowns.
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
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": "Missing required 'transactions' in statement data.",
            "currency": currency,
            "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
            "period_covered": None,
            "months": [],
            "month_over_month_changes": [],
            "highest_income_month": None,
            "highest_expense_month": None,
            "average_monthly_expenses": None,
            "summary": {
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
            },
            "source_refs": empty_refs,
        }

    transactions = statement_data.get("transactions")
    if transactions is None or not isinstance(transactions, list):
        return {
            "status": STATUS_UNAVAILABLE,
            "reason": "'transactions' must be a non-null list.",
            "currency": currency,
            "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
            "period_covered": None,
            "months": [],
            "month_over_month_changes": [],
            "highest_income_month": None,
            "highest_expense_month": None,
            "average_monthly_expenses": None,
            "summary": {
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
            },
            "source_refs": empty_refs,
        }

    parsed_transactions = []
    for idx, tx in enumerate(transactions):
        if not isinstance(tx, dict):
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} must be a dictionary.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        source_row_info = (
            f" (source_row: {tx.get('source_row')})"
            if tx.get("source_row") is not None
            else ""
        )

        if "source_row" in tx and tx["source_row"] is not None:
            sr = tx["source_row"]
            if not _is_valid_source_row(sr):
                return {
                    "status": STATUS_UNAVAILABLE,
                    "reason": (
                        f"Transaction at index {idx} has invalid source_row: {sr!r} "
                        "(must be a positive integer >= 1)."
                    ),
                    "currency": currency,
                    "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                    "period_covered": None,
                    "months": [],
                    "month_over_month_changes": [],
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                    "summary": {
                        "highest_income_month": None,
                        "highest_expense_month": None,
                        "average_monthly_expenses": None,
                    },
                    "source_refs": empty_refs,
                }

        if "credit" not in tx or tx["credit"] is None:
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx}{source_row_info} is missing required 'credit' field.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        try:
            credit_amount = _to_decimal(tx["credit"])
        except (InvalidOperation, TypeError):
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} has invalid non-numeric credit: {tx['credit']!r}.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        if credit_amount < Decimal("0"):
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} has negative credit magnitude: {tx['credit']}.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        if "debit" not in tx or tx["debit"] is None:
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx}{source_row_info} is missing required 'debit' field.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        try:
            debit_amount = _to_decimal(tx["debit"])
        except (InvalidOperation, TypeError):
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} has invalid non-numeric debit: {tx['debit']!r}.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        if debit_amount < Decimal("0"):
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx} has negative debit magnitude: {tx['debit']}.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        if "date" not in tx or tx["date"] is None:
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx}{source_row_info} is missing required 'date' field.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        parsed_date = _parse_transaction_date(tx["date"])
        if parsed_date is None:
            return {
                "status": STATUS_UNAVAILABLE,
                "reason": f"Transaction at index {idx}{source_row_info} has invalid date format: {tx['date']!r}.",
                "currency": currency,
                "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
                "period_covered": None,
                "months": [],
                "month_over_month_changes": [],
                "highest_income_month": None,
                "highest_expense_month": None,
                "average_monthly_expenses": None,
                "summary": {
                    "highest_income_month": None,
                    "highest_expense_month": None,
                    "average_monthly_expenses": None,
                },
                "source_refs": empty_refs,
            }

        parsed_transactions.append((idx, tx, parsed_date, credit_amount, debit_amount))

    if not parsed_transactions:
        empty_income_summary = {
            "month": None,
            "amount": Decimal("0"),
            "source_refs": empty_refs,
        }
        empty_expense_summary = {
            "month": None,
            "amount": Decimal("0"),
            "source_refs": empty_refs,
        }
        empty_average_summary = {
            "value": Decimal("0"),
            "month_count": 0,
            "source_refs": empty_refs,
        }
        status = STATUS_AVAILABLE if currency is not None else STATUS_UNAVAILABLE
        reason = None if currency is not None else WARNING_MISSING_CURRENCY

        return {
            "status": status,
            "reason": reason,
            "currency": currency,
            "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
            "period_covered": None,
            "months": [],
            "month_over_month_changes": [],
            "highest_income_month": empty_income_summary,
            "highest_expense_month": empty_expense_summary,
            "average_monthly_expenses": empty_average_summary,
            "summary": {
                "highest_income_month": empty_income_summary,
                "highest_expense_month": empty_expense_summary,
                "average_monthly_expenses": empty_average_summary,
            },
            "source_refs": empty_refs,
        }

    # Determine earliest and latest transaction dates
    min_date = min(pt[2] for pt in parsed_transactions)
    max_date = max(pt[2] for pt in parsed_transactions)
    month_sequence = _generate_month_sequence(
        min_date.year, min_date.month, max_date.year, max_date.month
    )

    # Initialize monthly buckets for all calendar months in range
    buckets: dict[str, dict[str, Any]] = {
        m: {
            "month": m,
            "total_credit": Decimal("0"),
            "total_debit": Decimal("0"),
            "transaction_count": 0,
            "source_rows": [],
            "credit_paths": [],
            "debit_paths": [],
            "credit_rows": [],
            "debit_rows": [],
        }
        for m in month_sequence
    }

    all_source_rows: list[int] = []
    all_field_paths: list[str] = []

    for idx, tx, p_date, cr, dr in parsed_transactions:
        m_key = f"{p_date.year:04d}-{p_date.month:02d}"
        b = buckets[m_key]
        b["transaction_count"] += 1
        sr = tx.get("source_row")

        if cr > Decimal("0"):
            b["total_credit"] += cr
            b["credit_paths"].append(f"transactions[{idx}].credit")
            all_field_paths.append(f"transactions[{idx}].credit")
            if sr is not None:
                b["credit_rows"].append(sr)
                b["source_rows"].append(sr)
                all_source_rows.append(sr)

        if dr > Decimal("0"):
            b["total_debit"] += dr
            b["debit_paths"].append(f"transactions[{idx}].debit")
            all_field_paths.append(f"transactions[{idx}].debit")
            if sr is not None:
                b["debit_rows"].append(sr)
                b["source_rows"].append(sr)
                all_source_rows.append(sr)

    # Build monthly breakdown in strict chronological sequence
    months_list: list[dict[str, Any]] = []
    for m in month_sequence:
        b = buckets[m]
        net_cash_flow = b["total_credit"] - b["total_debit"]
        s_rows = sorted(list(dict.fromkeys(b["source_rows"])))
        f_paths = list(dict.fromkeys(b["credit_paths"] + b["debit_paths"]))
        months_list.append(
            {
                "month": m,
                "total_credit": b["total_credit"],
                "total_debit": b["total_debit"],
                "net_cash_flow": net_cash_flow,
                "transaction_count": b["transaction_count"],
                "source_refs": _build_source_ref(doc_id, sheet_name, s_rows, f_paths),
            }
        )

    # Compute month-over-month changes between consecutive calendar months
    mom_changes: list[dict[str, Any]] = []
    for i in range(1, len(months_list)):
        prev_m = months_list[i - 1]
        curr_m = months_list[i]
        cr_change = curr_m["total_credit"] - prev_m["total_credit"]
        dr_change = curr_m["total_debit"] - prev_m["total_debit"]
        net_change = curr_m["net_cash_flow"] - prev_m["net_cash_flow"]

        prev_rows = prev_m["source_refs"][0]["source_rows"]
        curr_rows = curr_m["source_refs"][0]["source_rows"]
        combined_rows = sorted(list(dict.fromkeys(prev_rows + curr_rows)))

        prev_paths = prev_m["source_refs"][0]["field_paths"]
        curr_paths = curr_m["source_refs"][0]["field_paths"]
        combined_paths = list(dict.fromkeys(prev_paths + curr_paths))

        mom_changes.append(
            {
                "from_month": prev_m["month"],
                "to_month": curr_m["month"],
                "credit_change": cr_change,
                "debit_change": dr_change,
                "net_cash_flow_change": net_change,
                "source_refs": _build_source_ref(
                    doc_id, sheet_name, combined_rows, combined_paths
                ),
            }
        )

    # Identify highest-income month (strict > ensures earliest month is chosen on tie)
    highest_income_m = months_list[0]
    for m_entry in months_list[1:]:
        if m_entry["total_credit"] > highest_income_m["total_credit"]:
            highest_income_m = m_entry

    h_inc_bucket = buckets[highest_income_m["month"]]
    h_inc_rows = sorted(list(dict.fromkeys(h_inc_bucket["credit_rows"])))
    h_inc_paths = list(dict.fromkeys(h_inc_bucket["credit_paths"]))
    highest_income_summary = {
        "month": highest_income_m["month"],
        "amount": highest_income_m["total_credit"],
        "source_refs": _build_source_ref(doc_id, sheet_name, h_inc_rows, h_inc_paths),
    }

    # Identify highest-expense month (strict > ensures earliest month is chosen on tie)
    highest_expense_m = months_list[0]
    for m_entry in months_list[1:]:
        if m_entry["total_debit"] > highest_expense_m["total_debit"]:
            highest_expense_m = m_entry

    h_exp_bucket = buckets[highest_expense_m["month"]]
    h_exp_rows = sorted(list(dict.fromkeys(h_exp_bucket["debit_rows"])))
    h_exp_paths = list(dict.fromkeys(h_exp_bucket["debit_paths"]))
    highest_expense_summary = {
        "month": highest_expense_m["month"],
        "amount": highest_expense_m["total_debit"],
        "source_refs": _build_source_ref(doc_id, sheet_name, h_exp_rows, h_exp_paths),
    }

    # Calculate average monthly expenses across all calendar months in span
    total_expenses = sum((m["total_debit"] for m in months_list), Decimal("0"))
    month_count = len(month_sequence)
    avg_expenses = (
        total_expenses / Decimal(month_count) if month_count > 0 else Decimal("0")
    )

    all_debit_rows = sorted(
        list(
            dict.fromkeys(sr for m in month_sequence for sr in buckets[m]["debit_rows"])
        )
    )
    all_debit_paths = list(
        dict.fromkeys(p for m in month_sequence for p in buckets[m]["debit_paths"])
    )
    average_expenses_summary = {
        "value": avg_expenses,
        "month_count": month_count,
        "source_refs": _build_source_ref(
            doc_id, sheet_name, all_debit_rows, all_debit_paths
        ),
    }

    period_covered = {
        "start_month": month_sequence[0],
        "end_month": month_sequence[-1],
        "month_count": month_count,
    }

    status = STATUS_AVAILABLE if currency is not None else STATUS_UNAVAILABLE
    reason = None if currency is not None else WARNING_MISSING_CURRENCY

    return {
        "status": status,
        "reason": reason,
        "currency": currency,
        "calculation_id": CALCULATION_ID_MONTHLY_CASH_FLOW,
        "period_covered": period_covered,
        "months": months_list,
        "month_over_month_changes": mom_changes,
        "highest_income_month": highest_income_summary,
        "highest_expense_month": highest_expense_summary,
        "average_monthly_expenses": average_expenses_summary,
        "summary": {
            "highest_income_month": highest_income_summary,
            "highest_expense_month": highest_expense_summary,
            "average_monthly_expenses": average_expenses_summary,
        },
        "source_refs": _build_source_ref(
            doc_id,
            sheet_name,
            sorted(list(dict.fromkeys(all_source_rows))),
            list(dict.fromkeys(all_field_paths)),
        ),
    }


def calculate_highest_income_month(statement_data: dict[str, Any]) -> dict[str, Any]:
    """Identify the month with the highest total credit.

    Ties are resolved deterministically by selecting the earliest calendar month.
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

    flow_result = calculate_monthly_cash_flow(statement_data)

    if flow_result.get("status") != STATUS_AVAILABLE:
        h_info = flow_result.get("highest_income_month") or {}
        refs = h_info.get("source_refs") or _build_source_ref(
            doc_id, sheet_name, [], []
        )
        return {
            "key": "highest_income_month",
            "value": None,
            "month": h_info.get("month"),
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": flow_result.get("reason"),
            "calculation_id": CALCULATION_ID_HIGHEST_INCOME_MONTH,
            "source_refs": refs,
        }

    h_info = flow_result["highest_income_month"]
    return {
        "key": "highest_income_month",
        "value": h_info["amount"],
        "month": h_info["month"],
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": None,
        "calculation_id": CALCULATION_ID_HIGHEST_INCOME_MONTH,
        "source_refs": h_info["source_refs"],
    }


def calculate_highest_expense_month(statement_data: dict[str, Any]) -> dict[str, Any]:
    """Identify the month with the highest total debit.

    Ties are resolved deterministically by selecting the earliest calendar month.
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

    flow_result = calculate_monthly_cash_flow(statement_data)

    if flow_result.get("status") != STATUS_AVAILABLE:
        h_info = flow_result.get("highest_expense_month") or {}
        refs = h_info.get("source_refs") or _build_source_ref(
            doc_id, sheet_name, [], []
        )
        return {
            "key": "highest_expense_month",
            "value": None,
            "month": h_info.get("month"),
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": flow_result.get("reason"),
            "calculation_id": CALCULATION_ID_HIGHEST_EXPENSE_MONTH,
            "source_refs": refs,
        }

    h_info = flow_result["highest_expense_month"]
    return {
        "key": "highest_expense_month",
        "value": h_info["amount"],
        "month": h_info["month"],
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": None,
        "calculation_id": CALCULATION_ID_HIGHEST_EXPENSE_MONTH,
        "source_refs": h_info["source_refs"],
    }


def calculate_average_monthly_expenses(
    statement_data: dict[str, Any],
) -> dict[str, Any]:
    """Calculate average monthly expenses across the contiguous calendar span.

    Divides total expenses by the total count of calendar months between the
    first and last transaction.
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

    flow_result = calculate_monthly_cash_flow(statement_data)

    if flow_result.get("status") != STATUS_AVAILABLE:
        avg_info = flow_result.get("average_monthly_expenses") or {}
        refs = avg_info.get("source_refs") or _build_source_ref(
            doc_id, sheet_name, [], []
        )
        return {
            "key": "average_monthly_expenses",
            "value": None,
            "month_count": avg_info.get("month_count", 0),
            "unit": currency,
            "status": STATUS_UNAVAILABLE,
            "reason": flow_result.get("reason"),
            "calculation_id": CALCULATION_ID_AVERAGE_MONTHLY_EXPENSES,
            "source_refs": refs,
        }

    avg_info = flow_result["average_monthly_expenses"]
    return {
        "key": "average_monthly_expenses",
        "value": avg_info["value"],
        "month_count": avg_info["month_count"],
        "unit": currency,
        "status": STATUS_AVAILABLE,
        "reason": None,
        "calculation_id": CALCULATION_ID_AVERAGE_MONTHLY_EXPENSES,
        "source_refs": avg_info["source_refs"],
    }
