"""White-box unit tests targeting 100% statement and branch coverage for app/analysis/."""

from __future__ import annotations

from datetime import date
from decimal import Decimal, InvalidOperation
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.analysis import (
    bank_kpis,
    dashboard_metrics,
    duplicate_detector,
    projections,
    recurring_detector,
    spending_category_analyzer,
    unusual_detector,
)


def _valid_tx(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "date": "2025-01-15",
        "description": "ACME CORP",
        "credit": "0",
        "debit": "50.00",
        "source_row": 2,
    }
    base.update(overrides)
    return base


def _projection_base_statement(**overrides: object) -> dict[str, object]:
    doc_id = str(uuid4())
    base: dict[str, object] = {
        "currency": "USD",
        "source_metadata": {"document_id": doc_id, "sheet_name": "Sheet1"},
        "period_start": date(2025, 1, 1),
        "period_end": date(2025, 3, 31),
        "opening_balance": Decimal("1000"),
        "closing_balance": Decimal("1000"),
        "transactions": [],
    }
    base.update(overrides)
    return base


# ---------------------------------------------------------------------------
# app/analysis/bank_kpis.py
# ---------------------------------------------------------------------------


def test_bank_kpis_to_decimal_overflow_mocked(monkeypatch: pytest.MonkeyPatch) -> None:
    real_decimal = Decimal

    class FakeDecimal(Decimal):
        def __new__(cls, val: object = "0") -> Decimal:
            if val == "999":
                return real_decimal("Infinity")
            return real_decimal(val)  # type: ignore[arg-type]

    monkeypatch.setattr(bank_kpis, "Decimal", FakeDecimal)
    with pytest.raises(InvalidOperation, match="NaN or Infinite"):
        bank_kpis._to_decimal("999")


def test_bank_kpis_credit_debit_without_source_row() -> None:
    statement = {
        "currency": "USD",
        "transactions": [
            {"credit": "100", "debit": "0", "source_row": None},
            {"credit": "0", "debit": "40"},
        ],
    }
    cr = bank_kpis.calculate_total_credit(statement)
    dr = bank_kpis.calculate_total_debit(statement)
    assert cr["status"] == "available"
    assert cr["value"] == Decimal("100")
    assert dr["status"] == "available"
    assert dr["value"] == Decimal("40")


def test_bank_kpis_net_cash_flow_unavailable_reason_branches() -> None:
    statement = {"currency": "USD", "transactions": []}
    res_no_reasons = bank_kpis.calculate_net_cash_flow(
        statement,
        total_credit_metric={"status": "unavailable", "source_refs": [{}]},
        total_debit_metric={"status": "unavailable", "source_refs": [{}]},
    )
    assert res_no_reasons["status"] == "unavailable"
    assert "underlying metrics unavailable" in res_no_reasons["reason"]

    res_credit_only = bank_kpis.calculate_net_cash_flow(
        statement,
        total_credit_metric={
            "status": "unavailable",
            "reason": "cr_bad",
            "source_refs": [{}],
        },
        total_debit_metric={"status": "available", "source_refs": [{}]},
    )
    assert "total_credit: cr_bad" in res_credit_only["reason"]
    assert "total_debit" not in res_credit_only["reason"]

    res_debit_only = bank_kpis.calculate_net_cash_flow(
        statement,
        total_credit_metric={"status": "available", "source_refs": [{}]},
        total_debit_metric={
            "status": "unavailable",
            "reason": "dr_bad",
            "source_refs": [{}],
        },
    )
    assert "total_debit: dr_bad" in res_debit_only["reason"]
    assert "total_credit" not in res_debit_only["reason"]


def test_bank_kpis_closing_balance_source_locations_without_closing_key() -> None:
    res = bank_kpis.calculate_closing_balance(
        {
            "currency": "USD",
            "closing_balance": "500",
            "source_locations": {"opening_balance": {"source_row": 1}},
        }
    )
    assert res["status"] == "available"
    assert res["value"] == Decimal("500")


def test_bank_kpis_analyze_unreliable_without_reason(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        bank_kpis,
        "calculate_balance_reconciliation",
        lambda *_args, **_kwargs: {
            "key": "balance_reconciliation",
            "status": "available",
            "value": Decimal("10"),
            "reason": None,
            "source_refs": [],
        },
    )
    res = bank_kpis.analyze_bank_statement(
        {
            "currency": "USD",
            "opening_balance": "100",
            "closing_balance": "100",
            "transactions": [],
        }
    )
    assert res["reliability"] == bank_kpis.RELIABILITY_UNRELIABLE
    assert res["warnings"] == []


