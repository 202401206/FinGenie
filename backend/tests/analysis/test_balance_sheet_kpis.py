"""Unit and contract tests for Balance Sheet Analytics (Aarushi's Track)."""

import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.analysis import balance_sheet_kpis
from app.analysis.balance_sheet_kpis import (
    CALCULATION_ID_BALANCE_DIFFERENCE,
    CALCULATION_ID_CURRENT_RATIO,
    CALCULATION_ID_WORKING_CAPITAL,
    RELIABILITY_INSUFFICIENT_DATA,
    STATUS_AVAILABLE,
    STATUS_UNAVAILABLE,
    _extract_line_items_total,
    _get_document_metadata,
    _to_decimal,
    analyze_balance_sheet,
    calculate_balance_difference,
    calculate_current_ratio,
    calculate_working_capital,
    serialize_analysis_result,
)


def load_fixture(filename: str) -> dict:
    repo_root = Path(__file__).resolve().parents[3]
    fixture_path = repo_root / "contracts" / "examples" / filename
    with open(fixture_path, encoding="utf-8") as f:
        return json.load(f)


def test_working_capital_contract_fixture() -> None:
    data = load_fixture("balance-sheet.json")
    result = calculate_working_capital(data)

    assert result["status"] == STATUS_AVAILABLE
    assert result["calculation_id"] == CALCULATION_ID_WORKING_CAPITAL
    assert result["unit"] == "INR"
    assert result["value"] == Decimal("7000000")  # (150 - 80) * 100000

    ref = result["source_refs"][0]
    assert ref["document_id"] == "10000000-0000-4000-8000-000000000002"
    assert ref["sheet_name"] == "Balance Sheet"
    assert ref["source_rows"] == [3, 6, 7, 12]
    assert ref["field_paths"] == [
        "unit_scale",
        "assets.current[0].value",
        "assets.current[1].value",
        "liabilities.current[0].value",
    ]


def test_balance_difference_contract_fixture() -> None:
    data = load_fixture("balance-sheet.json")
    result = calculate_balance_difference(data)

    assert result["status"] == STATUS_AVAILABLE
    assert result["calculation_id"] == CALCULATION_ID_BALANCE_DIFFERENCE
    assert result["unit"] == "INR"
    assert result["value"] == Decimal("0")  # 300 - (120 + 180) = 0

    ref = result["source_refs"][0]
    assert ref["document_id"] == "10000000-0000-4000-8000-000000000002"
    assert ref["sheet_name"] == "Balance Sheet"
    assert ref["source_rows"] == [3, 10, 16, 20]
    assert ref["field_paths"] == [
        "unit_scale",
        "assets.total",
        "liabilities.total",
        "equity.total",
    ]


def test_current_ratio_contract_fixture() -> None:
    data = load_fixture("balance-sheet.json")
    result = calculate_current_ratio(data)

    assert result["status"] == STATUS_AVAILABLE
    assert result["calculation_id"] == CALCULATION_ID_CURRENT_RATIO
    assert result["unit"] == "ratio"
    assert result["value"] == Decimal("150") / Decimal("80")  # 1.875

    ref = result["source_refs"][0]
    assert ref["source_rows"] == [6, 7, 12]
    assert ref["field_paths"] == [
        "assets.current[0].value",
        "assets.current[1].value",
        "liabilities.current[0].value",
    ]


def test_current_ratio_zero_division_guard() -> None:
    data = {
        "currency": "INR",
        "unit_scale": 1,
        "assets": {"current": [{"value": 100, "source_row": 5}]},
        "liabilities": {"current": []},
    }
    result = calculate_current_ratio(data)
    assert result["status"] == STATUS_UNAVAILABLE
    assert result["value"] is None
    assert "division by zero" in result["reason"]


