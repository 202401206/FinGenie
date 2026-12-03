"""Tests for spending category analyzer in bank statement analytics."""

import copy
import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.analysis import (
    CALCULATION_ID_SPENDING_CATEGORIES,
    analyze_spending_categories,
)
from app.analysis.bank_kpis import (
    STATUS_AVAILABLE,
    STATUS_UNAVAILABLE,
    WARNING_MISSING_CURRENCY,
)

FIXTURES_DIR = Path(__file__).resolve().parents[3] / "contracts" / "examples"


@pytest.fixture
def synthetic_bank_statement() -> dict:
    """Load the shared canonical synthetic bank statement fixture."""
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


class TestSpendingCategoryBasicAndOrder:
    """Tests covering category output structure, calculation ID, and fixed category ordering."""

    def test_fixed_seven_categories_order(self, base_statement: dict) -> None:
        """Always return exactly the seven designated categories in the specified order."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Starbucks Coffee",
                "debit": 350,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = analyze_spending_categories(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["calculation_id"] == CALCULATION_ID_SPENDING_CATEGORIES
        assert result["total_transactions_evaluated"] == 1
        assert result["total_debit_transactions"] == 1
        assert result["total_spending"] == Decimal("350")

        expected_order = [
            "Food and Groceries",
            "Shopping",
            "Travel and Transport",
            "Bills and Utilities",
            "Healthcare",
            "Entertainment",
            "Other",
        ]
        actual_order = [c["category"] for c in result["categories"]]
        assert actual_order == expected_order
        assert len(result["categories"]) == 7

    def test_all_categories_present_even_when_empty(self, base_statement: dict) -> None:
        """Categories with zero transactions are still present with zero amount and count."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Zomato Food Delivery",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = analyze_spending_categories(base_statement)

        categories_by_name = {c["category"]: c for c in result["categories"]}
        food = categories_by_name["Food and Groceries"]
        assert food["amount"] == Decimal("500")
        assert food["percentage"] == Decimal("100.00")
        assert food["transaction_count"] == 1

        for other_cat in [
            "Shopping",
            "Travel and Transport",
            "Bills and Utilities",
            "Healthcare",
            "Entertainment",
            "Other",
        ]:
            cat = categories_by_name[other_cat]
            assert cat["amount"] == Decimal("0")
            assert cat["percentage"] == Decimal("0.00")
            assert cat["transaction_count"] == 0
            assert cat["transactions"] == []