def test_bank_kpis_serialize_non_list_and_non_decimal_value() -> None:
    res_non_list = bank_kpis.serialize_analysis_result({"metrics": "not_a_list"})
    assert res_non_list["metrics"] == "not_a_list"

    res_non_dec = bank_kpis.serialize_analysis_result({"metrics": [{"value": None}]})
    assert res_non_dec["metrics"][0]["value"] is None


def test_bank_kpis_parse_transaction_date_whitespace() -> None:
    assert bank_kpis._parse_transaction_date("   ") is None


def test_bank_kpis_monthly_cash_flow_edge_cases() -> None:
    res_missing = bank_kpis.calculate_monthly_cash_flow({"currency": "USD"})
    assert res_missing["status"] == "unavailable"
    assert "Missing required 'transactions'" in res_missing["reason"]

    res_none = bank_kpis.calculate_monthly_cash_flow(
        {"currency": "USD", "transactions": None}
    )
    assert res_none["status"] == "unavailable"
    assert "non-null list" in res_none["reason"]

    res_bad_debit = bank_kpis.calculate_monthly_cash_flow(
        {
            "currency": "USD",
            "transactions": [_valid_tx(debit="not-a-number")],
        }
    )
    assert res_bad_debit["status"] == "unavailable"
    assert "invalid non-numeric debit" in res_bad_debit["reason"]

    res_no_sr = bank_kpis.calculate_monthly_cash_flow(
        {
            "currency": "USD",
            "transactions": [
                {"date": "2025-01-10", "credit": "100", "debit": "0"},
                {"date": "2025-01-12", "credit": "0", "debit": "25"},
            ],
        }
    )
    assert res_no_sr["status"] == "available"
    assert res_no_sr["months"][0]["total_credit"] == Decimal("100")
    assert res_no_sr["months"][0]["total_debit"] == Decimal("25")


# ---------------------------------------------------------------------------
# app/analysis/dashboard_metrics.py
# ---------------------------------------------------------------------------


def test_dashboard_metrics_precision_and_refs_empty() -> None:
    assert dashboard_metrics._precision([]) == 38
    assert dashboard_metrics._refs({"source_metadata": {}}, []) == []


def test_dashboard_metrics_categories_reconciliation_mismatch(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        dashboard_metrics,
        "calculate_total_debit",
        lambda _data: {"status": "available", "value": Decimal("999999")},
    )
    stmt = SimpleNamespace(
        currency="USD",
        opening_balance=Decimal("100"),
        closing_balance=Decimal("50"),
        transactions=[
            SimpleNamespace(
                date=date(2025, 1, 2),
                description="Coffee Shop",
                credit=Decimal("0"),
                debit=Decimal("50"),
                balance=Decimal("50"),
                source_row=2,
            )
        ],
        period_start=date(2025, 1, 1),
        period_end=date(2025, 1, 31),
        unmapped=(),
    )
    chart = dashboard_metrics._categories(
        stmt,  # type: ignore[arg-type]
        {
            "source_metadata": {"document_id": str(uuid4()), "sheet_name": "Sheet1"},
            "transactions": [],
        },
    )
    assert chart["series"] == []
    assert "did not reconcile" in str(chart)


def test_dashboard_metrics_ordered_rows_duplicate_source_row() -> None:
    tx1 = SimpleNamespace(
        date=date(2025, 1, 2),
        description="A",
        credit=Decimal("0"),
        debit=Decimal("10"),
        balance=Decimal("90"),
        source_row=2,
    )
    tx2 = SimpleNamespace(
        date=date(2025, 1, 3),
        description="B",
        credit=Decimal("0"),
        debit=Decimal("10"),
        balance=Decimal("80"),
        source_row=2,
    )
    stmt = SimpleNamespace(
        currency="USD",
        opening_balance=Decimal("100"),
        closing_balance=Decimal("80"),
        transactions=[tx1, tx2],
        period_start=date(2025, 1, 1),
        period_end=date(2025, 1, 31),
        unmapped=(),
    )
    assert dashboard_metrics._ordered_rows(stmt) is None  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# app/analysis/duplicate_detector.py
