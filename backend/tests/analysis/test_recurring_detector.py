"""Tests for recurring transaction detector in bank statement analytics."""

import copy
import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from app.analysis import (
    CALCULATION_ID_RECURRING_DETECTOR,
    detect_recurring_transactions,
)
from app.analysis.bank_kpis import (
    STATUS_AVAILABLE,
    STATUS_UNAVAILABLE,
    WARNING_MISSING_CURRENCY,
)
from app.analysis.recurring_detector import _is_valid_cadence_step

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


class TestRecurringDetectorCadences:
    """Tests covering distinct recurrence cadences: weekly, bi-weekly, monthly, quarterly, annual."""

    def test_weekly_recurring_debits(self, base_statement: dict) -> None:
        """Weekly recurring debit stream (7-day intervals) is correctly detected."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-07",
                "description": "Weekly Fruit Delivery",
                "debit": 400,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-14",
                "description": "Weekly Fruit Delivery",
                "debit": 400,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-21",
                "description": "Weekly Fruit Delivery",
                "debit": 400,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["calculation_id"] == CALCULATION_ID_RECURRING_DETECTOR
        assert result["recurring_streams_count"] == 1
        assert result["recurring_transactions_count"] == 3

        stream = result["recurring_streams"][0]
        assert stream["stream_id"] == "rec-stream-1"
        assert stream["cadence"] == "weekly"
        assert stream["direction"] == "debit"
        assert stream["average_amount"] == Decimal("400")
        assert stream["total_amount"] == Decimal("1200")
        assert stream["occurrence_count"] == 3
        assert stream["period_start"] == "2026-01-07"
        assert stream["period_end"] == "2026-01-21"
        assert stream["average_interval_days"] == Decimal("7.0")
        assert stream["expected_next_date"] == "2026-01-28"

    def test_biweekly_recurring_debits(self, base_statement: dict) -> None:
        """Bi-weekly recurring debit stream (14-day intervals) is correctly detected."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Gym Membership Biweekly",
                "debit": 750,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-15",
                "description": "Gym Membership Biweekly",
                "debit": 750,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-29",
                "description": "Gym Membership Biweekly",
                "debit": 750,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "bi_weekly"
        assert stream["occurrence_count"] == 3
        assert stream["average_interval_days"] == Decimal("14.0")
        assert stream["expected_next_date"] == "2026-02-12"

    def test_monthly_recurring_subscriptions(self, base_statement: dict) -> None:
        """Monthly recurring subscription (Jan 15, Feb 15, Mar 15) is detected."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "Netflix Subscription Mumbai",
                "debit": 649,
                "credit": 0,
                "source_row": 10,
            },
            {
                "date": "2026-02-15",
                "description": "Netflix Subscription Mumbai",
                "debit": 649,
                "credit": 0,
                "source_row": 20,
            },
            {
                "date": "2026-03-15",
                "description": "Netflix Subscription Mumbai",
                "debit": 649,
                "credit": 0,
                "source_row": 30,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "monthly"
        assert stream["average_amount"] == Decimal("649")
        assert stream["expected_next_date"] == "2026-04-15"

    def test_quarterly_recurring_transactions(self, base_statement: dict) -> None:
        """Quarterly recurring transactions (~90-day intervals) are detected."""
        base_statement["transactions"] = [
            {
                "date": "2025-04-01",
                "description": "Quarterly Software License",
                "debit": 3000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2025-07-01",
                "description": "Quarterly Software License",
                "debit": 3000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2025-10-01",
                "description": "Quarterly Software License",
                "debit": 3000,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "quarterly"
        assert stream["expected_next_date"] == "2026-01-01"

    def test_annual_recurring_transactions(self, base_statement: dict) -> None:
        """Annual recurring transactions (365-day intervals) are detected."""
        base_statement["transactions"] = [
            {
                "date": "2023-05-10",
                "description": "Annual Domain Renewal Fee",
                "debit": 1200,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2024-05-10",
                "description": "Annual Domain Renewal Fee",
                "debit": 1200,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2025-05-10",
                "description": "Annual Domain Renewal Fee",
                "debit": 1200,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "annual"
        assert stream["expected_next_date"] == "2026-05-10"

    def test_quarterly_skipped_occurrence_handled(self, base_statement: dict) -> None:
        """One skipped calendar quarter (e.g. Q2 skipped, 6-month gap) is handled."""
        base_statement["transactions"] = [
            {
                "date": "2025-01-01",
                "description": "Quarterly Software License",
                "debit": 3000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2025-07-01",
                "description": "Quarterly Software License",
                "debit": 3000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2025-10-01",
                "description": "Quarterly Software License",
                "debit": 3000,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "quarterly"
        assert stream["occurrence_count"] == 3
        assert stream["expected_next_date"] == "2026-01-01"

    def test_annual_skipped_occurrence_handled(self, base_statement: dict) -> None:
        """One skipped calendar year (2-year gap ~730 days) is handled."""
        base_statement["transactions"] = [
            {
                "date": "2022-05-10",
                "description": "Annual Domain Renewal Fee",
                "debit": 1200,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2024-05-10",
                "description": "Annual Domain Renewal Fee",
                "debit": 1200,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2025-05-10",
                "description": "Annual Domain Renewal Fee",
                "debit": 1200,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "annual"
        assert stream["occurrence_count"] == 3
        assert stream["expected_next_date"] == "2026-05-10"


class TestRecurringDetectorAmountsAndTolerance:
    """Tests covering variable amounts, median-anchored tolerance, and credit inflows."""

    def test_recurring_salary_credits(self, base_statement: dict) -> None:
        """Monthly recurring salary credits (inflows) are detected as credit streams."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-31",
                "description": "Acme Corp Monthly Payroll",
                "debit": 0,
                "credit": 75000,
                "source_row": 1,
            },
            {
                "date": "2026-02-28",
                "description": "Acme Corp Monthly Payroll",
                "debit": 0,
                "credit": 75000,
                "source_row": 2,
            },
            {
                "date": "2026-03-31",
                "description": "Acme Corp Monthly Payroll",
                "debit": 0,
                "credit": 75000,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["direction"] == "credit"
        assert stream["cadence"] == "monthly"
        assert stream["total_amount"] == Decimal("225000")
        assert stream["expected_next_date"] == "2026-04-30"

    def test_variable_utility_bills_within_tolerance(
        self, base_statement: dict
    ) -> None:
        """Variable utility bills within 10% of median are grouped together."""
        # Median of [1950, 2000, 2050] is 2000. 10% max delta is 200.
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "City Power Electricity Bill",
                "debit": "1950.00",
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": "City Power Electricity Bill",
                "debit": "2050.00",
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": "City Power Electricity Bill",
                "debit": "2000.00",
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["occurrence_count"] == 3
        assert stream["average_amount"] == Decimal("2000.0000")
        assert stream["total_amount"] == Decimal("6000.00")

    def test_amounts_outside_10_percent_tolerance_rejected(
        self, base_statement: dict
    ) -> None:
        """Transactions deviating by >10% from median do not form a 3-transaction recurring stream."""
        # Jan: 1000, Feb: 1000, Mar: 1500 (deviates by 50% from 1000)
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Broadband Internet Fee",
                "debit": 1000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": "Broadband Internet Fee",
                "debit": 1000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": "Broadband Internet Fee",
                "debit": 1500,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        # Third transaction is rejected by tolerance; remaining count (2) is < min_occurrences (3)
        assert result["recurring_streams_count"] == 0
        assert result["recurring_transactions_count"] == 0

    def test_simultaneous_credit_and_debit_recurring_streams(
        self, base_statement: dict
    ) -> None:
        """Statement containing both recurring credit and recurring debit streams segregates both."""
        base_statement["transactions"] = [
            # Recurring salary credits
            {
                "date": "2026-01-31",
                "description": "TechCorp Monthly Payroll",
                "debit": 0,
                "credit": 80000,
                "source_row": 1,
            },
            {
                "date": "2026-02-28",
                "description": "TechCorp Monthly Payroll",
                "debit": 0,
                "credit": 80000,
                "source_row": 2,
            },
            {
                "date": "2026-03-31",
                "description": "TechCorp Monthly Payroll",
                "debit": 0,
                "credit": 80000,
                "source_row": 3,
            },
            # Recurring rent debits
            {
                "date": "2026-01-05",
                "description": "Apartment Maintenance and Rent",
                "debit": 25000,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-02-05",
                "description": "Apartment Maintenance and Rent",
                "debit": 25000,
                "credit": 0,
                "source_row": 5,
            },
            {
                "date": "2026-03-05",
                "description": "Apartment Maintenance and Rent",
                "debit": 25000,
                "credit": 0,
                "source_row": 6,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["recurring_streams_count"] == 2
        assert result["recurring_transactions_count"] == 6

        directions = {s["direction"] for s in result["recurring_streams"]}
        assert directions == {"credit", "debit"}


class TestRecurringDetectorGroupingAndClustering:
    """Tests covering merchant separation, skipped occurrences, same-day transactions, and thresholds."""

    def test_descriptions_below_85_percent_similarity_rejected(
        self, base_statement: dict
    ) -> None:
        """Dissimilar transaction narratives do not group even if intervals and amounts match."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Netflix Subscription",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": "Spotify Premium Individual",
                "debit": 500,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": "Gym Daily Pass Vendor",
                "debit": 500,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 0

    def test_same_day_duplicates_do_not_count_as_recurrence(
        self, base_statement: dict
    ) -> None:
        """Transactions on the exact same date do not increment recurrence count."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "Server Hosting AWS",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-15",
                "description": "Server Hosting AWS",
                "debit": 500,
                "credit": 0,
                "source_row": 2,
            },  # Duplicate charge on same date
            {
                "date": "2026-02-15",
                "description": "Server Hosting AWS",
                "debit": 500,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        # Only 2 distinct dates (Jan 15, Feb 15); < 3 required occurrences
        assert result["recurring_streams_count"] == 0

    def test_two_occurrences_rejected_when_min_is_three(
        self, base_statement: dict
    ) -> None:
        """A candidate sequence with only two occurrences is rejected under default min_occurrences=3."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "Cloud Backup Service",
                "debit": 200,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-15",
                "description": "Cloud Backup Service",
                "debit": 200,
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 0

    def test_missing_calendar_occurrence_handled(self, base_statement: dict) -> None:
        """One skipped calendar month is absorbed if >= 3 valid monthly occurrences exist."""
        # Jan 15, Mar 15 (Feb skipped ~59 days), Apr 15
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "Monthly Software Subscription",
                "debit": 300,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-03-15",
                "description": "Monthly Software Subscription",
                "debit": 300,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-04-15",
                "description": "Monthly Software Subscription",
                "debit": 300,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "monthly"
        assert stream["occurrence_count"] == 3
        assert stream["expected_next_date"] == "2026-05-15"

    def test_multiple_recurring_streams_from_same_merchant(
        self, base_statement: dict
    ) -> None:
        """Distinct recurring streams under the same merchant (e.g. AWS 500 vs AWS 2500) are separated."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-05",
                "description": "Amazon Web Services",
                "debit": 2500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-20",
                "description": "Amazon Web Services",
                "debit": 500,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-02-05",
                "description": "Amazon Web Services",
                "debit": 2500,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-02-20",
                "description": "Amazon Web Services",
                "debit": 500,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-03-05",
                "description": "Amazon Web Services",
                "debit": 2500,
                "credit": 0,
                "source_row": 5,
            },
            {
                "date": "2026-03-20",
                "description": "Amazon Web Services",
                "debit": 500,
                "credit": 0,
                "source_row": 6,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 2
        assert result["recurring_transactions_count"] == 6

        amounts = {s["average_amount"] for s in result["recurring_streams"]}
        assert amounts == {Decimal("500"), Decimal("2500")}

    def test_non_transitive_description_clustering_prevents_chaining(
        self, base_statement: dict
    ) -> None:
        """Descriptions A ~ B and B ~ C do not transitively chain C into A's stream if A !~ C."""
        # sim(A, B) = 0.8605 (>= 0.85)
        # sim(B, C) = 0.8706 (>= 0.85)
        # sim(A, C) = 0.8041 (< 0.85)
        desc_a = "Corporate Utility Electricity Payment Branch 1111"
        desc_b = "Corporate Utility Electricity Payment"
        desc_c = "Corporate Utility Electricity Payment Zone Omega"

        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": desc_a,
                "debit": 1000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": desc_b,
                "debit": 1000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": desc_c,
                "debit": 1000,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        # Non-transitive clique condition clusters [A, B] and [C].
        # Neither cluster meets min_occurrences=3, so 0 streams formed.
        assert result["recurring_streams_count"] == 0
        assert result["recurring_transactions_count"] == 0

    def test_same_day_duplicate_ignored_in_successful_stream(
        self, base_statement: dict
    ) -> None:
        """A duplicate transaction on the same date is ignored while the valid cadence stream succeeds."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Monthly Streaming Subscription",
                "debit": 499,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Monthly Streaming Subscription",
                "debit": 499,
                "credit": 0,
                "source_row": 2,
            },  # Same-day duplicate charge
            {
                "date": "2026-02-10",
                "description": "Monthly Streaming Subscription",
                "debit": 499,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-03-10",
                "description": "Monthly Streaming Subscription",
                "debit": 499,
                "credit": 0,
                "source_row": 4,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["recurring_streams_count"] == 1
        assert result["recurring_transactions_count"] == 3

        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "monthly"
        assert stream["occurrence_count"] == 3
        assert stream["total_amount"] == Decimal("1497")
        assert stream["period_start"] == "2026-01-10"
        assert stream["period_end"] == "2026-03-10"
        assert stream["expected_next_date"] == "2026-04-10"
        # Only the 3 distinct dates are included in source_rows
        assert stream["source_refs"][0]["source_rows"] == [1, 3, 4]


class TestRecurringDetectorDateEdgeCases:
    """Tests covering month-end clamping, February transitions, and leap years."""

    def test_month_end_date_rollover_and_february_handling(
        self, base_statement: dict
    ) -> None:
        """Jan 31 -> Feb 28 -> Mar 31 correctly computes next date as Apr 30."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-31",
                "description": "End of Month Rent Payment",
                "debit": 20000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-28",
                "description": "End of Month Rent Payment",
                "debit": 20000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-31",
                "description": "End of Month Rent Payment",
                "debit": 20000,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "monthly"
        # April has only 30 days, so day 31 clamps to April 30
        assert stream["expected_next_date"] == "2026-04-30"

    def test_annual_leap_year_february_29_handling(self, base_statement: dict) -> None:
        """Feb 29 leap year subscription expects Feb 28 in common years."""
        base_statement["transactions"] = [
            {
                "date": "2020-02-29",
                "description": "Leap Year Club Membership",
                "debit": 5000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2021-02-28",
                "description": "Leap Year Club Membership",
                "debit": 5000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2022-02-28",
                "description": "Leap Year Club Membership",
                "debit": 5000,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "annual"
        assert stream["expected_next_date"] == "2023-02-28"


class TestRecurringDetectorDefensiveHandling:
    """Tests covering invalid data, missing currency, missing source rows, and immutability."""

    def test_missing_and_invalid_dates_excluded_with_warnings(
        self, base_statement: dict
    ) -> None:
        """Transactions with missing or invalid dates are excluded with diagnostic warnings."""
        base_statement["transactions"] = [
            {
                "date": "bad-date",
                "description": "Broken date item",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Streaming Service",
                "debit": 500,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-02-10",
                "description": "Streaming Service",
                "debit": 500,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-03-10",
                "description": "Streaming Service",
                "debit": 500,
                "credit": 0,
                "source_row": 4,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["total_transactions_evaluated"] == 4
        assert result["recurring_streams_count"] == 1
        assert len(result["warnings"]) == 1
        assert "invalid date" in result["warnings"][0]

    def test_missing_and_invalid_amounts_excluded_with_warnings(
        self, base_statement: dict
    ) -> None:
        """Transactions with non-numeric or negative debit/credit are excluded with warnings."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Negative debit item",
                "debit": -500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-01",
                "description": "Non numeric debit",
                "debit": "xyz",
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-10",
                "description": "Weekly Box",
                "debit": 300,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-17",
                "description": "Weekly Box",
                "debit": 300,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-24",
                "description": "Weekly Box",
                "debit": 300,
                "credit": 0,
                "source_row": 5,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["total_transactions_evaluated"] == 5
        assert result["recurring_streams_count"] == 1
        assert len(result["warnings"]) == 2

    def test_missing_source_rows_allowed_with_omitted_refs(
        self, base_statement: dict
    ) -> None:
        """Missing source_row allows recurrence matching while omitting None from source_rows."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Subscription",
                "debit": 100,
                "credit": 0,
            },
            {
                "date": "2026-02-10",
                "description": "Subscription",
                "debit": 100,
                "credit": 0,
                "source_row": 8,
            },
            {
                "date": "2026-03-10",
                "description": "Subscription",
                "debit": 100,
                "credit": 0,
                "source_row": 15,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["source_refs"][0]["source_rows"] == [8, 15]
        assert result["source_refs"][0]["source_rows"] == [8, 15]

    def test_invalid_source_rows_excluded_with_warnings(
        self, base_statement: dict
    ) -> None:
        """Invalid source_row (<= 0 or bool) excludes transaction with a diagnostic warning."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Item",
                "debit": 100,
                "credit": 0,
                "source_row": 0,
            },
            {
                "date": "2026-01-10",
                "description": "Item",
                "debit": 100,
                "credit": 0,
                "source_row": True,
            },
        ]

        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 0
        assert len(result["warnings"]) == 2
        assert "invalid source_row" in result["warnings"][0]

    def test_missing_currency_status_unavailable_preserved_streams(
        self, base_statement: dict
    ) -> None:
        """Missing currency sets status to unavailable while preserving calculated streams and refs."""
        base_statement["currency"] = None
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Streaming Service",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": "Streaming Service",
                "debit": 500,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": "Streaming Service",
                "debit": 500,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)

        assert result["status"] == STATUS_UNAVAILABLE
        assert result["reason"] == WARNING_MISSING_CURRENCY
        assert result["currency"] is None
        assert WARNING_MISSING_CURRENCY in result["warnings"]
        assert result["recurring_streams_count"] == 1
        assert len(result["recurring_streams"]) == 1
        assert result["source_refs"][0]["source_rows"] == [1, 2, 3]

    def test_empty_transactions_list(self, base_statement: dict) -> None:
        """Empty transactions list returns available status with 0 counts."""
        base_statement["transactions"] = []

        result = detect_recurring_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["reason"] is None
        assert result["total_transactions_evaluated"] == 0
        assert result["recurring_streams_count"] == 0
        assert result["recurring_transactions_count"] == 0
        assert result["recurring_streams"] == []
        assert result["warnings"] == []
        assert result["source_refs"][0]["source_rows"] == []

    @pytest.mark.parametrize(
        "kwargs",
        [
            {"similarity_threshold": True},
            {"similarity_threshold": -0.1},
            {"similarity_threshold": 1.05},
            {"similarity_threshold": float("nan")},
            {"min_occurrences": 1},
            {"min_occurrences": True},
            {"min_occurrences": "3"},
            {"amount_tolerance": True},
            {"amount_tolerance": -0.05},
            {"amount_tolerance": 1.5},
            {"amount_tolerance": float("nan")},
        ],
    )
    def test_invalid_configuration_parameters(
        self, base_statement: dict, kwargs: dict
    ) -> None:
        """Invalid threshold, min_occurrences, or tolerance safely returns unavailable status."""
        result = detect_recurring_transactions(base_statement, **kwargs)
        assert result["status"] == STATUS_UNAVAILABLE
        assert "Invalid" in result["reason"]

    def test_original_input_immutability(self, base_statement: dict) -> None:
        """Detector operates as a pure function and never mutates caller input data."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Item",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": "Item",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": "Item",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
        ]

        snapshot = copy.deepcopy(base_statement)
        detect_recurring_transactions(base_statement)

        assert base_statement == snapshot

    def test_package_exports_and_calculation_id(self) -> None:
        """Verify detect_recurring_transactions and calculation ID are exported in app.analysis."""
        import app.analysis as analysis_pkg

        assert "detect_recurring_transactions" in analysis_pkg.__all__
        assert "CALCULATION_ID_RECURRING_DETECTOR" in analysis_pkg.__all__
        assert hasattr(analysis_pkg, "detect_recurring_transactions")
        assert (
            analysis_pkg.CALCULATION_ID_RECURRING_DETECTOR
            == "bank.recurring_transactions.v1"
        )

    def test_synthetic_bank_statement_fixture_integration(
        self, synthetic_bank_statement: dict
    ) -> None:
        """Verify recurring transaction detector against canonical synthetic bank statement fixture."""
        statement = copy.deepcopy(synthetic_bank_statement)

        # Baseline synthetic bank statement has 3 distinct single transactions (salary, rent, groceries)
        res_baseline = detect_recurring_transactions(statement)
        assert res_baseline["status"] == STATUS_AVAILABLE
        assert res_baseline["total_transactions_evaluated"] == 3
        assert res_baseline["recurring_streams_count"] == 0

        # Inject 2 more synthetic rent occurrences to form a 3-month stream (Jan 10, Feb 10, Mar 10)
        statement["transactions"].append(
            {
                "date": "2026-02-10",
                "description": "Synthetic rent",
                "debit": 2000,
                "credit": 0,
                "balance": 10500,
                "source_row": 15,
            }
        )
        statement["transactions"].append(
            {
                "date": "2026-03-10",
                "description": "Synthetic rent",
                "debit": 2000,
                "credit": 0,
                "balance": 8500,
                "source_row": 25,
            }
        )

        res_injected = detect_recurring_transactions(statement)
        assert res_injected["status"] == STATUS_AVAILABLE
        assert res_injected["total_transactions_evaluated"] == 5
        assert res_injected["recurring_streams_count"] == 1
        assert res_injected["recurring_transactions_count"] == 3

        stream = res_injected["recurring_streams"][0]
        assert stream["cadence"] == "monthly"
        assert stream["direction"] == "debit"
        assert stream["average_amount"] == Decimal("2000")
        assert stream["total_amount"] == Decimal("6000")
        assert stream["expected_next_date"] == "2026-04-10"
        assert stream["source_refs"][0]["source_rows"] == [7, 15, 25]


class TestRecurringDetectorCustomParametersAndBoundaries:
    """Tests covering custom parameter values, strict boundaries, and defensive input cases."""

    def test_exact_amount_tolerance_zero(self, base_statement: dict) -> None:
        """When amount_tolerance is 0.0, even minor amount variance prevents recurring grouping."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Fixed Service",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": "Fixed Service",
                "debit": 501,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": "Fixed Service",
                "debit": 500,
                "credit": 0,
                "source_row": 3,
            },
        ]

        # Fails with exact tolerance 0.0
        res_zero = detect_recurring_transactions(
            base_statement, amount_tolerance=Decimal("0.0")
        )
        assert res_zero["recurring_streams_count"] == 0

        # Succeeds with default tolerance 10%
        res_default = detect_recurring_transactions(base_statement)
        assert res_default["recurring_streams_count"] == 1

    def test_custom_min_occurrences_four(self, base_statement: dict) -> None:
        """When min_occurrences is 4, 3 occurrences are rejected while 4 occurrences succeed."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Quarterly Box",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": "Quarterly Box",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": "Quarterly Box",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
        ]

        # 3 occurrences fails when min is 4
        res_three = detect_recurring_transactions(base_statement, min_occurrences=4)
        assert res_three["recurring_streams_count"] == 0

        # 4 occurrences succeeds
        base_statement["transactions"].append(
            {
                "date": "2026-04-10",
                "description": "Quarterly Box",
                "debit": 100,
                "credit": 0,
                "source_row": 4,
            }
        )
        res_four = detect_recurring_transactions(base_statement, min_occurrences=4)
        assert res_four["recurring_streams_count"] == 1
        assert res_four["recurring_streams"][0]["occurrence_count"] == 4

    def test_description_normalization_variations(self, base_statement: dict) -> None:
        """Case, punctuation, and extra whitespace normalize across recurring transactions."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "AMAZON RETAIL INDIA PVT LTD",
                "debit": 499,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-10",
                "description": "Amazon, Retail India Pvt. Ltd.",
                "debit": 499,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-10",
                "description": "  amazon   retail   india   pvt   ltd  ",
                "debit": 499,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 1
        assert result["recurring_streams"][0]["occurrence_count"] == 3

    def test_zero_value_and_dual_positive_excluded(self, base_statement: dict) -> None:
        """Zero-value and dual-positive movements are excluded with diagnostic warnings."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Zero",
                "debit": 0,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Dual",
                "debit": 100,
                "credit": 100,
                "source_row": 2,
            },
        ]

        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 0
        assert len(result["warnings"]) == 2
        assert "zero-value transaction" in result["warnings"][0]
        assert "both credit and debit positive" in result["warnings"][1]

    def test_missing_transactions_key_and_non_dict_statement(self) -> None:
        """Non-dict statement or missing/non-list transactions return unavailable status."""
        res_empty = detect_recurring_transactions({})
        assert res_empty["status"] == STATUS_UNAVAILABLE
        assert "Missing required 'transactions'" in res_empty["reason"]

        res_not_dict = detect_recurring_transactions("invalid")  # type: ignore[arg-type]
        assert res_not_dict["status"] == STATUS_UNAVAILABLE
        assert "Missing required 'transactions'" in res_not_dict["reason"]

        res_none_list = detect_recurring_transactions({"transactions": None})
        assert res_none_list["status"] == STATUS_UNAVAILABLE
        assert "must be a non-null list" in res_none_list["reason"]

    def test_non_dict_transaction_in_list_excluded(self, base_statement: dict) -> None:
        """Non-dictionary elements in transactions list are excluded with a warning."""
        base_statement["transactions"] = [
            "not_a_dictionary",
            {
                "date": "2026-01-10",
                "description": "Valid Item",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
        ]

        result = detect_recurring_transactions(base_statement)
        assert result["total_transactions_evaluated"] == 2
        assert result["recurring_streams_count"] == 0
        assert len(result["warnings"]) == 1
        assert "must be a dictionary" in result["warnings"][0]


class TestRecurringDetectorDateClassificationRegressions:
    """Regression tests ensuring calendar-month and calendar-year transitions are strictly enforced."""

    def test_same_month_dates_26_to_35_days_apart_rejected_as_monthly(
        self, base_statement: dict
    ) -> None:
        """Same-month dates 26-35 days apart (e.g. Jan 1 and Jan 29, dt=28) must not qualify as monthly."""
        # Unit-level check: Jan 1 to Jan 29 has dt=28, but m_diff=0
        assert not _is_valid_cadence_step(
            date(2026, 1, 1), date(2026, 1, 29), "monthly"
        )
        assert not _is_valid_cadence_step(
            date(2026, 1, 1), date(2026, 1, 31), "monthly"
        )

        # Integration check: sequence with same-month steps cannot form a monthly stream
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Coffee Roasters",
                "debit": 350,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-29",
                "description": "Coffee Roasters",
                "debit": 350,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-02-26",
                "description": "Coffee Roasters",
                "debit": 350,
                "credit": 0,
                "source_row": 3,
            },
        ]
        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 0

    def test_dates_80_to_100_days_apart_without_three_calendar_months_rejected_as_quarterly(
        self, base_statement: dict
    ) -> None:
        """Dates 80-100 days apart with m_diff != 3 (e.g. 2 months or 4 months) must not qualify as quarterly."""
        # Unit-level checks:
        # Jan 1 to Mar 25: dt=83, but m_diff=2 (2 calendar months, not 3)
        assert not _is_valid_cadence_step(
            date(2026, 1, 1), date(2026, 3, 25), "quarterly"
        )
        # Jan 30 to May 1: dt=91, but m_diff=4 (4 calendar months, not 3)
        assert not _is_valid_cadence_step(
            date(2026, 1, 30), date(2026, 5, 1), "quarterly"
        )
        # Valid 3-calendar-month transition: Jan 15 to Apr 15 (m_diff=3, dt=90)
        assert _is_valid_cadence_step(date(2026, 1, 15), date(2026, 4, 15), "quarterly")

        # Integration check: 2-calendar-month sequence 83 days apart rejected
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Irregular Audit",
                "debit": 1500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-03-25",
                "description": "Irregular Audit",
                "debit": 1500,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-06-16",
                "description": "Irregular Audit",
                "debit": 1500,
                "credit": 0,
                "source_row": 3,
            },
        ]
        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 0

    def test_dates_350_to_380_days_apart_without_one_calendar_year_rejected_as_annual(
        self, base_statement: dict
    ) -> None:
        """Dates 350-380 days apart with m_diff != 12 (e.g. 11 months or 13 months) must not qualify as annual."""
        # Unit-level checks:
        # Feb 1, 2024 to Jan 20, 2025: dt=354, but m_diff=11 (11 calendar months, not 12)
        assert not _is_valid_cadence_step(date(2024, 2, 1), date(2025, 1, 20), "annual")
        # Mar 1, 2024 to Feb 20, 2025: dt=356, but m_diff=11
        assert not _is_valid_cadence_step(date(2024, 3, 1), date(2025, 2, 20), "annual")
        # Valid 1-calendar-year transition: May 10, 2024 to May 10, 2025 (m_diff=12, dt=365)
        assert _is_valid_cadence_step(date(2024, 5, 10), date(2025, 5, 10), "annual")

        # Integration check: 11-month sequence rejected as annual
        base_statement["transactions"] = [
            {
                "date": "2023-02-01",
                "description": "Annual Premium",
                "debit": 5000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2024-01-20",
                "description": "Annual Premium",
                "debit": 5000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2025-01-10",
                "description": "Annual Premium",
                "debit": 5000,
                "credit": 0,
                "source_row": 3,
            },
        ]
        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 0

    def test_valid_monthly_quarterly_annual_with_posting_variations(
        self, base_statement: dict
    ) -> None:
        """Legitimate calendar transitions with +/- 3 days weekend/holiday variations qualify."""
        # Monthly with posting variations:
        # Jan 15 -> Feb 17 (m_diff=1, dt=33, day_diff=2) -> Mar 16 (m_diff=1, dt=27, day_diff=1)
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "Cloud Service Monthly",
                "debit": 200,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-17",
                "description": "Cloud Service Monthly",
                "debit": 200,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-16",
                "description": "Cloud Service Monthly",
                "debit": 200,
                "credit": 0,
                "source_row": 3,
            },
        ]
        res_monthly = detect_recurring_transactions(base_statement)
        assert res_monthly["recurring_streams_count"] == 1
        assert res_monthly["recurring_streams"][0]["cadence"] == "monthly"

        # Quarterly with posting variations:
        # Jan 15 -> Apr 18 (m_diff=3, dt=93, day_diff=3) -> Jul 16 (m_diff=3, dt=89, day_diff=2)
        base_statement["transactions"] = [
            {
                "date": "2025-01-15",
                "description": "Quarterly Retainer",
                "debit": 10000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2025-04-18",
                "description": "Quarterly Retainer",
                "debit": 10000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2025-07-16",
                "description": "Quarterly Retainer",
                "debit": 10000,
                "credit": 0,
                "source_row": 3,
            },
        ]
        res_quarterly = detect_recurring_transactions(base_statement)
        assert res_quarterly["recurring_streams_count"] == 1
        assert res_quarterly["recurring_streams"][0]["cadence"] == "quarterly"

        # Annual with posting variations:
        # Jun 15, 2023 -> Jun 18, 2024 (m_diff=12, dt=369, day_diff=3) -> Jun 16, 2025 (m_diff=12, dt=363, day_diff=2)
        base_statement["transactions"] = [
            {
                "date": "2023-06-15",
                "description": "Annual Professional License",
                "debit": 2500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2024-06-18",
                "description": "Annual Professional License",
                "debit": 2500,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2025-06-16",
                "description": "Annual Professional License",
                "debit": 2500,
                "credit": 0,
                "source_row": 3,
            },
        ]
        res_annual = detect_recurring_transactions(base_statement)
        assert res_annual["recurring_streams_count"] == 1
        assert res_annual["recurring_streams"][0]["cadence"] == "annual"

    def test_valid_skipped_occurrences_require_exact_calendar_intervals(
        self, base_statement: dict
    ) -> None:
        """Skipped occurrences must strictly match 2-month (monthly), 6-month (quarterly), or 24-month (annual) intervals."""
        # Monthly skipped: Jan 15 -> Mar 15 (m_diff=2, dt=59) -> Apr 15 (m_diff=1, dt=31)
        assert _is_valid_cadence_step(date(2026, 1, 15), date(2026, 3, 15), "monthly")
        # Invalid skipped (3 months instead of 2): Jan 15 -> Apr 15 has dt=90, m_diff=3
        assert not _is_valid_cadence_step(
            date(2026, 1, 15), date(2026, 4, 15), "monthly"
        )

        # Quarterly skipped: Jan 15 -> Jul 15 (m_diff=6, dt=181) -> Oct 15 (m_diff=3, dt=92)
        assert _is_valid_cadence_step(date(2025, 1, 15), date(2025, 7, 15), "quarterly")
        # Invalid skipped (5 months instead of 6): Jan 15 -> Jun 15 has dt=151, m_diff=5
        assert not _is_valid_cadence_step(
            date(2025, 1, 15), date(2025, 6, 15), "quarterly"
        )

        # Annual skipped: 2021-05-10 -> 2023-05-10 (m_diff=24, dt=730) -> 2024-05-10 (m_diff=12, dt=366)
        assert _is_valid_cadence_step(date(2021, 5, 10), date(2023, 5, 10), "annual")
        # Invalid skipped (3 years / 36 months instead of 2 years / 24 months): 2020-05-10 -> 2023-05-10
        assert not _is_valid_cadence_step(
            date(2020, 5, 10), date(2023, 5, 10), "annual"
        )

    def test_month_end_and_leap_year_transitions_remain_supported(
        self, base_statement: dict
    ) -> None:
        """Month-end (Jan 31 -> Feb 28 -> Mar 31) and leap-year (Feb 29 -> Feb 28) transitions remain supported."""
        # Unit-level checks:
        # Jan 31 -> Feb 28: m_diff=1, dt=28, both >= 28
        assert _is_valid_cadence_step(date(2026, 1, 31), date(2026, 2, 28), "monthly")
        # Feb 28 -> Mar 31: m_diff=1, dt=31, both >= 28
        assert _is_valid_cadence_step(date(2026, 2, 28), date(2026, 3, 31), "monthly")
        # Mar 31 -> Apr 30: m_diff=1, dt=30, both >= 28
        assert _is_valid_cadence_step(date(2026, 3, 31), date(2026, 4, 30), "monthly")
        # Quarterly month-end: Jan 31 -> Apr 30: m_diff=3, dt=89, both >= 28
        assert _is_valid_cadence_step(date(2026, 1, 31), date(2026, 4, 30), "quarterly")
        # Leap-year annual: Feb 29, 2020 -> Feb 28, 2021: m_diff=12, dt=365, is_feb_leap
        assert _is_valid_cadence_step(date(2020, 2, 29), date(2021, 2, 28), "annual")
        # Leap-year annual: Feb 28, 2023 -> Feb 29, 2024: m_diff=12, dt=366, is_feb_leap
        assert _is_valid_cadence_step(date(2023, 2, 28), date(2024, 2, 29), "annual")

        # Integration check: 4 consecutive month-end transactions
        base_statement["transactions"] = [
            {
                "date": "2026-01-31",
                "description": "Monthly Office Lease",
                "debit": 45000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-02-28",
                "description": "Monthly Office Lease",
                "debit": 45000,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-03-31",
                "description": "Monthly Office Lease",
                "debit": 45000,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-04-30",
                "description": "Monthly Office Lease",
                "debit": 45000,
                "credit": 0,
                "source_row": 4,
            },
        ]
        result = detect_recurring_transactions(base_statement)
        assert result["recurring_streams_count"] == 1
        stream = result["recurring_streams"][0]
        assert stream["cadence"] == "monthly"
        assert stream["occurrence_count"] == 4
        assert stream["expected_next_date"] == "2026-05-31"