def test_analyze_balance_sheet_full_contract_envelope() -> None:
    data = load_fixture("balance-sheet.json")
    expected = load_fixture("balance-sheet-analysis.json")

    analysis = analyze_balance_sheet(data, workspace_id=expected["workspace_id"])

    assert analysis["workspace_id"] == expected["workspace_id"]
    assert analysis["document_type"] == "balance_sheet"
    assert analysis["currency"] == "INR"
    assert analysis["reliability"] == "valid"
    assert len(analysis["warnings"]) == 0

    metric_keys = [m["key"] for m in analysis["metrics"]]
    assert "working_capital" in metric_keys
    assert "balance_difference" in metric_keys

    metrics_by_key = {m["key"]: m for m in analysis["metrics"]}
    assert metrics_by_key["working_capital"]["value"] == Decimal("7000000")
    assert metrics_by_key["balance_difference"]["value"] == Decimal("0")


def test_balance_sheet_various_unit_scales() -> None:
    """Verifies unit scale multiplication across thousands, lakhs, and crores."""
    base_data = {
        "currency": "INR",
        "assets": {"current": [{"value": "10.5", "source_row": 5}]},
        "liabilities": {"current": [{"value": "5.5", "source_row": 10}]},
    }

    # Scale 1 (units)
    data_units = {**base_data, "unit_scale": 1}
    wc_units = calculate_working_capital(data_units)
    assert wc_units["value"] == Decimal("5.0")

    # Scale 1,000 (thousands)
    data_thousands = {**base_data, "unit_scale": "1,000"}
    wc_thousands = calculate_working_capital(data_thousands)
    assert wc_thousands["value"] == Decimal("5000.0")

    # Scale 10,000,000 (crores)
    data_crores = {**base_data, "unit_scale": 10000000}
    wc_crores = calculate_working_capital(data_crores)
    assert wc_crores["value"] == Decimal("50000000.0")


def test_unbalanced_balance_sheet_triggers_unreliable_warning() -> None:
    data = {
        "currency": "INR",
        "unit_scale": 1,
        "assets": {"total": 350, "current": []},
        "liabilities": {"total": 120, "current": []},
        "equity": {"total": 180},
    }
    diff = calculate_balance_difference(data)
    assert diff["value"] == Decimal("50")  # 350 - 300 = 50

    analysis = analyze_balance_sheet(data)
    assert analysis["reliability"] == "unreliable"
    assert any("reconciliation failed" in w for w in analysis["warnings"])


def test_missing_currency_triggers_unreliable() -> None:
    data = load_fixture("balance-sheet.json")
    del data["currency"]

    analysis = analyze_balance_sheet(data)
    assert analysis["reliability"] == "unreliable"
    assert analysis["currency"] == "unknown"
    assert len(analysis["warnings"]) > 0


def test_missing_unit_scale_triggers_insufficient_data() -> None:
    data = load_fixture("balance-sheet.json")
    del data["unit_scale"]

    wc = calculate_working_capital(data)
    assert wc["status"] == STATUS_UNAVAILABLE

    analysis = analyze_balance_sheet(data)
    assert analysis["reliability"] == "insufficient_data"


def test_defensive_type_checks_dirty_corrupt_data() -> None:
    corrupt_data = {
        "currency": "INR",
        "unit_scale": "100",
        "assets": {
            "current": [
                None,
                "not_a_dict",
                {"value": "1,500.50", "source_row": 5},
                {"value": None, "source_row": 6},
            ]
        },
        "liabilities": {
            "current": [
                {"value": "500", "source_row": 12},
                12345,
            ]
        },
    }
    wc = calculate_working_capital(corrupt_data)
    assert wc["status"] == STATUS_AVAILABLE
    assert wc["value"] == (Decimal("1500.50") - Decimal("500")) * Decimal("100")


def test_serialize_balance_sheet_analysis_result() -> None:
    data = load_fixture("balance-sheet.json")
    analysis = analyze_balance_sheet(data)

    serialized = serialize_analysis_result(analysis)
    for m in serialized["metrics"]:
        assert isinstance(m["value"], (int, float))

    dumped = json.dumps(serialized)
    assert isinstance(dumped, str)
    loaded = json.loads(dumped)
    assert loaded["metrics"][0]["value"] == 7000000
    assert loaded["metrics"][1]["value"] == 0