# ---------------------------------------------------------------------------


def test_duplicate_detector_threshold_decimal_branches() -> None:
    assert duplicate_detector._is_valid_similarity_threshold(Decimal("NaN")) is False
    assert (
        duplicate_detector._is_valid_similarity_threshold(Decimal("Infinity")) is False
    )
    assert duplicate_detector._is_valid_similarity_threshold(Decimal("0.75")) is True
    assert duplicate_detector._is_valid_similarity_threshold(Decimal("1.5")) is False


def test_duplicate_detector_tx_validation_and_checkpoint_and_clique() -> None:
    # Clique: A (idx 0) similar to C (idx 2), B (idx 1) NOT similar to A,
    # B (idx 1) similar to C (idx 2) -> when i=1 (B), C is already in assigned_indices.
    checkpoints: list[int] = []
    res = duplicate_detector.detect_duplicate_transactions(
        {
            "currency": "USD",
            "transactions": [
                _valid_tx(description="AAAAABBBBB", debit="15.99"),
                _valid_tx(description="AAAAACCCCC", debit="15.99"),
                _valid_tx(description="AAAAABBBBBCCCCC", debit="15.99"),
                _valid_tx(credit="bad-credit"),
                _valid_tx(debit="-10.00"),
            ],
        },
        similarity_threshold=0.55,
        checkpoint=lambda: checkpoints.append(1),
    )
    assert len(checkpoints) >= 3
    assert res["status"] == "available"
    assert len(res["duplicate_groups"]) == 1
    assert any("invalid non-numeric credit" in w for w in res["warnings"])
    assert any("negative debit magnitude" in w for w in res["warnings"])


def test_duplicate_detector_root_field_paths_dedup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    orig_build = duplicate_detector._build_source_ref

    def fake_build(
        doc_id: str | None,
        sheet_name: str | None,
        source_rows: list[int],
        field_paths: list[str],
    ) -> list[dict[str, object]]:
        if field_paths and "transactions[0].description" in field_paths:
            return orig_build(
                doc_id,
                sheet_name,
                source_rows,
                ["transactions[0].description", "transactions[0].description"],
            )
        return orig_build(doc_id, sheet_name, source_rows, field_paths)

    monkeypatch.setattr(duplicate_detector, "_build_source_ref", fake_build)
    res = duplicate_detector.detect_duplicate_transactions(
        {
            "currency": "USD",
            "transactions": [
                _valid_tx(description="COFFEE SHOP", debit="5.00", source_row=2),
                _valid_tx(description="COFFEE SHOP", debit="5.00", source_row=3),
            ],
        }
    )
    assert len(res["duplicate_groups"]) == 1


# ---------------------------------------------------------------------------
# app/analysis/projections.py
# ---------------------------------------------------------------------------


def test_projections_helpers_and_validation_branches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert projections._require_exact_decimal(42) == Decimal("42")
    assert projections._calculation_precision("not_a_dict") == 38
    assert projections._calculation_precision({}) == 38

    with pytest.raises(projections.ProjectionUnavailable):
        projections._require_complete_history({"unmapped": "not_a_list"})
    with pytest.raises(projections.ProjectionUnavailable):
        projections._require_complete_history({"unmapped": ["not_a_dict"]})
    projections._require_complete_history({"unmapped": [{"reason": "benign_other"}]})

    with pytest.raises(projections.ProjectionUnavailable):
        projections._order_and_verify_running_balances(
            Decimal("100"), Decimal("200"), []
        )

    with pytest.raises(projections.ProjectionUnavailable):
        projections.prepare_projection_history("not_a_dict")  # type: ignore[arg-type]

    with pytest.raises(projections.ProjectionUnavailable):
        projections.prepare_projection_history(
            _projection_base_statement(source_metadata={"document_id": "invalid-uuid"})
        )

    # Non-string sheet_name + non-dict source_locations + invalid recon
    monkeypatch.setattr(
        projections,
        "calculate_balance_reconciliation",
        lambda _s: {"status": "unavailable", "value": None},
    )
    with pytest.raises(
        projections.ProjectionUnavailable,
        match=projections.ERR_NOT_READY_RECONCILIATION,
    ):
        projections.prepare_projection_history(
            _projection_base_statement(
                source_metadata={"document_id": str(uuid4()), "sheet_name": 123},
                source_locations="not_a_dict",
            )
        )


