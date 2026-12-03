"""Tests for unusual transaction detector in bank statement analytics."""

import copy
import json
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from app.analysis import (
    CALCULATION_ID_UNUSUAL_DETECTOR,
    detect_unusual_transactions,
)
from app.analysis.bank_kpis import (
    STATUS_AVAILABLE,
    STATUS_UNAVAILABLE,
    WARNING_MISSING_CURRENCY,
)

FIXTURES_DIR = Path(__file__).resolve().parents[3] / "contracts" / "examples"


@pytest.fixture
def synthetic_bank_statement() -> dict[str, Any]:
    """Load the shared canonical synthetic bank statement fixture."""
    with open(FIXTURES_DIR / "bank-statement.json", encoding="utf-8") as f:
        return json.load(f)


@pytest.fixture
def base_statement() -> dict[str, Any]:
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


# ==============================================================================
# 1. Package Exports and Calculation ID
# ==============================================================================
class TestPackageExportsAndConstants:
    """Tests ensuring public API exports and calculation ID match specification."""

    def test_exports_and_calculation_id(self) -> None:
        """detect_unusual_transactions and CALCULATION_ID_UNUSUAL_DETECTOR are exported."""
        assert callable(detect_unusual_transactions)
        assert CALCULATION_ID_UNUSUAL_DETECTOR == "bank.unusual_transactions.v1"