class TestSpendingCategoryKeywords:
    """Tests covering representative keyword matching for each category."""

    @pytest.mark.parametrize(
        ("description", "expected_category"),
        [
            # Food and Groceries
            ("Local Supermarket Provisions", "Food and Groceries"),
            ("Swiggy Order Delivery", "Food and Groceries"),
            ("Zomato Dinner Dine-in", "Food and Groceries"),
            ("Blinkit Express Groceries", "Food and Groceries"),
            ("McDonalds Burger Outlet", "Food and Groceries"),
            ("Domino Pizza Order", "Food and Groceries"),
            ("Starbucks Reserve Cafe", "Food and Groceries"),
            ("Daily Bread Bakery and Dairy", "Food and Groceries"),
            ("Subway Sandwich Club", "Food and Groceries"),
            # Shopping
            ("Amazon Marketplace India", "Shopping"),
            ("Flipkart Online Shopping Store", "Shopping"),
            ("Myntra Fashion Apparel Store", "Shopping"),
            ("Zara Clothing and Footwear", "Shopping"),
            ("Croma Electronics Mall", "Shopping"),
            ("Ikea Furniture Store", "Shopping"),
            ("Reliance Digital Outlet", "Shopping"),
            ("City Center Mall Boutique", "Shopping"),
            # Travel and Transport
            ("Uber City Ride Trip", "Travel and Transport"),
            ("Ola Cabs Airport Taxi", "Travel and Transport"),
            ("Rapido Bike Taxi", "Travel and Transport"),
            ("IRCTC Railway Ticket", "Travel and Transport"),
            ("IndiGo Flight Booking", "Travel and Transport"),
            ("HPCL Petrol Fuel Station", "Travel and Transport"),
            ("Fastag Toll Plaza", "Travel and Transport"),
            ("Redbus Interstate Bus", "Travel and Transport"),
            ("MakeMyTrip Flight Reservation", "Travel and Transport"),
            ("Airbnb Vacation Rental", "Travel and Transport"),
            # Bills and Utilities
            ("Torrent Power Electricity Bill", "Bills and Utilities"),
            ("City Water Utility Payment", "Bills and Utilities"),
            ("Airtel Broadband Wifi Bill", "Bills and Utilities"),
            ("Jio Telecom Postpaid Recharge", "Bills and Utilities"),
            ("Vodafone Vi Mobile Recharge", "Bills and Utilities"),
            ("Tata Play DTH Recharge", "Bills and Utilities"),
            ("Monthly Apartment Rent Transfer", "Bills and Utilities"),
            ("Society Maintenance Quarterly", "Bills and Utilities"),
            ("Indane LPG Gas Cylinder", "Bills and Utilities"),
            ("Adani Piped Gas Bill", "Bills and Utilities"),
            # Healthcare
            ("Apollo Hospital Consultation", "Healthcare"),
            ("Max Healthcare Clinic", "Healthcare"),
            ("Dr Sharma Doctor Consultation", "Healthcare"),
            ("MedPlus Pharmacy Chemist", "Healthcare"),
            ("Tata 1mg Medicine Online", "Healthcare"),
            ("PharmEasy Health Diagnostics Lab", "Healthcare"),
            ("City Dental Clinic Care", "Healthcare"),
            ("Health Insurance Mediclaim Premium", "Healthcare"),
            # Entertainment
            ("Netflix Monthly Subscription", "Entertainment"),
            ("Spotify Premium Music", "Entertainment"),
            ("Disney Hotstar VIP", "Entertainment"),
            ("PVR Cinemas Movie Ticket", "Entertainment"),
            ("BookMyShow Cinema Tickets", "Entertainment"),
            ("Sony PlayStation Network Store", "Entertainment"),
            ("Steam Games Digital Store", "Entertainment"),
            ("Live Music Concert Pass", "Entertainment"),
        ],
    )
    def test_representative_keyword_matching(
        self, base_statement: dict, description: str, expected_category: str
    ) -> None:
        """Each representative keyword correctly classifies into its expected category."""
        base_statement["transactions"] = [
            {
                "date": "2026-02-15",
                "description": description,
                "debit": 1000,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = analyze_spending_categories(base_statement)
        categories_by_name = {c["category"]: c for c in result["categories"]}

        assert categories_by_name[expected_category]["amount"] == Decimal("1000")
        assert categories_by_name[expected_category]["transaction_count"] == 1


class TestSpendingCategoryMerchantOverrides:
    """Tests covering multi-word overrides applied before general keyword matching."""

    @pytest.mark.parametrize(
        ("description", "expected_category"),
        [
            ("Uber Eats Order #9921", "Food and Groceries"),
            ("Amazon Fresh Grocery Delivery", "Food and Groceries"),
            ("Amazon Pantry Monthly Provisions", "Food and Groceries"),
            ("Google Play Apps and Subscriptions", "Entertainment"),
            ("Apple TV Streaming Monthly", "Entertainment"),
            ("Prime Video Annual Subscription", "Entertainment"),
        ],
    )
    def test_multi_word_merchant_overrides(
        self, base_statement: dict, description: str, expected_category: str
    ) -> None:
        """Multi-word overrides take precedence over generic single keywords."""
        base_statement["transactions"] = [
            {
                "date": "2026-03-01",
                "description": description,
                "debit": 650,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = analyze_spending_categories(base_statement)
        categories_by_name = {c["category"]: c for c in result["categories"]}

        assert categories_by_name[expected_category]["amount"] == Decimal("650")
        assert categories_by_name[expected_category]["transaction_count"] == 1


class TestSpendingCategoryConflictsAndPriority:
    """Tests covering longest-phrase matching and priority resolution."""

    def test_longest_matching_keyword_phrase_wins(self, base_statement: dict) -> None:
        """Longest matching keyword phrase takes precedence over shorter keywords."""
        # 'gas station' (Travel and Transport, len 11) vs 'gas' (Bills and Utilities, len 3)
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Shell Gas Station Refueling",
                "debit": 2500,
                "credit": 0,
                "source_row": 1,
            },
            # 'society maintenance' (Bills and Utilities, len 19) vs 'maintenance' (len 11)
            {
                "date": "2026-01-12",
                "description": "Palm Greens Society Maintenance",
                "debit": 4000,
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = analyze_spending_categories(base_statement)
        categories_by_name = {c["category"]: c for c in result["categories"]}

        assert categories_by_name["Travel and Transport"]["amount"] == Decimal("2500")
        assert categories_by_name["Bills and Utilities"]["amount"] == Decimal("4000")

    def test_same_length_keyword_tie_priority(self, base_statement: dict) -> None:
        """When keywords tie in phrase length, category priority order resolves the conflict.

        Priority: Healthcare -> Bills and Utilities -> Food and Groceries -> Travel and Transport -> Entertainment -> Shopping -> Other.
        """
        # 'hospital' (Healthcare, len 8) vs 'clothing' (Shopping, len 8)
        base_statement["transactions"] = [
            {
                "date": "2026-01-15",
                "description": "General Hospital Clothing Store",
                "debit": 1200,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = analyze_spending_categories(base_statement)
        categories_by_name = {c["category"]: c for c in result["categories"]}

        # Healthcare has priority over Shopping
        assert categories_by_name["Healthcare"]["amount"] == Decimal("1200")
        assert categories_by_name["Shopping"]["amount"] == Decimal("0")


class TestSpendingCategoryUnknownAndOther:
    """Tests covering unknown descriptions assigned to Other with diagnostic warnings."""

    def test_unknown_descriptions_assigned_to_other_with_warning(
        self, base_statement: dict
    ) -> None:
        """Unrecognized debit descriptions map to Other and produce a descriptive warning."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Unknown Wire Transfer Reference 9999",
                "debit": 3000,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-15",
                "description": "Starbucks Coffee",
                "debit": 300,
                "credit": 0,
                "source_row": 2,
            },
        ]

        result = analyze_spending_categories(base_statement)
        categories_by_name = {c["category"]: c for c in result["categories"]}

        assert categories_by_name["Other"]["amount"] == Decimal("3000")
        assert categories_by_name["Other"]["transaction_count"] == 1
        assert categories_by_name["Food and Groceries"]["amount"] == Decimal("300")

        # Verify diagnostic warning
        assert len(result["warnings"]) == 1
        assert "classified as 'Other'" in result["warnings"][0]
        assert "Unknown Wire Transfer Reference 9999" in result["warnings"][0]


class TestSpendingCategoryCreditsAndDirection:
    """Tests covering credit exclusion and invalid movement directions."""

    def test_credits_excluded_from_spending(self, base_statement: dict) -> None:
        """Credits (inflows) are not categorized as spending/expenses."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-05",
                "description": "Corporate Salary Credit",
                "debit": 0,
                "credit": 80000,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Merchant Refund Shopping",
                "debit": 0,
                "credit": 1500,
                "source_row": 2,
            },
            {
                "date": "2026-01-15",
                "description": "Zomato Food Order",
                "debit": 400,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = analyze_spending_categories(base_statement)

        assert result["total_transactions_evaluated"] == 3
        assert result["total_debit_transactions"] == 1
        assert result["total_spending"] == Decimal("400")

        categories_by_name = {c["category"]: c for c in result["categories"]}
        assert categories_by_name["Food and Groceries"]["amount"] == Decimal("400")
        assert categories_by_name["Shopping"]["amount"] == Decimal("0")

    def test_zero_value_and_dual_positive_excluded_with_warnings(
        self, base_statement: dict
    ) -> None:
        """Zero-value and dual-positive movements are excluded with diagnostic warnings."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Zero Movement Item",
                "debit": 0,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-11",
                "description": "Dual Positive Movement Item",
                "debit": 500,
                "credit": 500,
                "source_row": 2,
            },
            {
                "date": "2026-01-12",
                "description": "Netflix Subscription",
                "debit": 649,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = analyze_spending_categories(base_statement)

        assert result["total_transactions_evaluated"] == 3
        assert result["total_debit_transactions"] == 1
        assert result["total_spending"] == Decimal("649")
        assert len(result["warnings"]) == 2
        assert "zero credit and debit" in result["warnings"][0]
        assert "both credit and debit positive" in result["warnings"][1]


class TestSpendingCategoryDecimalPrecisionAndPercentages:
    """Tests covering Decimal precision, percentage rounding, and multi-period aggregation."""

    def test_percentage_calculation_and_rounding(self, base_statement: dict) -> None:
        """Category percentages use Decimal arithmetic rounded to 2 decimal places."""
        # 1000 in Food, 2000 in Shopping, 1000 in Utilities -> Total: 4000
        # Food: 25.00%, Shopping: 50.00%, Utilities: 25.00%
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Supermarket Groceries",
                "debit": "1000.00",
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-15",
                "description": "Amazon Retail Shopping",
                "debit": "2000.00",
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-20",
                "description": "Airtel Broadband Internet",
                "debit": "1000.00",
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = analyze_spending_categories(base_statement)

        assert result["total_spending"] == Decimal("4000.00")
        categories_by_name = {c["category"]: c for c in result["categories"]}

        assert categories_by_name["Food and Groceries"]["percentage"] == Decimal(
            "25.00"
        )
        assert categories_by_name["Shopping"]["percentage"] == Decimal("50.00")
        assert categories_by_name["Bills and Utilities"]["percentage"] == Decimal(
            "25.00"
        )
        assert categories_by_name["Healthcare"]["percentage"] == Decimal("0.00")

    def test_zero_total_spending_produces_zero_percentages(
        self, base_statement: dict
    ) -> None:
        """When total spending is zero (e.g. only credits), every category percentage is 0.00."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Salary Credit",
                "debit": 0,
                "credit": 50000,
                "source_row": 1,
            }
        ]

        result = analyze_spending_categories(base_statement)

        assert result["total_spending"] == Decimal("0")
        assert result["total_debit_transactions"] == 0
        for cat in result["categories"]:
            assert cat["percentage"] == Decimal("0.00")
            assert cat["amount"] == Decimal("0")

    def test_multiple_months_and_years_aggregation(self, base_statement: dict) -> None:
        """Transactions spanning multiple months and years aggregate seamlessly."""
        base_statement["transactions"] = [
            {
                "date": "2024-12-15",
                "description": "Supermarket Provisions",
                "debit": 1500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2025-06-20",
                "description": "Supermarket Provisions",
                "debit": 2500,
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-10",
                "description": "Supermarket Provisions",
                "debit": 3500,
                "credit": 0,
                "source_row": 3,
            },
        ]

        result = analyze_spending_categories(base_statement)

        assert result["total_spending"] == Decimal("7500")
        categories_by_name = {c["category"]: c for c in result["categories"]}
        food = categories_by_name["Food and Groceries"]
        assert food["amount"] == Decimal("7500")
        assert food["transaction_count"] == 3
        assert food["percentage"] == Decimal("100.00")


class TestSpendingCategoryContractFixtureIntegration:
    """Tests covering integration with contracts/examples/bank-statement.json."""

    def test_canonical_bank_statement_fixture(
        self, synthetic_bank_statement: dict
    ) -> None:
        """Canonical fixture: rent -> Bills and Utilities, groceries -> Food and Groceries, salary ignored."""
        statement = copy.deepcopy(synthetic_bank_statement)

        result = analyze_spending_categories(statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["total_transactions_evaluated"] == 3
        assert result["total_debit_transactions"] == 2
        assert result["total_spending"] == Decimal("2500")

        categories_by_name = {c["category"]: c for c in result["categories"]}
        utilities = categories_by_name["Bills and Utilities"]
        assert utilities["amount"] == Decimal("2000")
        assert utilities["percentage"] == Decimal("80.00")
        assert utilities["transaction_count"] == 1
        assert utilities["source_refs"][0]["source_rows"] == [7]

        food = categories_by_name["Food and Groceries"]
        assert food["amount"] == Decimal("500")
        assert food["percentage"] == Decimal("20.00")
        assert food["transaction_count"] == 1
        assert food["source_refs"][0]["source_rows"] == [8]

        # Salary (credit 5000, source_row 6) is not counted
        assert result["source_refs"][0]["source_rows"] == [7, 8]


class TestSpendingCategorySourceReferences:
    """Tests covering 1-based source_row tracking, field paths, and omitted source_rows."""

    def test_source_rows_and_field_paths_preserved(self, base_statement: dict) -> None:
        """Source rows and field_paths are accurately tracked per category and at root."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-05",
                "description": "Starbucks Coffee",
                "debit": 400,
                "credit": 0,
                "source_row": 12,
            },
            {
                "date": "2026-01-08",
                "description": "Netflix Subscription",
                "debit": 649,
                "credit": 0,
                "source_row": 19,
            },
        ]

        result = analyze_spending_categories(base_statement)

        categories_by_name = {c["category"]: c for c in result["categories"]}
        food_ref = categories_by_name["Food and Groceries"]["source_refs"][0]
        assert food_ref["source_rows"] == [12]
        assert food_ref["field_paths"] == [
            "transactions[0].description",
            "transactions[0].debit",
        ]

        ent_ref = categories_by_name["Entertainment"]["source_refs"][0]
        assert ent_ref["source_rows"] == [19]
        assert ent_ref["field_paths"] == [
            "transactions[1].description",
            "transactions[1].debit",
        ]

        assert result["source_refs"][0]["source_rows"] == [12, 19]

    def test_missing_source_row_allowed_and_invalid_excluded(
        self, base_statement: dict
    ) -> None:
        """Missing source_row is allowed (omitted from refs); invalid source_row excludes transaction."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-05",
                "description": "Starbucks Coffee",
                "debit": 500,
                "credit": 0,
            },
            {
                "date": "2026-01-06",
                "description": "Item with invalid source row",
                "debit": 500,
                "credit": 0,
                "source_row": 0,
            },
            {
                "date": "2026-01-07",
                "description": "Zomato Delivery",
                "debit": 300,
                "credit": 0,
                "source_row": 25,
            },
        ]

        result = analyze_spending_categories(base_statement)

        assert result["total_transactions_evaluated"] == 3
        # First (no source row) and third (source_row 25) succeed; second (source_row 0) excluded
        assert result["total_debit_transactions"] == 2
        assert len(result["warnings"]) == 1
        assert "invalid source_row" in result["warnings"][0]

        categories_by_name = {c["category"]: c for c in result["categories"]}
        assert categories_by_name["Food and Groceries"]["source_refs"][0][
            "source_rows"
        ] == [25]


class TestSpendingCategoryDefensiveAndErrorHandling:
    """Tests covering missing currency, empty input, non-dict input, and immutability."""

    def test_missing_currency_returns_unavailable_with_preserved_results(
        self, base_statement: dict
    ) -> None:
        """Missing currency sets status to unavailable while preserving calculated categories."""
        base_statement["currency"] = None
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Starbucks Coffee",
                "debit": 450,
                "credit": 0,
                "source_row": 1,
            }
        ]

        result = analyze_spending_categories(base_statement)

        assert result["status"] == STATUS_UNAVAILABLE
        assert result["reason"] == WARNING_MISSING_CURRENCY
        assert result["currency"] is None
        assert WARNING_MISSING_CURRENCY in result["warnings"]
        assert result["total_spending"] == Decimal("450")

        categories_by_name = {c["category"]: c for c in result["categories"]}
        assert categories_by_name["Food and Groceries"]["amount"] == Decimal("450")
        assert categories_by_name["Food and Groceries"]["source_refs"][0][
            "source_rows"
        ] == [1]

    def test_empty_transactions_list_returns_available(
        self, base_statement: dict
    ) -> None:
        """Empty transactions list returns available status with all 7 categories zeroed."""
        base_statement["transactions"] = []

        result = analyze_spending_categories(base_statement)

        assert result["status"] == STATUS_AVAILABLE
        assert result["reason"] is None
        assert result["total_transactions_evaluated"] == 0
        assert result["total_debit_transactions"] == 0
        assert result["total_spending"] == Decimal("0")
        assert len(result["categories"]) == 7

        for c in result["categories"]:
            assert c["amount"] == Decimal("0")
            assert c["percentage"] == Decimal("0.00")
            assert c["transaction_count"] == 0
            assert c["transactions"] == []

    def test_missing_transactions_key_and_non_dict_statement(self) -> None:
        """Non-dict statement or missing transactions key returns unavailable status."""
        res_empty = analyze_spending_categories({})
        assert res_empty["status"] == STATUS_UNAVAILABLE
        assert "Missing required 'transactions'" in res_empty["reason"]

        res_not_dict = analyze_spending_categories("invalid_input")  # type: ignore[arg-type]
        assert res_not_dict["status"] == STATUS_UNAVAILABLE
        assert "Missing required 'transactions'" in res_not_dict["reason"]

        res_none_list = analyze_spending_categories({"transactions": None})
        assert res_none_list["status"] == STATUS_UNAVAILABLE
        assert "must be a non-null list" in res_none_list["reason"]

    def test_non_dict_transaction_in_list_excluded(self, base_statement: dict) -> None:
        """Non-dictionary elements in transactions list are excluded with a warning."""
        base_statement["transactions"] = [
            "not_a_dictionary",
            {
                "date": "2026-01-10",
                "description": "Starbucks Coffee",
                "debit": 350,
                "credit": 0,
                "source_row": 1,
            },
        ]

        result = analyze_spending_categories(base_statement)

        assert result["total_transactions_evaluated"] == 2
        assert result["total_debit_transactions"] == 1
        assert len(result["warnings"]) == 1
        assert "must be a dictionary" in result["warnings"][0]

    def test_invalid_dates_and_amounts_excluded(self, base_statement: dict) -> None:
        """Invalid dates or non-numeric/negative amounts are excluded with warnings."""
        base_statement["transactions"] = [
            {
                "date": "bad-date-format",
                "description": "Item with bad date",
                "debit": 500,
                "credit": 0,
                "source_row": 1,
            },
            {
                "date": "2026-01-10",
                "description": "Item with bad debit",
                "debit": "not_numeric",
                "credit": 0,
                "source_row": 2,
            },
            {
                "date": "2026-01-10",
                "description": "Item with negative debit",
                "debit": -500,
                "credit": 0,
                "source_row": 3,
            },
            {
                "date": "2026-01-10",
                "description": "   ",
                "debit": 500,
                "credit": 0,
                "source_row": 4,
            },
            {
                "date": "2026-01-10",
                "description": "Netflix Subscription",
                "debit": 500,
                "credit": 0,
                "source_row": 5,
            },
        ]

        result = analyze_spending_categories(base_statement)

        assert result["total_transactions_evaluated"] == 5
        assert result["total_debit_transactions"] == 1
        assert result["total_spending"] == Decimal("500")
        assert len(result["warnings"]) == 4

    def test_original_input_immutability(self, base_statement: dict) -> None:
        """Analyzer operates as a pure function and never mutates caller input data."""
        base_statement["transactions"] = [
            {
                "date": "2026-01-10",
                "description": "Starbucks Coffee",
                "debit": 350,
                "credit": 0,
                "source_row": 1,
            }
        ]

        snapshot = copy.deepcopy(base_statement)
        analyze_spending_categories(base_statement)

        assert base_statement == snapshot

    def test_package_exports_and_calculation_id(self) -> None:
        """Verify analyze_spending_categories and calculation ID are exported in app.analysis."""
        import app.analysis as analysis_pkg

        assert "analyze_spending_categories" in analysis_pkg.__all__
        assert "CALCULATION_ID_SPENDING_CATEGORIES" in analysis_pkg.__all__
        assert hasattr(analysis_pkg, "analyze_spending_categories")
        assert (
            analysis_pkg.CALCULATION_ID_SPENDING_CATEGORIES
            == "bank.spending_categories.v1"
        )