def test_projections_transaction_validation_and_source_refs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with pytest.raises(projections.ProjectionUnavailable):
        projections.prepare_projection_history(
            _projection_base_statement(transactions=["not_a_dict"])
        )

    with pytest.raises(projections.ProjectionUnavailable):
        projections.prepare_projection_history(
            _projection_base_statement(transactions=[{"date": "2025-01-15"}])
        )

    with pytest.raises(projections.ProjectionUnavailable):
        projections.prepare_projection_history(
            _projection_base_statement(
                transactions=[
                    {
                        "date": date(2025, 1, 15),
                        "debit": None,
                        "credit": Decimal("0"),
                        "balance": Decimal("1000"),
                    }
                ]
            )
        )

    with pytest.raises(projections.ProjectionUnavailable):
        projections.prepare_projection_history(
            _projection_base_statement(
                transactions=[
                    {
                        "date": date(2025, 1, 15),
                        "debit": Decimal("0"),
                        "credit": Decimal("0"),
                        "balance": Decimal("1000"),
                        "source_row": 0,
                    }
                ]
            )
        )

    # Valid prepare_projection_history with non-dict closing_balance loc & bad period loc
    monkeypatch.setattr(
        projections,
        "calculate_balance_reconciliation",
        lambda _s: {"status": "available", "value": Decimal("0")},
    )
    hist1 = projections.prepare_projection_history(
        _projection_base_statement(
            source_locations={
                "closing_balance": "not_a_dict",
                "period_start": {"source_row": 0},
                "period_end": {"source_row": "bad"},
            }
        )
    )
    refs1 = projections._build_source_refs(hist1)
    assert len(refs1) == 1
    assert refs1[0]["source_rows"] == []

    hist2 = projections.prepare_projection_history(
        _projection_base_statement(
            source_locations={"closing_balance": {"source_row": 0}}
        )
    )
    refs2 = projections._build_source_refs(hist2)
    assert refs2[0]["source_rows"] == []


# ---------------------------------------------------------------------------
# app/analysis/recurring_detector.py
# ---------------------------------------------------------------------------


def test_recurring_detector_helpers() -> None:
    assert recurring_detector._is_valid_amount_tolerance(Decimal("NaN")) is False
    assert recurring_detector._is_valid_amount_tolerance(Decimal("Infinity")) is False
    assert recurring_detector._is_valid_amount_tolerance("0.8") is False

    assert recurring_detector._advance_date_by_cadence(
        date(2025, 1, 1), "unknown"
    ) == date(2025, 1, 31)
    assert (
        recurring_detector._is_valid_cadence_step(
            date(2025, 1, 5), date(2025, 1, 5), "monthly"
        )
        is False
    )
    assert (
        recurring_detector._is_valid_cadence_step(
            date(2025, 1, 1), date(2025, 1, 10), "unknown"
        )
        is False
    )


def test_recurring_detector_validation_checkpoint_and_dedup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    checkpoints: list[int] = []
    orig_build = recurring_detector._build_source_ref

    def fake_build(
        doc_id: str | None,
        sheet_name: str | None,
        source_rows: list[int],
        field_paths: list[str],
    ) -> list[dict[str, object]]:
        if field_paths:
            return orig_build(
                doc_id, sheet_name, source_rows, [field_paths[0], field_paths[0]]
            )
        return orig_build(doc_id, sheet_name, source_rows, field_paths)

    monkeypatch.setattr(recurring_detector, "_build_source_ref", fake_build)

    res = recurring_detector.detect_recurring_transactions(
        {
            "currency": "USD",
            "transactions": [
                _valid_tx(date="2025-01-10", description="RENT", debit="1000"),
                _valid_tx(date="2025-02-10", description="RENT", debit="1000"),
                _valid_tx(date="2025-03-10", description="RENT", debit="1000"),
                {"description": "NO DATE", "credit": "0", "debit": "10"},
                {"date": "2025-01-01", "credit": "0", "debit": "10"},
                _valid_tx(description="   "),
                _valid_tx(description="---"),
                {"date": "2025-01-01", "description": "NO CR", "debit": "10"},
                _valid_tx(credit="bad"),
                _valid_tx(credit="-5"),
                {"date": "2025-01-01", "description": "NO DR", "credit": "0"},
            ],
        },
        checkpoint=lambda: checkpoints.append(1),
    )
    assert len(checkpoints) >= 4
    assert res["status"] == "available"
    assert len(res["recurring_streams"]) == 1
    assert any("missing required 'date'" in w for w in res["warnings"])
    assert any("missing required 'description'" in w for w in res["warnings"])
    assert any("invalid description" in w for w in res["warnings"])
    assert any("no alphanumeric" in w for w in res["warnings"])
    assert any("missing required 'credit'" in w for w in res["warnings"])
    assert any("invalid non-numeric credit" in w for w in res["warnings"])
    assert any("negative credit magnitude" in w for w in res["warnings"])
    assert any("missing required 'debit'" in w for w in res["warnings"])