# ==============================================================================
# 2. Directional Amount Outliers
# ==============================================================================
class TestDirectionalAmountOutliers:
    """Tests covering Rule A: directional amount outlier detection with IQR and median floor."""

    def test_debit_amount_outlier_flagged(self, base_statement: dict[str, Any]) -> None:
        """A debit amount strictly exceeding the upper fence is flagged as amount_outlier."""
        # 7 debits: [100, 150, 200, 250, 300, 350, 2000]
        # median = 250. Lower half [100, 150, 200] -> Q1=150. Upper half [300, 350, 2000] -> Q3=350.
        # IQR = 200. Statistical upper fence = Q3 + 1.5*IQR = 350 + 300 = 650.
        # Median floor = 3.0 * 250 = 750. Final fence = max(650, 750) = 750.
        # 2000 > 750 -> flagged!
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Coffee 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Coffee 2",
                "debit": 150,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Coffee 3",
                "debit": 200,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Coffee 4",
                "debit": 250,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-05",
                "description": "Coffee 5",
                "debit": 300,
                "credit": 0,
                "source_row": 5,
            },
            {
                "date": "2026-01-06",
                "description": "Coffee 6",
                "debit": 350,
                "credit": 0,
                "source_row": 6,
            },
            {
                "date": "2026-01-07",
                "description": "Expensive Luxury Item",
                "debit": 2000,
                "credit": 0,
                "source_row": 7,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["total_debit_transactions"] == 7
        assert (
            result["statistical_summary"]["debit"]["evaluation_status"] == "evaluated"
        )
        assert result["statistical_summary"]["debit"]["median_amount"] == Decimal("250")
        assert result["statistical_summary"]["debit"]["q1_amount"] == Decimal("150")
        assert result["statistical_summary"]["debit"]["q3_amount"] == Decimal("350")
        assert result["statistical_summary"]["debit"]["iqr_amount"] == Decimal("200")
        assert result["statistical_summary"]["debit"]["upper_fence"] == Decimal("750")

        # The 2000 transaction should be flagged
        flagged = [
            t
            for t in result["unusual_transactions"]
            if "amount_outlier" in t["anomaly_types"]
        ]
        assert len(flagged) == 1
        assert flagged[0]["transaction_index"] == 6
        assert flagged[0]["amount"] == Decimal("2000")
        assert flagged[0]["direction"] == "debit"
        assert flagged[0]["review_recommended"] is True
        assert any(
            "exceeds statistical upper fence" in r for r in flagged[0]["reasons"]
        )

    def test_credit_amount_outlier_flagged(
        self, base_statement: dict[str, Any]
    ) -> None:
        """A credit amount strictly exceeding the credit upper fence is flagged."""
        # 7 credits: [1000, 1500, 2000, 2500, 3000, 3500, 20000]
        # median = 2500, Q1 = 1500, Q3 = 3500, IQR = 2000.
        # Statistical upper fence = 3500 + 1.5 * 2000 = 6500.
        # Median floor = 3.0 * 2500 = 7500. Final fence = 7500.
        # 20000 > 7500 -> flagged!
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Client Pay A",
                "debit": 0,
                "credit": 1000,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Client Pay B",
                "debit": 0,
                "credit": 1500,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Client Pay C",
                "debit": 0,
                "credit": 2000,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Client Pay D",
                "debit": 0,
                "credit": 2500,
                "source_row": 4,
            },
            {
                "date": "2026-01-05",
                "description": "Client Pay E",
                "debit": 0,
                "credit": 3000,
                "source_row": 5,
            },
            {
                "date": "2026-01-06",
                "description": "Client Pay F",
                "debit": 0,
                "credit": 3500,
                "source_row": 6,
            },
            {
                "date": "2026-01-07",
                "description": "Huge Unusual Inflow",
                "debit": 0,
                "credit": 20000,
                "source_row": 7,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["total_credit_transactions"] == 7
        assert (
            result["statistical_summary"]["credit"]["evaluation_status"] == "evaluated"
        )
        assert result["statistical_summary"]["credit"]["upper_fence"] == Decimal("7500")

        flagged = [
            t
            for t in result["unusual_transactions"]
            if "amount_outlier" in t["anomaly_types"]
        ]
        assert len(flagged) == 1
        assert flagged[0]["transaction_index"] == 6
        assert flagged[0]["amount"] == Decimal("20000")
        assert flagged[0]["direction"] == "credit"
        assert any(
            "Credit amount 20000 exceeds statistical upper fence" in r
            for r in flagged[0]["reasons"]
        )

    def test_independent_directional_pools(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Debits and credits do not distort each other's statistical thresholds."""
        # 5 normal debits around 100
        # 5 large credits around 50,000 (e.g. salary / investment)
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Coffee 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Coffee 2",
                "debit": 105,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Coffee 3",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Coffee 4",
                "debit": 95,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-05",
                "description": "Coffee 5",
                "debit": 100,
                "credit": 0,
                "source_row": 5,
            },
            {
                "date": "2026-01-01",
                "description": "Salary 1",
                "debit": 0,
                "credit": 50000,
                "source_row": 6,
            },
            {
                "date": "2026-01-02",
                "description": "Salary 2",
                "debit": 0,
                "credit": 50000,
                "source_row": 7,
            },
            {
                "date": "2026-01-03",
                "description": "Salary 3",
                "debit": 0,
                "credit": 50000,
                "source_row": 8,
            },
            {
                "date": "2026-01-04",
                "description": "Salary 4",
                "debit": 0,
                "credit": 50000,
                "source_row": 9,
            },
            {
                "date": "2026-01-05",
                "description": "Salary 5",
                "debit": 0,
                "credit": 50000,
                "source_row": 10,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        # Debit upper fence is determined solely by the debits (~100), not inflated by 50,000
        debit_summary = result["statistical_summary"]["debit"]
        assert debit_summary["median_amount"] == Decimal("100")
        assert debit_summary["upper_fence"] <= Decimal("310")

        # Credit upper fence is determined solely by credits (~50,000)
        credit_summary = result["statistical_summary"]["credit"]
        assert credit_summary["median_amount"] == Decimal("50000")
        assert credit_summary["upper_fence"] >= Decimal("50000")

        # Neither should have amount outliers because all are regular within their directional pool
        amount_outliers = [
            t
            for t in result["unusual_transactions"]
            if "amount_outlier" in t["anomaly_types"]
        ]
        assert len(amount_outliers) == 0

    def test_median_floor_on_flat_distributions(
        self, base_statement: dict[str, Any]
    ) -> None:
        """When IQR is 0, median floor prevents false positive outliers."""
        # 6 debits: five 100.00 and one 110.00
        # Sorted: [100, 100, 100, 100, 100, 110]
        # median = 100. Lower half [100, 100, 100] -> Q1=100. Upper half [100, 100, 110] -> Q3=100.
        # IQR = 0. Upper fence = 100 + 1.5 * 0 = 100.
        # Without median floor, 110 would be flagged!
        # With median floor = 3.0 * 100 = 300, final fence is max(100, 300) = 300.
        # So 110 is NOT flagged!
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Subscription 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Subscription 2",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Subscription 3",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Subscription 4",
                "debit": 100,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-05",
                "description": "Subscription 5",
                "debit": 100,
                "credit": 0,
                "source_row": 5,
            },
            {
                "date": "2026-01-06",
                "description": "Subscription 6",
                "debit": 110,
                "credit": 0,
                "source_row": 6,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        debit_summary = result["statistical_summary"]["debit"]
        assert debit_summary["median_amount"] == Decimal("100")
        assert debit_summary["iqr_amount"] == Decimal("0")
        assert debit_summary["upper_fence"] == Decimal("300")

        amount_outliers = [
            t
            for t in result["unusual_transactions"]
            if "amount_outlier" in t["anomaly_types"]
        ]
        assert len(amount_outliers) == 0

    def test_custom_multipliers(self, base_statement: dict[str, Any]) -> None:
        """Custom iqr_multiplier and median_multiplier parameters are applied."""
        # 7 debits: [100, 150, 200, 250, 300, 350, 800]
        # median = 250, Q1 = 150, Q3 = 350, IQR = 200.
        # Default: fence = max(350 + 1.5*200, 3.0*250) = max(650, 750) = 750 -> 800 > 750 triggers
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Item 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Item 2",
                "debit": 150,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Item 3",
                "debit": 200,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Item 4",
                "debit": 250,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-05",
                "description": "Item 5",
                "debit": 300,
                "credit": 0,
                "source_row": 5,
            },
            {
                "date": "2026-01-06",
                "description": "Item 6",
                "debit": 350,
                "credit": 0,
                "source_row": 6,
            },
            {
                "date": "2026-01-07",
                "description": "Item 7",
                "debit": 800,
                "credit": 0,
                "source_row": 7,
            },
        ]

        res_default = detect_unusual_transactions(base_statement)
        outliers_default = [
            t
            for t in res_default["unusual_transactions"]
            if "amount_outlier" in t["anomaly_types"]
        ]
        assert len(outliers_default) == 1
        assert outliers_default[0]["amount"] == Decimal("800")

        # With custom median_multiplier=4.0: floor = 4.0 * 250 = 1000.
        # Final fence = max(650, 1000) = 1000. 800 <= 1000 -> does NOT trigger!
        res_custom = detect_unusual_transactions(
            base_statement,
            median_multiplier=Decimal("4.0"),
        )
        outliers_custom = [
            t
            for t in res_custom["unusual_transactions"]
            if "amount_outlier" in t["anomaly_types"]
        ]
        assert len(outliers_custom) == 0