def test_helper_decimal_metadata_and_extraction_guards() -> None:
    """Cover defensive helper type checks, invalid strings, and row validation."""
    assert _to_decimal(True) is None
    assert _to_decimal(False) is None
    assert _to_decimal(" , , ") is None
    assert _to_decimal("not-a-number") is None
    assert _to_decimal("NaN") is None
    assert _to_decimal("Infinity") is None
    assert _to_decimal("-Infinity") is None
    assert _to_decimal(float("nan")) is None
    assert _to_decimal(float("inf")) is None
    assert _to_decimal(Decimal("NaN")) is None
    assert _to_decimal([1, 2]) is None

    assert _get_document_metadata("not-a-dict") == ("", None)
    assert _get_document_metadata({"source_metadata": "not-a-dict"}) == ("", None)

    total, rows, paths = _extract_line_items_total("not-a-list", "assets.current")
    assert total == Decimal("0")
    assert rows == []
    assert paths == []

    total, rows, paths = _extract_line_items_total(
        [
            {"value": "100", "source_row": 0},
            {"value": "50", "source_row": True},
            {"value": "25", "source_row": 4},
        ],
        "assets.current",
    )
    assert total == Decimal("175")
    assert rows == [4]
    assert len(paths) == 3


def test_kpi_unavailable_and_pipeline_branches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Cover non-dict/missing-section guards, current ratio inclusion, and empty reasons."""
    assert calculate_working_capital("not-a-dict")["status"] == STATUS_UNAVAILABLE
    assert (
        calculate_working_capital(
            {"unit_scale": 1, "assets": "bad", "liabilities": {}}
        )["status"]
        == STATUS_UNAVAILABLE
    )

    assert calculate_current_ratio("not-a-dict")["status"] == STATUS_UNAVAILABLE
    assert (
        calculate_current_ratio({"assets": "bad", "liabilities": {}})["status"]
        == STATUS_UNAVAILABLE
    )

    assert calculate_balance_difference("not-a-dict")["status"] == STATUS_UNAVAILABLE
    assert (
        calculate_balance_difference(
            {"assets": {}, "liabilities": "bad", "equity": {}}
        )["status"]
        == STATUS_UNAVAILABLE
    )
    assert (
        calculate_balance_difference({"assets": {}, "liabilities": {}, "equity": {}})[
            "status"
        ]
        == STATUS_UNAVAILABLE
    )

    non_dict_analysis = analyze_balance_sheet("not-a-dict")
    assert non_dict_analysis["reliability"] == RELIABILITY_INSUFFICIENT_DATA
    assert len(non_dict_analysis["warnings"]) >= 2

    data = load_fixture("balance-sheet.json")
    with_ratio = analyze_balance_sheet(data, include_current_ratio=True)
    keys = [m["key"] for m in with_ratio["metrics"]]
    assert keys == ["working_capital", "balance_difference", "current_ratio"]
    assert serialize_analysis_result(with_ratio)["metrics"][2]["value"] == 1.875

    monkeypatch.setattr(
        balance_sheet_kpis,
        "calculate_balance_difference",
        lambda _data: {
            "key": "balance_difference",
            "value": None,
            "unit": "INR",
            "status": STATUS_UNAVAILABLE,
            "reason": "",
            "calculation_id": CALCULATION_ID_BALANCE_DIFFERENCE,
            "source_refs": [],
        },
    )
    no_reason_analysis = analyze_balance_sheet(data)
    assert no_reason_analysis["reliability"] == RELIABILITY_INSUFFICIENT_DATA
    assert no_reason_analysis["warnings"] == []


def test_serialize_analysis_result_edge_branches() -> None:
    """Cover non-dict envelopes, missing/non-list metrics, and non-Decimal values."""
    assert serialize_analysis_result("not-a-dict") == "not-a-dict"
    assert serialize_analysis_result({}) == {}
    assert serialize_analysis_result({"metrics": None}) == {"metrics": None}

    mixed = serialize_analysis_result(
        {
            "metrics": [
                "not-a-dict",
                {"key": "working_capital", "value": Decimal("100.00")},
                {"key": "current_ratio", "value": None, "status": STATUS_UNAVAILABLE},
                {"key": "balance_difference", "value": 0},
            ]
        }
    )
    assert mixed["metrics"][0] == "not-a-dict"
    assert mixed["metrics"][1]["value"] == 100
    assert mixed["metrics"][2]["value"] is None
    assert mixed["metrics"][3]["value"] == 0


def test_analyze_balance_sheet_matches_contract_example_exactly() -> None:
    """Ensure serialized output matches contracts/examples/balance-sheet-analysis.json."""
    data = load_fixture("balance-sheet.json")
    expected_contract = load_fixture("balance-sheet-analysis.json")

    serialized = serialize_analysis_result(
        analyze_balance_sheet(data, workspace_id=expected_contract["workspace_id"])
    )
    assert serialized == expected_contract

    with_ratio = analyze_balance_sheet(data, include_current_ratio=True)
    assert [m["key"] for m in with_ratio["metrics"]] == [
        "working_capital",
        "balance_difference",
        "current_ratio",
    ]
    for metric in with_ratio["metrics"]:
        assert metric["status"] == STATUS_AVAILABLE
        assert isinstance(metric["value"], Decimal)
        assert metric["value"].is_finite()
        for ref in metric["source_refs"]:
            assert all(isinstance(row, int) and row >= 1 for row in ref["source_rows"])
            assert len(ref["field_paths"]) == len(ref["source_rows"])


def test_negative_working_capital_and_decimal_precision() -> None:
    """Verify deficit working capital and exact Decimal scaling without float drift."""
    statement = {
        "workspace_id": "20000000-0000-4000-8000-000000000002",
        "currency": "INR",
        "unit_scale": 1000,
        "source_metadata": {
            "document_id": "10000000-0000-4000-8000-000000000002",
            "sheet_name": "Balance Sheet",
        },
        "source_locations": {
            "unit_scale": {"source_row": 3},
            "assets.total": {"source_row": 10},
            "liabilities.total": {"source_row": 16},
            "equity.total": {"source_row": 20},
        },
        "assets": {
            "current": [{"value": "12.345", "source_row": 6}],
            "total": "12.345",
        },
        "liabilities": {
            "current": [{"value": "20.005", "source_row": 12}],
            "total": "20.005",
        },
        "equity": {
            "total": "-7.660",
        },
    }

    wc = calculate_working_capital(statement)
    assert wc["status"] == STATUS_AVAILABLE
    assert wc["value"] == Decimal("-7660.000")

    diff = calculate_balance_difference(statement)
    assert diff["status"] == STATUS_AVAILABLE
    assert diff["value"] == Decimal("0.000")

    envelope = analyze_balance_sheet(statement)
    assert envelope["reliability"] == "valid"
    assert envelope["warnings"] == []


def test_non_positive_unit_scale_and_reliability_precedence() -> None:
    """Reject zero/negative unit_scale and keep insufficient_data precedence."""
    base = load_fixture("balance-sheet.json")

    for bad_scale in (0, -1000, "0", "-5"):
        invalid_scale = {**base, "unit_scale": bad_scale}
        wc = calculate_working_capital(invalid_scale)
        assert wc["status"] == STATUS_UNAVAILABLE
        assert "non-positive" in wc["reason"]

        analysis = analyze_balance_sheet(invalid_scale)
        assert analysis["reliability"] == RELIABILITY_INSUFFICIENT_DATA
        assert any("unit_scale" in w for w in analysis["warnings"])

    unbalanced_zero_scale = {
        **base,
        "unit_scale": 0,
        "assets": {**base["assets"], "total": 999},
    }
    precedence_analysis = analyze_balance_sheet(unbalanced_zero_scale)
    assert precedence_analysis["reliability"] == RELIABILITY_INSUFFICIENT_DATA