# ---------------------------------------------------------------------------
# app/analysis/spending_category_analyzer.py
# ---------------------------------------------------------------------------


def test_spending_category_analyzer_validation_and_dedup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    orig_build = spending_category_analyzer._build_source_ref

    def fake_build(
        doc_id: str | None,
        sheet_name: str | None,
        source_rows: list[int],
        field_paths: list[str],
    ) -> list[dict[str, object]]:
        if field_paths:
            return orig_build(
                doc_id, sheet_name, source_rows, [field_paths[0], field_paths[0]]
            )
        return orig_build(doc_id, sheet_name, source_rows, field_paths)

    monkeypatch.setattr(spending_category_analyzer, "_build_source_ref", fake_build)

    res = spending_category_analyzer.analyze_spending_categories(
        {
            "currency": "USD",
            "transactions": [
                _valid_tx(description="WHOLE FOODS", debit="50.00"),
                {"description": "NO DATE", "credit": "0", "debit": "10"},
                {"date": "2025-01-01", "credit": "0", "debit": "10"},
                _valid_tx(description="---"),
                {"date": "2025-01-01", "description": "NO CR", "debit": "10"},
                _valid_tx(credit="bad"),
                _valid_tx(credit="-5"),
                {"date": "2025-01-01", "description": "NO DR", "credit": "0"},
            ],
        }
    )
    assert res["status"] == "available"
    assert res["total_spending"] == Decimal("50.00")
    assert any("missing required 'date'" in w for w in res["warnings"])
    assert any("missing required 'description'" in w for w in res["warnings"])
    assert any("no alphanumeric" in w for w in res["warnings"])
    assert any("missing required 'credit'" in w for w in res["warnings"])
    assert any("invalid non-numeric credit" in w for w in res["warnings"])
    assert any("negative credit magnitude" in w for w in res["warnings"])
    assert any("missing required 'debit'" in w for w in res["warnings"])


# ---------------------------------------------------------------------------
# app/analysis/unusual_detector.py
# ---------------------------------------------------------------------------


def test_unusual_detector_helpers_and_validation_and_dedup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert unusual_detector._is_valid_multiplier(Decimal("NaN")) is False
    assert unusual_detector._is_valid_multiplier(Decimal("Infinity")) is False
    assert unusual_detector._is_valid_percentage_threshold(Decimal("NaN")) is False
    assert unusual_detector._is_valid_percentage_threshold(Decimal("Infinity")) is False
    assert unusual_detector._compute_median([]) == Decimal("0")

    orig_build = unusual_detector._build_source_ref

    def fake_build(
        doc_id: str | None,
        sheet_name: str | None,
        source_rows: list[int],
        field_paths: list[str],
    ) -> list[dict[str, object]]:
        if field_paths:
            return orig_build(
                doc_id, sheet_name, source_rows, [field_paths[0], field_paths[0]]
            )
        return orig_build(doc_id, sheet_name, source_rows, field_paths)

    monkeypatch.setattr(unusual_detector, "_build_source_ref", fake_build)

    res = unusual_detector.detect_unusual_transactions(
        {
            "currency": "USD",
            "transactions": [
                _valid_tx(description="OVERDRAFT FEE", debit="35.00"),
                {"date": "2025-01-01", "description": "NO CR", "debit": "10"},
                {"date": "2025-01-01", "description": "NO DR", "credit": "0"},
            ],
        }
    )
    assert res["status"] == "available"
    assert len(res["unusual_transactions"]) == 1
    assert any("missing required 'credit'" in w for w in res["warnings"])
    assert any("missing required 'debit'" in w for w in res["warnings"])
