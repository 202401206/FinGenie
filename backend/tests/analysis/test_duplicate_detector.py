"""Tests for duplicate transaction detector in bank statement analytics."""

import copy
import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.analysis import (
    CALCULATION_ID_DUPLICATE_DETECTOR,
    detect_duplicate_transactions,
)
from app.analysis.bank_kpis import (
    STATUS_AVAILABLE,
    STATUS_UNAVAILABLE,
    WARNING_MISSING_CURRENCY,
)

FIXTURES_DIR = Path(__file__).resolve().parents[3] / "contracts" / "examples"


@pytest.fixture
def synthetic_bank_statement() -> dict:
    """Load the shared synthetic bank statement contract example."""
    with open(FIXTURES_DIR / "bank-statement.json", encoding="utf-8") as f:
        return json.load(f)


@pytest.fixture
def base_statement() -> dict:
    """Return a clean base statement dictionary with INR currency and metadata."""
    return {
        "bank": "Demo Bank",
        "account_holder": "Test Account",
        "currency": "INR",
        "source_metadata": {
            "document_id": "10000000-0000-4000-8000-000000000001",
            "sheet_name": None,
        },
        "transactions": [],
    }


class TestDuplicateDetectorCoreMatching:
    """Tests covering core duplicate matching and description normalization."""

    def test_exact_duplicate_descriptions(self, base_statement: dict) -> None:
        """Transactions with identical descriptions, date, direction, and amount match with 1.0 score."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 500,
                "credit": 0,
                "source_row": 7,
            },
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 500,
                "credit": 0,
                "source_row": 8,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["reason"] is None
        assert result["currency"] == "INR"
        assert result["calculation_id"] == CALCULATION_ID_DUPLICATE_DETECTOR
        assert result["total_transactions_evaluated"] == 2
        assert result["duplicate_groups_count"] == 1
        assert result["duplicate_transactions_count"] == 2

        group = result["duplicate_groups"][0]
        assert group["group_id"] == "dup-group-1"
        assert group["date"] == "2026-01-10"
        assert group["direction"] == "debit"
        assert group["amount"] == Decimal("500")
        assert group["confidence_score"] == Decimal("1.0")
        assert group["description_similarity"] == Decimal("1.0")
        assert group["review_recommended"] is True
        assert len(group["transactions"]) == 2
        assert group["transactions"][0]["transaction_index"] == 0
        assert group["transactions"][1]["transaction_index"] == 1

    def test_case_differences(self, base_statement: dict) -> None:
        """Case variations in descriptions are normalized and match with 1.0 similarity."""
        base_statement["transactions"] = [
            {
                "date": "2026-02-01",
                "description": "SWIGGY BANGALORE",
                "debit": "350.50",
                "credit": "0",
                "source_row": 2,
            },
            {
                "date": "2026-02-01",
                "description": "swiggy bangalore",
                "debit": "350.50",
                "credit": "0",
                "source_row": 3,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 1
        group = result["duplicate_groups"][0]
        assert group["confidence_score"] == Decimal("1.0")
        assert group["description_similarity"] == Decimal("1.0")

    def test_punctuation_differences(self, base_statement: dict) -> None:
        """Punctuation variations (commas, dots, hyphens, underscores) normalize cleanly."""
        base_statement["transactions"] = [
            {
                "date": "2026-03-15",
                "description": "Amazon, Inc.",
                "debit": 1200,
                "credit": 0,
                "source_row": 10,
            },
            {
                "date": "2026-03-15",
                "description": "Amazon - Inc",
                "debit": 1200,
                "credit": 0,
                "source_row": 11,
            },
            {
                "date": "2026-03-15",
                "description": "Amazon_Inc",
                "debit": 1200,
                "credit": 0,
                "source_row": 12,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 1
        group = result["duplicate_groups"][0]
        assert len(group["transactions"]) == 3
        assert group["confidence_score"] == Decimal("1.0")
        assert group["description_similarity"] == Decimal("1.0")

    def test_extra_whitespace(self, base_statement: dict) -> None:
        """Leading, trailing, and repeated whitespace differences are normalized."""
        base_statement["transactions"] = [
            {
                "date": "2026-04-10",
                "description": "  Uber   India   Systems  ",
                "debit": 420,
                "credit": 0,
                "source_row": 15,
            },
            {
                "date": "2026-04-10",
                "description": "Uber India Systems",
                "debit": 420,
                "credit": 0,
                "source_row": 16,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 1
        group = result["duplicate_groups"][0]
        assert group["confidence_score"] == Decimal("1.0")
        assert group["description_similarity"] == Decimal("1.0")

    def test_similarity_at_or_above_85_percent(self, base_statement: dict) -> None:
        """Descriptions with similarity >= 85% form a duplicate group."""
        base_statement["transactions"] = [
            {
                "date": "2026-05-20",
                "description": "Netflix Subscription Mumbai IN",
                "debit": 649,
                "credit": 0,
                "source_row": 20,
            },
            {
                "date": "2026-05-20",
                "description": "Netflix Subscription Mumbai IND",
                "debit": 649,
                "credit": 0,
                "source_row": 21,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 1
        group = result["duplicate_groups"][0]
        assert group["confidence_score"] >= Decimal("0.85")
        assert group["description_similarity"] >= Decimal("0.85")

    def test_similarity_below_85_percent(self, base_statement: dict) -> None:
        """Descriptions with similarity < 85% do not form duplicate groups."""
        base_statement["transactions"] = [
            {
                "date": "2026-05-20",
                "description": "Netflix Family Subscription",
                "debit": 649,
                "credit": 0,
                "source_row": 20,
            },
            {
                "date": "2026-05-20",
                "description": "Spotify Premium Individual",
                "debit": 649,
                "credit": 0,
                "source_row": 21,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 0
        assert result["duplicate_transactions_count"] == 0
        assert result["duplicate_groups"] == []


class TestDuplicateDetectorPartitioningRules:
    """Tests ensuring strict partition separation across amounts, dates, and directions."""

    def test_mixed_numeric_representations(self, base_statement: dict) -> None:
        """Transactions with integer debit and string '500.00' match via Decimal normalization."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": "500.00",
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["duplicate_groups_count"] == 1
        assert result["duplicate_transactions_count"] == 2
        group = result["duplicate_groups"][0]
        assert group["amount"] == Decimal("500")
        assert group["transactions"][0]["amount"] == Decimal("500")
        assert group["transactions"][1]["amount"] == Decimal("500.00")
        assert group["transactions"][0]["source_row"] == 1
        assert group["transactions"][1]["source_row"] == 2

    def test_different_amounts(self, base_statement: dict) -> None:
        """Identical date and description with different amounts do not match."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 501,
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = detect_duplicate_transactions(base_statement)
        assert result["duplicate_groups_count"] == 0

    def test_different_dates(self, base_statement: dict) -> None:
        """Identical amount and description on different calendar dates do not match."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-11",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 500,
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = detect_duplicate_transactions(base_statement)
        assert result["duplicate_groups_count"] == 0

    def test_opposite_directions(self, base_statement: dict) -> None:
        """Credits and debits never match even if date, amount, and description are identical."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Transfer to / from Friend",
                "debit": 1000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Transfer to / from Friend",
                "debit": 0,
                "credit": 1000,
                "source_row": 2,
            },
        ]

        result = detect_duplicate_transactions(base_statement)
        assert result["duplicate_groups_count"] == 0


class TestDuplicateDetectorGroupingAndTopology:
    """Tests covering multi-group clustering, non-transitive clique guarantees, and determinism."""

    def test_multiple_duplicate_groups(self, base_statement: dict) -> None:
        """Multiple distinct duplicate groups receive sequential group IDs."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Coffee Shop Espresso",
                "debit": 250,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Coffee Shop Espresso",
                "debit": 250,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-15",
                "description": "Salary Credited",
                "debit": 0,
                "credit": 50000,
                "source_row": 3,
            },
            {
                "date": "2026-01-15",
                "description": "Salary Credited",
                "debit": 0,
                "credit": 50000,
                "source_row": 4,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 2
        assert result["duplicate_transactions_count"] == 4
        assert result["duplicate_groups"][0]["group_id"] == "dup-group-1"
        assert result["duplicate_groups"][0]["direction"] == "debit"
        assert result["duplicate_groups"][1]["group_id"] == "dup-group-2"
        assert result["duplicate_groups"][1]["direction"] == "credit"

    def test_groups_containing_three_or_more_transactions(
        self, base_statement: dict
    ) -> None:
        """A duplicate group can contain 3 or more transactions."""
        base_statement["transactions"] = [
            {
                "date": "2026-06-01",
                "description": "Monthly Cloud Server Hosting",
                "debit": 1500,
                "credit": 0,
                "source_row": 10,
            },
            {
                "date": "2026-06-01",
                "description": "Monthly Cloud Server Hosting",
                "debit": 1500,
                "credit": 0,
                "source_row": 11,
            },
            {
                "date": "2026-06-01",
                "description": "Monthly Cloud Server Hosting",
                "debit": 1500,
                "credit": 0,
                "source_row": 12,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 1
        assert result["duplicate_transactions_count"] == 3
        group = result["duplicate_groups"][0]
        assert len(group["transactions"]) == 3
        assert [t["transaction_index"] for t in group["transactions"]] == [0, 1, 2]

    def test_non_transitive_grouping(self, base_statement: dict) -> None:
        """Transactions A and C do not chain through B if A and C do not mutually meet threshold.

        A: 'Card Payment Vendor Alpha Store Mumbai'
        B: 'Card Payment Vendor Alpha Store'
        C: 'Card Payment Vendor Beta Store'

        Normalized:
        norm_A = 'card payment vendor alpha store mumbai'
        norm_B = 'card payment vendor alpha store'
        norm_C = 'card payment vendor beta store'

        sim(A, B) = 2 * 31 / (37 + 31) = 62 / 68 = 0.9118 (>= 0.85)
        sim(B, C) = 2 * 25 / (31 + 30) = 50 / 61 = 0.8197 (< 0.85)
        sim(A, C) = 2 * 25 / (37 + 30) = 50 / 67 = 0.7463 (< 0.85)
        """
        # Let's craft strings where A ~ B >= 0.85, B ~ C >= 0.85, but A ~ C < 0.85:
        # A: "abcdefghij 12345"
        # B: "abcdefghij"
        # C: "abcdefghij 67890"
        # norm_A len=16, norm_B len=10, norm_C len=16
        # sim(A, B): 2 * 10 / (16 + 10) = 20 / 26 = 0.7692 (too low for 0.85)
        # Let's use threshold=0.75 so:
        # sim(A, B) = 0.7692 (>= 0.75)
        # sim(B, C) = 0.7692 (>= 0.75)
        # sim(A, C): common is "abcdefghij " len=11 -> 2 * 11 / (16 + 16) = 22 / 32 = 0.6875 (< 0.75)
        base_statement["transactions"] = [
            {
                "date": "2026-07-01",
                "description": "abcdefghij 12345",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-07-01",
                "description": "abcdefghij",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-07-01",
                "description": "abcdefghij 67890",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_duplicate_transactions(
            base_statement, similarity_threshold=0.75
        )

        # A and B pair up into group 1.
        # C is NOT chained into [A, B] because sim(A, C) = 0.6875 < 0.75!
        assert result["duplicate_groups_count"] == 1
        group = result["duplicate_groups"][0]
        assert len(group["transactions"]) == 2
        assert [t["transaction_index"] for t in group["transactions"]] == [0, 1]

    def test_non_transitive_grouping_default_threshold(
        self, base_statement: dict
    ) -> None:
        """At default threshold (0.85), A ~ B and B ~ C do not transitively chain C if A !~ C."""
        # sim(A, B) = 0.8605 (>= 0.85)
        # sim(B, C) = 0.8706 (>= 0.85)
        # sim(A, C) = 0.8041 (< 0.85)
        desc_a = "Corporate Utility Electricity Payment Branch 1111"
        desc_b = "Corporate Utility Electricity Payment"
        desc_c = "Corporate Utility Electricity Payment Zone Omega"

        base_statement["transactions"] = [
            {
                "date": "2026-07-01",
                "description": desc_a,
                "debit": 1000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-07-01",
                "description": desc_b,
                "debit": 1000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-07-01",
                "description": desc_c,
                "debit": 1000,
                "credit": 0,
                "source_row": 3,
            },
        ]

        # Call without similarity_threshold to verify default 0.85
        result = detect_duplicate_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["total_transactions_evaluated"] == 3
        assert result["duplicate_groups_count"] == 1
        assert result["duplicate_transactions_count"] == 2
        group = result["duplicate_groups"][0]
        assert len(group["transactions"]) == 2
        matched_indices = [t["transaction_index"] for t in group["transactions"]]
        assert matched_indices == [0, 1]
        assert 2 not in matched_indices

    def test_deterministic_output(self, base_statement: dict) -> None:
        """Calling detect_duplicate_transactions multiple times returns identical results."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Item A",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Item A",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-12",
                "description": "Item B",
                "debit": 200,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-12",
                "description": "Item B",
                "debit": 200,
                "credit": 0,
                "source_row": 4,
            },
        ]

        run1 = detect_duplicate_transactions(base_statement)
        run2 = detect_duplicate_transactions(base_statement)

        assert run1 == run2

    def test_input_order_behavior(self, base_statement: dict) -> None:
        """Greedy matching processes transactions deterministically according to input order."""
        statement_forward = copy.deepcopy(base_statement)
        statement_forward["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Transaction Alpha",
                "debit": 50,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Transaction Alpha",
                "debit": 50,
                "credit": 0,
                "source_row": 2,
            },
        ]

        statement_reversed = copy.deepcopy(base_statement)
        statement_reversed["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Transaction Alpha",
                "debit": 50,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-10",
                "description": "Transaction Alpha",
                "debit": 50,
                "credit": 0,
                "source_row": 1,
            },
        ]

        res_forward = detect_duplicate_transactions(statement_forward)
        res_reversed = detect_duplicate_transactions(statement_reversed)

        assert res_forward["duplicate_groups_count"] == 1
        assert res_reversed["duplicate_groups_count"] == 1
        # In forward, source_row 1 is at index 0
        assert res_forward["duplicate_groups"][0]["transactions"][0]["source_row"] == 1
        # In reversed, source_row 2 is at index 0
        assert res_reversed["duplicate_groups"][0]["transactions"][0]["source_row"] == 2

    def test_package_exports(self) -> None:
        """Verify public function and calculation ID are exported in app.analysis.__all__."""
        import app.analysis as analysis_pkg

        assert "detect_duplicate_transactions" in analysis_pkg.__all__
        assert "CALCULATION_ID_DUPLICATE_DETECTOR" in analysis_pkg.__all__
        assert hasattr(analysis_pkg, "detect_duplicate_transactions")
        assert hasattr(analysis_pkg, "CALCULATION_ID_DUPLICATE_DETECTOR")
        assert (
            analysis_pkg.CALCULATION_ID_DUPLICATE_DETECTOR
            == "bank.duplicate_transactions.v1"
        )


class TestDuplicateDetectorDefensiveDataHandling:
    """Tests covering dirty data, missing fields, invalid types, and edge cases."""

    def test_empty_transaction_lists(self, base_statement: dict) -> None:
        """An empty transaction list returns available status with 0 counts."""
        base_statement["transactions"] = []

        result = detect_duplicate_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["reason"] is None
        assert result["total_transactions_evaluated"] == 0
        assert result["duplicate_groups_count"] == 0
        assert result["duplicate_transactions_count"] == 0
        assert result["duplicate_groups"] == []
        assert result["warnings"] == []
        assert result["source_refs"] == [
            {
                "document_id": "10000000-0000-4000-8000-000000000001",
                "sheet_name": None,
                "source_rows": [],
                "field_paths": [],
            }
        ]

    def test_missing_and_invalid_dates(self, base_statement: dict) -> None:
        """Transactions with missing or invalid dates are excluded with diagnostic warnings."""
        base_statement["transactions"] = [
            {
                "date": None,
                "description": "Missing date tx",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "not-a-date",
                "description": "Invalid date tx",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-10",
                "description": "Valid pair 1",
                "debit": 500,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-10",
                "description": "Valid pair 1",
                "debit": 500,
                "credit": 0,
                "source_row": 4,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["total_transactions_evaluated"] == 4
        assert result["duplicate_groups_count"] == 1
        assert len(result["warnings"]) == 2
        assert "missing required 'date' field" in result["warnings"][0]
        assert "invalid date" in result["warnings"][1]

    def test_missing_and_invalid_descriptions(self, base_statement: dict) -> None:
        """Transactions with missing, empty, or non-alphanumeric descriptions are excluded with warnings."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": None,
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "   ",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-10",
                "description": "---",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 0
        assert len(result["warnings"]) == 3
        assert "missing required 'description' field" in result["warnings"][0]
        assert "invalid description" in result["warnings"][1]
        assert "contains no alphanumeric characters" in result["warnings"][2]

    def test_missing_and_invalid_amounts(self, base_statement: dict) -> None:
        """Transactions with non-numeric, negative, or missing debit/credit are excluded with warnings."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Non numeric debit",
                "debit": "not_a_number",
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Negative credit",
                "debit": 0,
                "credit": -50,
                "source_row": 2,
            },
            {
                "date": "2026-01-10",
                "description": "Missing credit key",
                "debit": 100,
                "source_row": 3,
            },
            {
                "date": "2026-01-10",
                "description": "Missing debit key",
                "credit": 100,
                "source_row": 4,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 0
        assert len(result["warnings"]) == 4
        assert "invalid non-numeric debit" in result["warnings"][0]
        assert "negative credit magnitude" in result["warnings"][1]
        assert "missing required 'credit' field" in result["warnings"][2]
        assert "missing required 'debit' field" in result["warnings"][3]

    def test_zero_value_transactions(self, base_statement: dict) -> None:
        """Zero-value transactions (credit == 0 and debit == 0) are excluded with a warning."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Zero movement",
                "debit": 0,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Zero movement",
                "debit": "0.00",
                "credit": "0.00",
                "source_row": 2,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 0
        assert len(result["warnings"]) == 2
        assert "zero-value transaction" in result["warnings"][0]
        assert "zero-value transaction" in result["warnings"][1]

    def test_both_credit_and_debit_positive(self, base_statement: dict) -> None:
        """Transactions with both credit and debit positive are excluded with a warning."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Both positive movement",
                "debit": 500,
                "credit": 200,
                "source_row": 1,
            }
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 0
        assert len(result["warnings"]) == 1
        assert "both credit and debit positive" in result["warnings"][0]

    def test_missing_source_rows(self, base_statement: dict) -> None:
        """Transactions with missing source_row still match if data is valid; None is omitted from source_rows."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Valid transaction no row",
                "debit": 500,
                "credit": 0,
            },
            {
                "date": "2026-01-10",
                "description": "Valid transaction no row",
                "debit": 500,
                "credit": 0,
                "source_row": 9,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 1
        group = result["duplicate_groups"][0]
        assert group["transactions"][0]["source_row"] is None
        assert group["transactions"][1]["source_row"] == 9
        # Group source_refs only contains valid positive integer rows
        assert group["source_refs"][0]["source_rows"] == [9]
        assert result["source_refs"][0]["source_rows"] == [9]

    def test_invalid_source_rows_excluded(self, base_statement: dict) -> None:
        """Transactions with invalid source_row (e.g. <= 0 or bool) are excluded with a warning."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Zero source row",
                "debit": 500,
                "credit": 0,
                "source_row": 0,
            },
            {
                "date": "2026-01-10",
                "description": "Boolean source row",
                "debit": 500,
                "credit": 0,
                "source_row": True,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["duplicate_groups_count"] == 0
        assert len(result["warnings"]) == 2
        assert "invalid source_row" in result["warnings"][0]
        assert "invalid source_row" in result["warnings"][1]

    def test_missing_currency(self, base_statement: dict) -> None:
        """Missing statement currency sets status to unavailable while preserving calculated duplicate groups."""
        base_statement["currency"] = None
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Amazon Retail India Pvt Ltd",
                "debit": 500,
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["status"] == STATUS_UNAVAILABLE
        assert result["reason"] == WARNING_MISSING_CURRENCY
        assert result["currency"] is None
        assert WARNING_MISSING_CURRENCY in result["warnings"]
        assert result["duplicate_groups_count"] == 1
        assert len(result["duplicate_groups"]) == 1
        assert result["source_refs"][0]["source_rows"] == [1, 2]

    def test_source_reference_preservation(self, base_statement: dict) -> None:
        """Source metadata document_id, sheet_name, source_rows, and field_paths are fully preserved."""
        base_statement["source_metadata"] = {
            "document_id": "doc-uuid-9999",
            "sheet_name": "January 2026",
        }
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Subscription A",
                "debit": 150,
                "credit": 0,
                "source_row": 14,
            },
            {
                "date": "2026-01-10",
                "description": "Subscription A",
                "debit": 150,
                "credit": 0,
                "source_row": 15,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        group_ref = result["duplicate_groups"][0]["source_refs"][0]
        assert group_ref["document_id"] == "doc-uuid-9999"
        assert group_ref["sheet_name"] == "January 2026"
        assert group_ref["source_rows"] == [14, 15]
        assert group_ref["field_paths"] == [
            "transactions[0].description",
            "transactions[0].debit",
            "transactions[1].description",
            "transactions[1].debit",
        ]

        root_ref = result["source_refs"][0]
        assert root_ref["document_id"] == "doc-uuid-9999"
        assert root_ref["sheet_name"] == "January 2026"
        assert root_ref["source_rows"] == [14, 15]
        assert root_ref["field_paths"] == [
            "transactions[0].description",
            "transactions[0].debit",
            "transactions[1].description",
            "transactions[1].debit",
        ]

    def test_original_input_immutability(self, base_statement: dict) -> None:
        """The detector operates as a pure function and never modifies the original input."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Amazon India",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Amazon India",
                "debit": 500,
                "credit": 0,
                "source_row": 2,
            },
        ]

        original_snapshot = copy.deepcopy(base_statement)

        detect_duplicate_transactions(base_statement)

        assert base_statement == original_snapshot

    def test_missing_transactions_key_and_malformed_statement(self) -> None:
        """Non-dict statement or missing/non-list transactions return unavailable status."""
        res_empty = detect_duplicate_transactions({})
        assert res_empty["status"] == STATUS_UNAVAILABLE
        assert "Missing required 'transactions'" in res_empty["reason"]

        res_not_dict = detect_duplicate_transactions("invalid")  # type: ignore[arg-type]
        assert res_not_dict["status"] == STATUS_UNAVAILABLE
        assert "Missing required 'transactions'" in res_not_dict["reason"]

        res_none_list = detect_duplicate_transactions({"transactions": None})
        assert res_none_list["status"] == STATUS_UNAVAILABLE
        assert "must be a non-null list" in res_none_list["reason"]

        res_str_list = detect_duplicate_transactions({"transactions": "not_a_list"})
        assert res_str_list["status"] == STATUS_UNAVAILABLE
        assert "must be a non-null list" in res_str_list["reason"]

    def test_non_dict_transaction_excluded(self, base_statement: dict) -> None:
        """Non-dictionary elements in transactions list are excluded with a warning."""
        base_statement["transactions"] = [
            "invalid_string_transaction",
            {
                "date": "2026-01-10",
                "description": "Valid Item",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Valid Item",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["total_transactions_evaluated"] == 3
        assert result["duplicate_groups_count"] == 1
        assert len(result["warnings"]) == 1
        assert "must be a dictionary" in result["warnings"][0]

    def test_all_invalid_transactions(self, base_statement: dict) -> None:
        """When all transactions have invalid dates, total evaluated is 3, 0 groups, and 3 warnings are returned."""
        base_statement["transactions"] = [
            {
                "date": "invalid-date-1",
                "description": "Item 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "99/99/9999",
                "description": "Item 2",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-02-31",
                "description": "Item 3",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_duplicate_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["total_transactions_evaluated"] == 3
        assert result["duplicate_groups_count"] == 0
        assert result["duplicate_transactions_count"] == 0
        assert result["duplicate_groups"] == []
        assert len(result["warnings"]) == 3
        assert any("index 0" in w and "invalid date" in w for w in result["warnings"])
        assert any("index 1" in w and "invalid date" in w for w in result["warnings"])
        assert any("index 2" in w and "invalid date" in w for w in result["warnings"])


class TestDuplicateDetectorThresholdValidation:
    """Tests covering similarity threshold validation and custom bounds."""

    @pytest.mark.parametrize(
        "invalid_threshold",
        [
            True,
            False,
            -0.1,
            1.01,
            float("nan"),
            float("inf"),
            float("-inf"),
            "0.85",
            None,
            [],
            {},
        ],
    )
    def test_invalid_similarity_thresholds(
        self, base_statement: dict, invalid_threshold: object
    ) -> None:
        """Invalid similarity thresholds safely return status unavailable with explanatory reason."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Test Item",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = detect_duplicate_transactions(
            base_statement,
            similarity_threshold=invalid_threshold,  # type: ignore[arg-type]
        )

        assert result["status"] == STATUS_UNAVAILABLE
        assert "Invalid similarity_threshold" in result["reason"]
        assert result["duplicate_groups_count"] == 0
        assert result["duplicate_transactions_count"] == 0
        assert result["duplicate_groups"] == []
        assert len(result["warnings"]) == 1

    def test_custom_valid_similarity_threshold(self, base_statement: dict) -> None:
        """A stricter threshold can be provided to separate near-matches."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Grocery Store Supermarket Alpha",
                "debit": 200,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Grocery Store Supermarket Beta",
                "debit": 200,
                "credit": 0,
                "source_row": 2,
            },
        ]

        # Normal default 0.85 matches:
        res_default = detect_duplicate_transactions(
            base_statement, similarity_threshold=0.85
        )
        assert res_default["duplicate_groups_count"] == 1

        # Very strict threshold 0.98 rejects:
        res_strict = detect_duplicate_transactions(
            base_statement, similarity_threshold=0.98
        )
        assert res_strict["duplicate_groups_count"] == 0


class TestDuplicateDetectorSyntheticIntegration:
    """Integration test using the synthetic bank statement fixture."""

    def test_synthetic_statement_duplicate_detection(
        self, synthetic_bank_statement: dict
    ) -> None:
        """Verify duplicate transaction detector against synthetic bank statement fixture."""
        statement = copy.deepcopy(synthetic_bank_statement)

        # Baseline synthetic bank statement has 3 distinct transactions
        result_baseline = detect_duplicate_transactions(statement)
        assert result_baseline["status"] == STATUS_AVAILABLE
        assert result_baseline["total_transactions_evaluated"] == 3
        assert result_baseline["duplicate_groups_count"] == 0

        # Inject an exact duplicate of transaction[1] ("Synthetic rent", debit 2000, 2026-01-10)
        statement["transactions"].append(
            {
                "date": "2026-01-10",
                "description": "Synthetic rent",
                "debit": 2000,
                "credit": 0,
                "balance": 11000,
                "source_row": 15,
            }
        )

        result_injected = detect_duplicate_transactions(statement)
        assert result_injected["status"] == STATUS_AVAILABLE
        assert result_injected["total_transactions_evaluated"] == 4
        assert result_injected["duplicate_groups_count"] == 1
        assert result_injected["duplicate_transactions_count"] == 2
        group = result_injected["duplicate_groups"][0]
        assert group["amount"] == Decimal("2000")
        assert group["direction"] == "debit"
        assert group["transactions"][0]["transaction_index"] == 1
        assert group["transactions"][1]["transaction_index"] == 3
        assert group["source_refs"][0]["source_rows"] == [7, 15]