# ==============================================================================
# 3. Spending Concentration Spike
# ==============================================================================
class TestSpendingConcentrationSpikes:
    """Tests covering Rule B: single debit concentration spikes."""

    def test_spending_spike_flagged_at_default_thirty_percent(
        self, base_statement: dict[str, Any]
    ) -> None:
        """A debit transaction exceeding 30% of total debit spending is flagged."""
        # 4 debits: [100, 100, 100, 700]. Total debit spending = 1000.
        # Transaction 3: 700 / 1000 = 70.0% >= 30.0% -> flagged
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Item 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Item 2",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Item 3",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Large Appliance",
                "debit": 700,
                "credit": 0,
                "source_row": 4,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        spikes = [
            t
            for t in result["unusual_transactions"]
            if "spending_spike" in t["anomaly_types"]
        ]
        assert len(spikes) == 1
        assert spikes[0]["transaction_index"] == 3
        assert spikes[0]["amount"] == Decimal("700")
        assert any(
            "accounts for 70.0% of total statement debit spending" in r
            for r in spikes[0]["reasons"]
        )

    def test_four_debit_minimum_requirement(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Spending concentration spikes require at least 4 valid debit transactions."""
        # 3 debits: [100, 100, 800]. Total = 1000. 800 is 80%, but count=3 < 4, so no spike flagged.
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Item 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Item 2",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Big Item",
                "debit": 800,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        spikes = [
            t
            for t in result["unusual_transactions"]
            if "spending_spike" in t["anomaly_types"]
        ]
        assert len(spikes) == 0

    def test_custom_spike_threshold(self, base_statement: dict[str, Any]) -> None:
        """Custom spike_percentage_threshold is respected."""
        # 4 debits: [100, 100, 100, 200]. Total = 500. 200 is 40.0%.
        # With default 30%, it triggers. With custom 50%, it does NOT trigger.
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Item 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Item 2",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Item 3",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Moderate Item",
                "debit": 200,
                "credit": 0,
                "source_row": 4,
            },
        ]

        res_default = detect_unusual_transactions(base_statement)
        spikes_default = [
            t
            for t in res_default["unusual_transactions"]
            if "spending_spike" in t["anomaly_types"]
        ]
        assert len(spikes_default) == 1

        res_custom = detect_unusual_transactions(
            base_statement, spike_percentage_threshold=Decimal("50.0")
        )
        spikes_custom = [
            t
            for t in res_custom["unusual_transactions"]
            if "spending_spike" in t["anomaly_types"]
        ]
        assert len(spikes_custom) == 0

    def test_credits_do_not_contribute_to_debit_spending(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Credits are completely ignored when computing debit spending concentration."""
        # 4 debits: [100, 100, 100, 200]. Total debit spending = 500. 200 / 500 = 40.0% >= 30.0%.
        # If credits of 10,000 were incorrectly added, total would be 10,500 and 200 / 10500 = 1.9% (no spike).
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Item 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Item 2",
                "debit": 100,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Item 3",
                "debit": 100,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Item 4",
                "debit": 200,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-01",
                "description": "Large Deposit",
                "debit": 0,
                "credit": 10000,
                "source_row": 5,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        spikes = [
            t
            for t in result["unusual_transactions"]
            if "spending_spike" in t["anomaly_types"]
        ]
        assert len(spikes) == 1
        assert spikes[0]["transaction_index"] == 3


# ==============================================================================
# 4. Same-Day Velocity Burst
# ==============================================================================
class TestSameDayVelocityBursts:
    """Tests covering Rule C: same-day merchant velocity bursts."""

    def test_three_same_day_transactions_flagged(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Three transactions on the exact calendar date with same normalized description are flagged."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "Uber Trip",
                "debit": 25,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-15",
                "description": "UBER *TRIP*",
                "debit": 30,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-15",
                "description": "uber trip",
                "debit": 28,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        bursts = [
            t
            for t in result["unusual_transactions"]
            if "high_frequency_burst" in t["anomaly_types"]
        ]
        assert len(bursts) == 3
        for b in bursts:
            assert b["review_recommended"] is True
            assert any(
                "High transaction frequency: 3 transactions to" in r
                for r in b["reasons"]
            )
            assert any(
                "on 2026-01-15 within a single calendar day" in r for r in b["reasons"]
            )

    def test_two_same_day_transactions_not_flagged(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Two transactions on the same date are below the 3-transaction burst threshold."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "Coffee Shop",
                "debit": 5,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-15",
                "description": "Coffee Shop",
                "debit": 5,
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        bursts = [
            t
            for t in result["unusual_transactions"]
            if "high_frequency_burst" in t["anomaly_types"]
        ]
        assert len(bursts) == 0

    def test_three_transactions_on_different_dates_not_flagged(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Three transactions to the same merchant on distinct calendar dates do not trigger burst."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "Starbucks Coffee",
                "debit": 5,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-16",
                "description": "Starbucks Coffee",
                "debit": 5,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-17",
                "description": "Starbucks Coffee",
                "debit": 5,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        bursts = [
            t
            for t in result["unusual_transactions"]
            if "high_frequency_burst" in t["anomaly_types"]
        ]
        assert len(bursts) == 0


# ==============================================================================
# 5. Account Penalty or Fee Narratives
# ==============================================================================
class TestAccountPenaltyAndFees:
    """Tests covering Rule D: account penalty, overdraft, and fee events."""

    @pytest.mark.parametrize(
        ("keyword", "narrative"),
        [
            ("penalty", "Monthly late penalty charge"),
            ("overdraft", "Account overdraft protection fee"),
            ("late fee", "Credit card late fee applied"),
            ("insufficient funds", "Insufficient funds fee NSF"),
            ("bounced", "Bounced cheque penalty"),
            ("dishonor", "Payment dishonor fee"),
            ("dishonour", "Cheque dishonour charges"),
            ("chargeback", "Disputed item chargeback fee"),
            ("reversal fee", "ACH reversal fee"),
            ("interest charge", "Monthly finance interest charge"),
        ],
    )
    def test_all_penalty_and_fee_keywords(
        self, base_statement: dict[str, Any], keyword: str, narrative: str
    ) -> None:
        """Every specified penalty/fee keyword triggers account_penalty_or_fee anomaly."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": narrative,
                "debit": 35,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = detect_unusual_transactions(base_statement)

        fees = [
            t
            for t in result["unusual_transactions"]
            if "account_penalty_or_fee" in t["anomaly_types"]
        ]
        assert len(fees) == 1
        assert fees[0]["transaction_index"] == 0
        assert fees[0]["amount"] == Decimal("35")
        assert any("Account penalty or fee detected" in r for r in fees[0]["reasons"])

    def test_benign_narratives_not_flagged(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Benign narratives without penalty keywords are not flagged."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Fresh Organic Groceries",
                "debit": 50,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-11",
                "description": "Monthly Salary Credit",
                "debit": 0,
                "credit": 3500,
                "source_row": 2,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        fees = [
            t
            for t in result["unusual_transactions"]
            if "account_penalty_or_fee" in t["anomaly_types"]
        ]
        assert len(fees) == 0


# ==============================================================================
# 6. Multiple Anomalies on One Transaction
# ==============================================================================
class TestMultiAnomalyTransactions:
    """Tests covering transactions that trigger multiple independent detection rules."""

    def test_single_transaction_multiple_anomalies(
        self, base_statement: dict[str, Any]
    ) -> None:
        """A single transaction triggering multiple rules contains all types and reasons without duplicate entries."""
        # Statement has 7 debits:
        # [10, 10, 10, 10, 10, 10, 5000].
        # Transaction 6 (amount 5000) is:
        # 1. amount_outlier (5000 exceeds upper fence ~30)
        # 2. spending_spike (5000 / 5060 = 98.8% >= 30%)
        # 3. account_penalty_or_fee (narrative contains "overdraft")
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Coffee 1",
                "debit": 10,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Coffee 2",
                "debit": 10,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Coffee 3",
                "debit": 10,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Coffee 4",
                "debit": 10,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-05",
                "description": "Coffee 5",
                "debit": 10,
                "credit": 0,
                "source_row": 5,
            },
            {
                "date": "2026-01-06",
                "description": "Coffee 6",
                "debit": 10,
                "credit": 0,
                "source_row": 6,
            },
            {
                "date": "2026-01-07",
                "description": "Massive Overdraft Penalty Charge",
                "debit": 5000,
                "credit": 0,
                "source_row": 7,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        assert result["unusual_transactions_count"] == 1
        tx = result["unusual_transactions"][0]
        assert tx["transaction_index"] == 6
        assert tx["amount"] == Decimal("5000")
        assert tx["anomaly_types"] == [
            "amount_outlier",
            "spending_spike",
            "account_penalty_or_fee",
        ]
        assert len(tx["reasons"]) == 3
        assert any("exceeds statistical upper fence" in r for r in tx["reasons"])
        assert any("of total statement debit spending" in r for r in tx["reasons"])
        assert any("Account penalty or fee detected" in r for r in tx["reasons"])

    def test_deterministic_ordering_by_transaction_index(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Unusual transactions are strictly ordered by transaction_index ascending."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Late Fee 1",
                "debit": 20,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Coffee",
                "debit": 5,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Overdraft 2",
                "debit": 30,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        indices = [t["transaction_index"] for t in result["unusual_transactions"]]
        assert indices == [0, 2]
        assert indices == sorted(indices)


# ==============================================================================
# 7. Insufficient Sample Size Handling
# ==============================================================================
class TestInsufficientDataHandling:
    """Tests covering insufficient sample size behavior and non-statistical rule operation."""

    def test_insufficient_sample_size_skips_outliers_with_warning(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Statements with count < min_sample_size set insufficient_data and emit diagnostic warning."""
        # 3 debits (< 5 min_sample_size)
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Lunch A",
                "debit": 15,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Lunch B",
                "debit": 15,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Huge Outlier",
                "debit": 15000,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        debit_summary = result["statistical_summary"]["debit"]
        assert debit_summary["count"] == 3
        assert debit_summary["evaluation_status"] == "insufficient_data"

        # Diagnostic warning emitted
        assert any(
            "Insufficient debit sample size (count: 3, minimum required: 5)" in w
            for w in result["warnings"]
        )

        # Statistical amount outlier is NOT flagged because thresholds were not evaluated
        amount_outliers = [
            t
            for t in result["unusual_transactions"]
            if "amount_outlier" in t["anomaly_types"]
        ]
        assert len(amount_outliers) == 0

    def test_non_statistical_rules_operate_despite_insufficient_data(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Non-statistical rules (fees, velocity bursts) continue to evaluate when statistical sample is insufficient."""
        # 3 transactions: insufficient for statistical outlier (<5), but triggers high_frequency_burst and account fee
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Late Fee",
                "debit": 25,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Late Fee",
                "debit": 25,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-10",
                "description": "Late Fee",
                "debit": 25,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        assert (
            result["statistical_summary"]["debit"]["evaluation_status"]
            == "insufficient_data"
        )
        assert result["unusual_transactions_count"] == 3

        for t in result["unusual_transactions"]:
            assert "high_frequency_burst" in t["anomaly_types"]
            assert "account_penalty_or_fee" in t["anomaly_types"]


# ==============================================================================
# 8. Clean Statements & Canonical Fixture Integration
# ==============================================================================
class TestCleanStatementsAndCanonicalFixture:
    """Tests covering clean statements with zero anomalies and canonical synthetic fixture."""

    def test_clean_statement_zero_anomalies(
        self, base_statement: dict[str, Any]
    ) -> None:
        """A clean, balanced statement returns 0 unusual transactions and empty unusual_transactions list."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Groceries",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Utilities",
                "debit": 120,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Pharmacy",
                "debit": 90,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Stationery",
                "debit": 110,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-05",
                "description": "Fuel",
                "debit": 105,
                "credit": 0,
                "source_row": 5,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["unusual_transactions_count"] == 0
        assert result["unusual_transactions"] == []
        assert result["warnings"] == []
        assert result["source_refs"] == [
            {
                "document_id": "10000000-0000-4000-8000-000000000001",
                "sheet_name": None,
                "source_rows": [],
                "field_paths": [],
            }
        ]

    def test_canonical_fixture_integration(
        self, synthetic_bank_statement: dict[str, Any]
    ) -> None:
        """Runs successfully on the shared canonical contracts/examples/bank-statement.json fixture."""
        result = detect_unusual_transactions(synthetic_bank_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["calculation_id"] == CALCULATION_ID_UNUSUAL_DETECTOR
        assert result["currency"] == "INR"
        assert result["total_transactions_evaluated"] > 0
        assert isinstance(result["unusual_transactions_count"], int)
        assert isinstance(result["statistical_summary"], dict)
        assert "debit" in result["statistical_summary"]
        assert "credit" in result["statistical_summary"]


# ==============================================================================
# 9. Currency Policy & Defensive Handling
# ==============================================================================
class TestCurrencyAndDefensiveHandling:
    """Tests covering missing currency, empty statement, and structural error handling."""

    def test_missing_currency_policy(self, base_statement: dict[str, Any]) -> None:
        """Missing currency returns unavailable with preserved calculations and warnings."""
        base_statement["currency"] = None
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Overdraft Fee",
                "debit": 50,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = detect_unusual_transactions(base_statement)

        assert result["status"] == STATUS_UNAVAILABLE
        assert result["reason"] == WARNING_MISSING_CURRENCY
        assert result["currency"] is None
        assert result["warnings"][0] == WARNING_MISSING_CURRENCY
        # Preserved calculations
        assert result["unusual_transactions_count"] == 1
        assert len(result["source_refs"][0]["field_paths"]) > 0

    @pytest.mark.parametrize("invalid_currency", [None, "", "   ", 123, False])
    def test_invalid_currency_code(
        self, base_statement: dict[str, Any], invalid_currency: Any
    ) -> None:
        """Invalid currency returns unavailable with WARNING_MISSING_CURRENCY."""
        base_statement["currency"] = invalid_currency
        result = detect_unusual_transactions(base_statement)
        assert result["status"] == STATUS_UNAVAILABLE
        assert result["reason"] == WARNING_MISSING_CURRENCY
        assert result["currency"] is None

    def test_empty_transactions_list(self, base_statement: dict[str, Any]) -> None:
        """Empty transactions list returns available with zero counts and insufficient_data status."""
        base_statement["transactions"] = []

        result = detect_unusual_transactions(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["total_transactions_evaluated"] == 0
        assert result["total_debit_transactions"] == 0
        assert result["total_credit_transactions"] == 0
        assert result["unusual_transactions_count"] == 0
        assert result["unusual_transactions"] == []
        assert result["warnings"] == []
        assert (
            result["statistical_summary"]["debit"]["evaluation_status"]
            == "insufficient_data"
        )
        assert (
            result["statistical_summary"]["credit"]["evaluation_status"]
            == "insufficient_data"
        )

    def test_empty_transactions_with_missing_currency(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Empty transactions list with missing currency returns unavailable."""
        base_statement["currency"] = None
        base_statement["transactions"] = []

        result = detect_unusual_transactions(base_statement)

        assert result["status"] == STATUS_UNAVAILABLE
        assert result["reason"] == WARNING_MISSING_CURRENCY
        assert result["total_transactions_evaluated"] == 0
        assert result["unusual_transactions_count"] == 0

    def test_missing_transactions_key(self) -> None:
        """Missing transactions key returns unavailable envelope."""
        statement = {"bank": "Demo Bank", "currency": "INR"}
        result = detect_unusual_transactions(statement)
        assert result["status"] == STATUS_UNAVAILABLE
        assert "Missing required 'transactions'" in result["reason"]
        assert result["total_transactions_evaluated"] == 0

    def test_non_dictionary_statement_data(self) -> None:
        """Non-dictionary statement data returns unavailable envelope."""
        result = detect_unusual_transactions("not_a_dict")  # type: ignore[arg-type]
        assert result["status"] == STATUS_UNAVAILABLE
        assert "Missing required 'transactions'" in result["reason"]

    def test_transactions_must_be_list(self, base_statement: dict[str, Any]) -> None:
        """Non-list transactions value returns unavailable envelope."""
        base_statement["transactions"] = "not_a_list"
        result = detect_unusual_transactions(base_statement)
        assert result["status"] == STATUS_UNAVAILABLE
        assert "'transactions' must be a non-null list." in result["reason"]


# ==============================================================================
# 10. Invalid Transaction Records & Edge Cases
# ==============================================================================
class TestInvalidTransactionsAndEdgeCases:
    """Tests covering exclusion of malformed transaction records with diagnostic warnings."""

    def test_non_dict_transaction_excluded(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Non-dict transaction item is excluded with diagnostic warning."""
        base_statement["transactions"] = ["invalid_tx"]
        result = detect_unusual_transactions(base_statement)
        assert result["total_transactions_evaluated"] == 1
        assert result["total_debit_transactions"] == 0
        assert any("must be a dictionary" in w for w in result["warnings"])

    def test_invalid_source_row_excluded(self, base_statement: dict[str, Any]) -> None:
        """Invalid source_row (non-positive, bool, non-int) excludes the record."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Tx",
                "debit": 10,
                "credit": 0,
                "source_row": 0,
            },
            {
                "date": "2026-01-02",
                "description": "Tx",
                "debit": 10,
                "credit": 0,
                "source_row": True,
            },
            {
                "date": "2026-01-03",
                "description": "Tx",
                "debit": 10,
                "credit": 0,
                "source_row": "12",
            },
        ]
        result = detect_unusual_transactions(base_statement)
        assert result["total_debit_transactions"] == 0
        assert len(result["warnings"]) == 3
        assert all("invalid source_row" in w for w in result["warnings"])

    def test_missing_source_row_permitted(self, base_statement: dict[str, Any]) -> None:
        """Missing or None source_row is permitted and processed safely."""
        base_statement["transactions"] = [
            {"date": "2026-01-01", "description": "Late Fee", "debit": 10, "credit": 0}
        ]
        result = detect_unusual_transactions(base_statement)
        assert result["unusual_transactions_count"] == 1
        assert result["unusual_transactions"][0]["source_row"] is None
        assert result["unusual_transactions"][0]["source_refs"][0]["source_rows"] == []

    def test_invalid_dates_excluded(self, base_statement: dict[str, Any]) -> None:
        """Missing or malformed date fields are excluded with diagnostic warnings."""
        base_statement["transactions"] = [
            {"description": "Tx", "debit": 10, "credit": 0},
            {"date": "not-a-date", "description": "Tx", "debit": 10, "credit": 0},
        ]
        result = detect_unusual_transactions(base_statement)
        assert result["total_debit_transactions"] == 0
        assert any("missing required 'date'" in w for w in result["warnings"])
        assert any("invalid date" in w for w in result["warnings"])

    def test_invalid_descriptions_excluded(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Missing, blank, or non-alphanumeric descriptions are excluded with diagnostic warnings."""
        base_statement["transactions"] = [
            {"date": "2026-01-01", "debit": 10, "credit": 0},
            {"date": "2026-01-01", "description": "   ", "debit": 10, "credit": 0},
            {
                "date": "2026-01-01",
                "description": "---***---",
                "debit": 10,
                "credit": 0,
            },
        ]
        result = detect_unusual_transactions(base_statement)
        assert result["total_debit_transactions"] == 0
        assert any("missing required 'description'" in w for w in result["warnings"])
        assert any("invalid description" in w for w in result["warnings"])
        assert any(
            "contains no alphanumeric characters" in w for w in result["warnings"]
        )

    def test_invalid_amounts_excluded(self, base_statement: dict[str, Any]) -> None:
        """Missing, non-numeric, or negative debit/credit values are excluded with diagnostic warnings."""
        base_statement["transactions"] = [
            {"date": "2026-01-01", "description": "Tx", "debit": "abc", "credit": 0},
            {"date": "2026-01-01", "description": "Tx", "debit": -50, "credit": 0},
            {"date": "2026-01-01", "description": "Tx", "debit": 0, "credit": "xyz"},
            {"date": "2026-01-01", "description": "Tx", "debit": 0, "credit": -100},
        ]
        result = detect_unusual_transactions(base_statement)
        assert result["total_debit_transactions"] == 0
        assert result["total_credit_transactions"] == 0
        assert any("invalid non-numeric debit" in w for w in result["warnings"])
        assert any("negative debit magnitude" in w for w in result["warnings"])
        assert any("invalid non-numeric credit" in w for w in result["warnings"])
        assert any("negative credit magnitude" in w for w in result["warnings"])

    def test_zero_value_and_dual_positive_excluded(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Zero-value and dual-positive movements are excluded with diagnostic warnings."""
        base_statement["transactions"] = [
            {"date": "2026-01-01", "description": "Zero Tx", "debit": 0, "credit": 0},
            {
                "date": "2026-01-02",
                "description": "Dual Tx",
                "debit": 100,
                "credit": 100,
            },
        ]
        result = detect_unusual_transactions(base_statement)
        assert result["total_debit_transactions"] == 0
        assert result["total_credit_transactions"] == 0
        assert any("zero credit and debit" in w for w in result["warnings"])
        assert any("both credit and debit positive" in w for w in result["warnings"])


# ==============================================================================
# 11. Parameter Validation
# ==============================================================================
class TestParameterValidation:
    """Tests covering validation of function keyword arguments."""

    def test_invalid_iqr_multiplier(self, base_statement: dict[str, Any]) -> None:
        """Negative, NaN, Inf, non-numeric, or boolean iqr_multiplier returns unavailable."""
        for invalid_val in [-1, float("nan"), float("inf"), "abc", True]:
            res = detect_unusual_transactions(
                base_statement, iqr_multiplier=invalid_val
            )  # type: ignore[arg-type]
            assert res["status"] == STATUS_UNAVAILABLE
            assert "Invalid iqr_multiplier" in res["reason"]

    def test_invalid_min_sample_size(self, base_statement: dict[str, Any]) -> None:
        """min_sample_size < 2, boolean, float, or string returns unavailable."""
        for invalid_val in [1, 0, -5, True, False, 3.5, "5"]:
            res = detect_unusual_transactions(
                base_statement, min_sample_size=invalid_val
            )  # type: ignore[arg-type]
            assert res["status"] == STATUS_UNAVAILABLE
            assert "Invalid min_sample_size" in res["reason"]

    def test_invalid_spike_percentage_threshold(
        self, base_statement: dict[str, Any]
    ) -> None:
        """spike_percentage_threshold out of range [0, 100], NaN, or boolean returns unavailable."""
        for invalid_val in [-1, 101, float("nan"), float("inf"), True, "30"]:
            res = detect_unusual_transactions(
                base_statement, spike_percentage_threshold=invalid_val
            )  # type: ignore[arg-type]
            assert res["status"] == STATUS_UNAVAILABLE
            assert "Invalid spike_percentage_threshold" in res["reason"]

    def test_invalid_median_multiplier(self, base_statement: dict[str, Any]) -> None:
        """Negative, NaN, Inf, or boolean median_multiplier returns unavailable."""
        for invalid_val in [-1, float("nan"), float("inf"), True, "3.0"]:
            res = detect_unusual_transactions(
                base_statement, median_multiplier=invalid_val
            )  # type: ignore[arg-type]
            assert res["status"] == STATUS_UNAVAILABLE
            assert "Invalid median_multiplier" in res["reason"]


# ==============================================================================
# 12. Decimal Precision, Immutability & Traceability
# ==============================================================================
class TestPrecisionImmutabilityAndTraceability:
    """Tests covering strict Decimal types, input immutability, and source traceability."""

    def test_decimal_types_throughout_statistical_summary(
        self, base_statement: dict[str, Any]
    ) -> None:
        """All monetary statistics in statistical_summary and flagged transactions are Decimal."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Item 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Item 2",
                "debit": 150,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-03",
                "description": "Item 3",
                "debit": 200,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-04",
                "description": "Item 4",
                "debit": 250,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-05",
                "description": "Item 5",
                "debit": 3000,
                "credit": 0,
                "source_row": 5,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        debit_summary = result["statistical_summary"]["debit"]
        assert isinstance(debit_summary["median_amount"], Decimal)
        assert isinstance(debit_summary["q1_amount"], Decimal)
        assert isinstance(debit_summary["q3_amount"], Decimal)
        assert isinstance(debit_summary["iqr_amount"], Decimal)
        assert isinstance(debit_summary["upper_fence"], Decimal)

        for tx in result["unusual_transactions"]:
            assert isinstance(tx["amount"], Decimal)

    def test_input_immutability(self, base_statement: dict[str, Any]) -> None:
        """Caller statement dictionary is not mutated during execution."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Tx 1",
                "debit": 100,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-02",
                "description": "Overdraft",
                "debit": 50,
                "credit": 0,
                "source_row": 2,
            },
        ]
        original_copy = copy.deepcopy(base_statement)

        detect_unusual_transactions(base_statement)

        assert base_statement == original_copy

    def test_source_references_traceability(
        self, base_statement: dict[str, Any]
    ) -> None:
        """Source references correctly map 1-based source rows and field paths."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-01",
                "description": "Normal Item",
                "debit": 50,
                "credit": 0,
                "source_row": 10,
            },
            {
                "date": "2026-01-02",
                "description": "Overdraft Penalty",
                "debit": 150,
                "credit": 0,
                "source_row": 25,
            },
        ]

        result = detect_unusual_transactions(base_statement)

        assert result["unusual_transactions_count"] == 1
        tx = result["unusual_transactions"][0]

        # Transaction-level source refs
        assert len(tx["source_refs"]) == 1
        ref = tx["source_refs"][0]
        assert ref["document_id"] == "10000000-0000-4000-8000-000000000001"
        assert ref["source_rows"] == [25]
        assert ref["field_paths"] == [
            "transactions[1].description",
            "transactions[1].debit",
        ]

        # Root-level source refs
        assert result["source_refs"] == [
            {
                "document_id": "10000000-0000-4000-8000-000000000001",
                "sheet_name": None,
                "source_rows": [25],
                "field_paths": ["transactions[1].description", "transactions[1].debit"],
            }
        ]
