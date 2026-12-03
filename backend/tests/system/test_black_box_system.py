"""System-level black-box and acceptance tests through public interfaces.

Exercises public HTTP endpoints on ``app.main:app`` (backed by shared integration
test-harness fixtures for disposable PGlite PostgreSQL, synthetic Auth/Storage
transport, and monkeypatched offline/fault boundaries) alongside public ``app.analysis``
and ``app.schemas`` contracts using strictly synthetic fixtures and zero private
financial records.
"""

from __future__ import annotations

import json
from copy import deepcopy
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
import simplejson
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.analysis import (
    CALCULATION_ID_DUPLICATE_DETECTOR,
    CALCULATION_ID_MONTHLY_CASH_FLOW,
    CALCULATION_ID_RECURRING_DETECTOR,
    CALCULATION_ID_SPENDING_CATEGORIES,
    CALCULATION_ID_UNUSUAL_DETECTOR,
    analyze_bank_statement,
    analyze_spending_categories,
    calculate_closing_balance,
    calculate_monthly_cash_flow,
    calculate_opening_balance,
    detect_duplicate_transactions,
    detect_recurring_transactions,
    detect_unusual_transactions,
)
from app.core.config import get_settings
from app.core.security import get_auth_client
from app.main import app
from app.schemas.bank_statement import BankStatement
from tests.integration.test_bank_projection_pipeline import (
    ONE_MONTH_CSV_PATH,
    PROJECTION_CSV_PATH,
)
from tests.integration.test_persistence_recovery import database as database
from tests.integration.test_persistence_recovery import (
    layout_bytes,
    local_api_connection,
    statement_upload,
)
from tests.integration.test_settings import SettingsSupabase

ROOT = Path(__file__).resolve().parents[3]
CONTRACTS_DIR = ROOT / "contracts" / "examples"

OWNER_HEADERS = {"Authorization": "Bearer token-a"}
OTHER_HEADERS = {"Authorization": "Bearer token-b"}

PRECISION_25_CSV = (
    b"Bank: Synthetic Demo Bank\n"
    b"Account Holder: Synthetic Person,Account Type: savings\n"
    b"Currency: INR,Period: 2026-01-01 to 2026-01-31\n"
    b"Opening Balance: 10000\n"
    b"Date,Description,Debit,Credit,Balance\n"
    b"2026-01-05,Synthetic salary,0,123456789012345.6789012345,123456789022345.6789012345\n"
    b"2026-01-10,Synthetic rent,2000,0,123456789020345.6789012345\n"
    b"2026-01-15,Synthetic groceries,500,0,123456789019845.6789012345\n"
    b"Closing Balance: 123456789019845.6789012345\n"
    b"Unrecognized export note,Synthetic note only\n"
)


def _metric(envelope: dict, key: str) -> dict:
    return next(m for m in envelope["metrics"] if m["key"] == key)


def _base_stmt(
    *,
    currency: str | None = "INR",
    opening_balance: object = "10000.00",
    closing_balance: object = "12500.00",
    transactions: list | None = None,
    source_locations: dict | None = None,
) -> dict:
    stmt: dict = {
        "bank": "Synthetic Bank",
        "account_holder": "Synthetic Account",
        "account_type": "savings",
        "currency": currency,
        "opening_balance": opening_balance,
        "closing_balance": closing_balance,
        "transactions": [] if transactions is None else transactions,
        "source_metadata": {
            "document_id": "10000000-0000-4000-8000-000000000001",
            "sheet_name": None,
        },
    }
    if source_locations is not None:
        stmt["source_locations"] = source_locations
    return stmt


@pytest.fixture
def blackbox_client(database, monkeypatch):
    """FastAPI TestClient connected to disposable PGlite DB and offline AI fallback."""
    reset = database(
        "truncate public.upload_attempts, public.data_deletion_sources, "
        "public.data_deletion_jobs, public.financial_data_state, "
        "public.user_preferences, public.upload_cancellations, "
        "public.transactions, public.documents, public.workspaces, storage.objects"
    )
    assert "error" not in reset, reset
    server = SettingsSupabase(database)

    def offline_provider():
        return SimpleNamespace(is_configured=False)

    async def connection():
        async with local_api_connection(server) as client:
            yield client

    monkeypatch.setitem(app.dependency_overrides, get_auth_client, connection)
    for module in ("summary", "chatbot"):
        monkeypatch.setattr(f"app.ai.{module}.GroqProvider", offline_provider)
    with TestClient(app) as client:
        yield client, server


# ==============================================================================
# PART A: Proposed Black-Box Calculation & Wire Contract Suite (TC-BB-BNK-001..035)
# ==============================================================================
class TestProposedBankKpiBlackBoxSuite:
    """Executes all 35 proposed black-box cases from system-testing-black-box.md."""

    def test_tc_bb_bnk_001_standard_credit_summation(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {"credit": "1500.00", "debit": "0.00", "source_row": 6},
                {"credit": "3500.00", "debit": "0.00", "source_row": 7},
                {"credit": "0.00", "debit": "500.00", "source_row": 8},
            ]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "available"
        assert tc["value"] == Decimal("5000.00")
        assert tc["unit"] == "INR"
        assert tc["calculation_id"] == "bank.total_credit.v1"
        assert tc["source_refs"][0]["source_rows"] == [6, 7]
        assert tc["source_refs"][0]["field_paths"] == [
            "transactions[0].credit",
            "transactions[1].credit",
        ]

    def test_tc_bb_bnk_002_standard_debit_summation(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {"credit": "0.00", "debit": "500.00", "source_row": 7},
                {"credit": "0.00", "debit": "2000.00", "source_row": 8},
                {"credit": "5000.00", "debit": "0.00", "source_row": 6},
            ]
        )
        td = _metric(analyze_bank_statement(stmt), "total_debit")
        assert td["status"] == "available"
        assert td["value"] == Decimal("2500.00")
        assert td["unit"] == "INR"
        assert td["calculation_id"] == "bank.total_debit.v1"
        assert td["source_refs"][0]["source_rows"] == [7, 8]
        assert td["source_refs"][0]["field_paths"] == [
            "transactions[0].debit",
            "transactions[1].debit",
        ]

    def test_tc_bb_bnk_003_net_cash_flow_calculation(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {"credit": "1500.00", "debit": "0.00", "source_row": 6},
                {"credit": "3500.00", "debit": "500.00", "source_row": 7},
                {"credit": "0.00", "debit": "2000.00", "source_row": 8},
            ]
        )
        ncf = _metric(analyze_bank_statement(stmt), "net_cash_flow")
        assert ncf["status"] == "available"
        assert ncf["value"] == Decimal("2500.00")
        assert ncf["unit"] == "INR"
        assert ncf["calculation_id"] == "bank.net_cash_flow.v1"
        assert ncf["source_refs"][0]["source_rows"] == [6, 7, 8]

    def test_tc_bb_bnk_004_negative_net_cash_flow(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {"credit": "1000.00", "debit": "0.00", "source_row": 6},
                {"credit": "0.00", "debit": "3500.00", "source_row": 7},
            ]
        )
        ncf = _metric(analyze_bank_statement(stmt), "net_cash_flow")
        assert ncf["status"] == "available"
        assert ncf["value"] == Decimal("-2500.00")
        assert ncf["unit"] == "INR"

    def test_tc_bb_bnk_005_reject_negative_credit(self) -> None:
        stmt = _base_stmt(
            transactions=[{"credit": "-100.00", "debit": "0.00", "source_row": 6}]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "unavailable"
        assert tc["value"] is None
        assert "negative" in tc["reason"].lower()

    def test_tc_bb_bnk_006_reject_negative_debit(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {"credit": "100.00", "debit": "0.00", "source_row": 6},
                {"credit": "0.00", "debit": "-50.25", "source_row": 7},
            ]
        )
        td = _metric(analyze_bank_statement(stmt), "total_debit")
        assert td["status"] == "unavailable"
        assert td["value"] is None
        assert "negative" in td["reason"].lower()

    def test_tc_bb_bnk_007_opening_balance_extraction(self) -> None:
        stmt = _base_stmt(
            opening_balance="10,000.00",
            source_locations={"opening_balance": {"source_row": 4}},
        )
        ob = calculate_opening_balance(stmt)
        assert ob["status"] == "available"
        assert ob["value"] == Decimal("10000.00")
        assert ob["unit"] == "INR"
        assert ob["calculation_id"] == "bank.opening_balance.v1"
        assert ob["source_refs"][0]["source_rows"] == [4]
        assert ob["source_refs"][0]["field_paths"] == ["opening_balance"]

    def test_tc_bb_bnk_008_closing_balance_extraction(self) -> None:
        stmt = _base_stmt(
            closing_balance="12,500.00",
            source_locations={"closing_balance": {"source_row": 9}},
        )
        cb = calculate_closing_balance(stmt)
        assert cb["status"] == "available"
        assert cb["value"] == Decimal("12500.00")
        assert cb["unit"] == "INR"
        assert cb["calculation_id"] == "bank.closing_balance.v1"
        assert cb["source_refs"][0]["source_rows"] == [9]
        assert cb["source_refs"][0]["field_paths"] == ["closing_balance"]

    def test_tc_bb_bnk_009_negative_overdraft_balance(self) -> None:
        stmt = _base_stmt(
            currency="USD",
            opening_balance="-1,500.00",
            closing_balance="-500.00",
        )
        ob = calculate_opening_balance(stmt)
        cb = calculate_closing_balance(stmt)
        assert ob["status"] == "available"
        assert ob["value"] == Decimal("-1500.00")
        assert cb["status"] == "available"
        assert cb["value"] == Decimal("-500.00")

    def test_tc_bb_bnk_010_perfect_balance_reconciliation(self) -> None:
        stmt = _base_stmt(
            opening_balance="10000.00",
            closing_balance="12500.00",
            transactions=[
                {"credit": "5000.00", "debit": "0.00", "source_row": 6},
                {"credit": "0.00", "debit": "2500.00", "source_row": 7},
            ],
        )
        env = analyze_bank_statement(stmt, include_reconciliation_metric=True)
        rec = _metric(env, "balance_reconciliation")
        assert rec["status"] == "available"
        assert rec["value"] == Decimal("0.00")
        assert rec["reason"] is None
        assert rec["calculation_id"] == "bank.balance_reconciliation.v1"
        assert env["reliability"] == "valid"

    def test_tc_bb_bnk_011_reconciliation_mismatch_detection(self) -> None:
        stmt = _base_stmt(
            opening_balance="10000.00",
            closing_balance="13000.00",
            transactions=[
                {"credit": "5000.00", "debit": "0.00", "source_row": 6},
                {"credit": "0.00", "debit": "2500.00", "source_row": 7},
            ],
        )
        env = analyze_bank_statement(stmt, include_reconciliation_metric=True)
        rec = _metric(env, "balance_reconciliation")
        assert rec["status"] == "available"
        assert rec["value"] == Decimal("-500.00")
        assert rec["reason"] is not None
        assert env["reliability"] == "unreliable"

    def test_tc_bb_bnk_012_reconciliation_with_excluded_metric(self) -> None:
        stmt = _base_stmt(
            opening_balance="10000.00",
            closing_balance="13000.00",
            transactions=[
                {"credit": "5000.00", "debit": "0.00", "source_row": 6},
                {"credit": "0.00", "debit": "2500.00", "source_row": 7},
            ],
        )
        env = analyze_bank_statement(stmt, include_reconciliation_metric=False)
        assert [m["key"] for m in env["metrics"]] == [
            "total_credit",
            "total_debit",
            "net_cash_flow",
        ]
        assert env["reliability"] == "unreliable"

    def test_tc_bb_bnk_013_zero_activity_matching_balances(self) -> None:
        stmt = _base_stmt(
            opening_balance="5,000.00",
            closing_balance="5,000.00",
            transactions=[],
        )
        env = analyze_bank_statement(
            stmt, include_balance_metrics=True, include_reconciliation_metric=True
        )
        assert env["reliability"] == "valid"
        assert env["warnings"] == []
        assert _metric(env, "total_credit")["value"] == Decimal("0")
        assert _metric(env, "total_debit")["value"] == Decimal("0")
        assert _metric(env, "net_cash_flow")["value"] == Decimal("0")
        assert _metric(env, "balance_reconciliation")["value"] == Decimal("0")

    def test_tc_bb_bnk_014_empty_transactions_balance_mismatch(self) -> None:
        stmt = _base_stmt(
            opening_balance="5,000.00",
            closing_balance="6,000.00",
            transactions=[],
        )
        env = analyze_bank_statement(stmt, include_reconciliation_metric=True)
        assert env["reliability"] == "unreliable"
        assert len(env["warnings"]) >= 1
        assert _metric(env, "balance_reconciliation")["value"] == Decimal("-1000.00")

    def test_tc_bb_bnk_015_empty_transactions_missing_opening_balance(self) -> None:
        stmt = _base_stmt(
            opening_balance=None,
            closing_balance="5000.00",
            transactions=[],
        )
        env = analyze_bank_statement(stmt)
        assert env["reliability"] == "insufficient_data"
        assert len(env["warnings"]) >= 1

    def test_tc_bb_bnk_016_empty_transactions_missing_closing_balance(self) -> None:
        stmt = _base_stmt(
            opening_balance="5000.00",
            closing_balance=None,
            transactions=[],
        )
        env = analyze_bank_statement(stmt)
        assert env["reliability"] == "insufficient_data"
        assert len(env["warnings"]) >= 1

    def test_tc_bb_bnk_017_omitted_transactions_key(self) -> None:
        stmt = _base_stmt()
        del stmt["transactions"]
        env = analyze_bank_statement(stmt)
        assert env["reliability"] == "insufficient_data"
        assert _metric(env, "total_credit")["status"] == "unavailable"
        assert any("transactions" in w.lower() for w in env["warnings"])

    def test_tc_bb_bnk_018_missing_currency_policy(self) -> None:
        stmt = _base_stmt(
            currency=None,
            transactions=[
                {"credit": "1500.00", "debit": "0.00", "source_row": 6},
                {"credit": "0.00", "debit": "500.00", "source_row": 7},
            ],
        )
        env = analyze_bank_statement(stmt)
        assert env["currency"] is None
        assert env["reliability"] == "insufficient_data"
        assert env["warnings"] == [
            "Missing statement currency; monetary units unconfirmed."
        ]
        for m in env["metrics"]:
            assert m["status"] == "unavailable"
            assert m["value"] is None
            assert m["unit"] is None

    def test_tc_bb_bnk_019_source_refs_preserved_on_missing_currency(self) -> None:
        stmt = _base_stmt(
            currency=None,
            transactions=[
                {"credit": "1500.00", "debit": "0.00", "source_row": 6},
                {"credit": "0.00", "debit": "500.00", "source_row": 7},
            ],
        )
        env = analyze_bank_statement(stmt)
        assert _metric(env, "total_credit")["source_refs"][0]["source_rows"] == [6]
        assert _metric(env, "total_debit")["source_refs"][0]["source_rows"] == [7]

    @pytest.mark.parametrize("blank_currency", ["", "   "])
    def test_tc_bb_bnk_020_empty_or_whitespace_currency(
        self, blank_currency: str
    ) -> None:
        with pytest.raises(ValidationError):
            BankStatement.model_validate(
                {
                    "currency": blank_currency,
                    "transactions": [],
                    "source_metadata": {
                        "document_id": "10000000-0000-4000-8000-000000000001",
                        "sheet_name": None,
                    },
                }
            )
        env = analyze_bank_statement(_base_stmt(currency=blank_currency))
        assert env["reliability"] == "insufficient_data"
        assert _metric(env, "total_credit")["status"] == "unavailable"

    @pytest.mark.parametrize("bad_currency", [123, ["INR"]])
    def test_tc_bb_bnk_021_invalid_non_string_currency_schema(
        self, bad_currency: object
    ) -> None:
        with pytest.raises(ValidationError):
            BankStatement.model_validate(
                {
                    "currency": bad_currency,
                    "transactions": [],
                    "source_metadata": {
                        "document_id": "10000000-0000-4000-8000-000000000001",
                        "sheet_name": None,
                    },
                }
            )

    def test_tc_bb_bnk_022_valid_international_grouping(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {"credit": "1,500.00", "debit": "0", "source_row": 6},
                {"credit": "1,000,000.00", "debit": "0", "source_row": 7},
                {"credit": "123,456,789.25", "debit": "0", "source_row": 8},
            ]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "available"
        assert tc["value"] == Decimal("124458289.25")

    def test_tc_bb_bnk_023_valid_indian_grouping(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {"credit": "1,50,000.00", "debit": "0", "source_row": 6},
                {"credit": "10,00,000.50", "debit": "0", "source_row": 7},
                {"credit": "1,00,00,000", "debit": "0", "source_row": 8},
            ]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "available"
        assert tc["value"] == Decimal("11150000.50")

    def test_tc_bb_bnk_024_negative_grouped_balances(self) -> None:
        stmt = _base_stmt(
            opening_balance="-1,50,000.00",
            closing_balance="-10,00,000.50",
        )
        assert calculate_opening_balance(stmt)["value"] == Decimal("-150000.00")
        assert calculate_closing_balance(stmt)["value"] == Decimal("-1000000.50")

    @pytest.mark.parametrize(
        "malformed", ["1,00", "1,0000", ",100", "100,", "1,2,3", "1,500.0,0"]
    )
    def test_tc_bb_bnk_025_malformed_comma_grouping_rejection(
        self, malformed: str
    ) -> None:
        stmt = _base_stmt(
            transactions=[{"credit": malformed, "debit": "0", "source_row": 6}]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "unavailable"
        assert tc["value"] is None

    @pytest.mark.parametrize("nan_val", ["NaN", "nan", float("nan")])
    def test_tc_bb_bnk_026_non_finite_nan_rejection(self, nan_val: object) -> None:
        stmt = _base_stmt(
            transactions=[{"credit": nan_val, "debit": "0", "source_row": 6}]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "unavailable"
        assert tc["value"] is None

    @pytest.mark.parametrize("inf_val", ["Infinity", "-inf", float("inf")])
    def test_tc_bb_bnk_027_non_finite_infinity_rejection(self, inf_val: object) -> None:
        stmt = _base_stmt(
            transactions=[{"credit": inf_val, "debit": "0", "source_row": 6}]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "unavailable"
        assert tc["value"] is None

    @pytest.mark.parametrize("bool_val", [True, False])
    def test_tc_bb_bnk_028_boolean_coercion_rejection(self, bool_val: bool) -> None:
        stmt = _base_stmt(
            transactions=[{"credit": bool_val, "debit": "0", "source_row": 6}]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "unavailable"
        assert tc["value"] is None

    def test_tc_bb_bnk_029_large_value_precision_preservation(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {"credit": "98,765,432,109.87", "debit": "0", "source_row": 6}
            ]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "available"
        assert tc["value"] == Decimal("98765432109.87")

    def test_tc_bb_bnk_030_zero_source_row_validation(self) -> None:
        stmt = _base_stmt(
            transactions=[{"credit": "100.00", "debit": "0", "source_row": 0}]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "unavailable"
        assert tc["value"] is None

    def test_tc_bb_bnk_031_negative_source_row_validation(self) -> None:
        stmt = _base_stmt(
            transactions=[{"credit": "100.00", "debit": "0", "source_row": -4}]
        )
        tc = _metric(analyze_bank_statement(stmt), "total_credit")
        assert tc["status"] == "unavailable"
        assert tc["value"] is None

    def test_tc_bb_bnk_032_missing_source_locations(self) -> None:
        stmt = _base_stmt(opening_balance="1000.00", closing_balance="1000.00")
        ob = calculate_opening_balance(stmt)
        assert ob["status"] == "available"
        assert ob["source_refs"][0]["source_rows"] == []
        assert ob["source_refs"][0]["field_paths"] == ["opening_balance"]

    @pytest.mark.parametrize("bad_locs", ["invalid", 123])
    def test_tc_bb_bnk_033_malformed_source_locations(self, bad_locs: object) -> None:
        stmt = _base_stmt(source_locations=bad_locs)  # type: ignore[arg-type]
        ob = calculate_opening_balance(stmt)
        assert ob["status"] == "unavailable"
        assert "source_locations" in ob["reason"]

    def test_tc_bb_bnk_034_contract_fixture_exact_equivalence(self) -> None:
        input_data = json.loads(
            (CONTRACTS_DIR / "bank-statement.json").read_text(encoding="utf-8")
        )
        expected = json.loads(
            (CONTRACTS_DIR / "financial-analysis.json").read_text(encoding="utf-8")
        )
        actual = analyze_bank_statement(
            input_data,
            workspace_id="20000000-0000-4000-8000-000000000001",
            include_balance_metrics=False,
            include_reconciliation_metric=False,
        )
        actual_json = json.loads(
            simplejson.dumps(actual, use_decimal=True, default=str)
        )
        assert actual_json == expected

    def test_tc_bb_bnk_035_rest_analysis_wire_response_precision(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        uploaded = statement_upload(client, PRECISION_25_CSV, "csv")
        assert uploaded.status_code == 201, uploaded.text
        ws_id = uploaded.json()["workspace"]["id"]

        resp = client.get(f"/api/workspaces/{ws_id}/analysis", headers=OWNER_HEADERS)
        assert resp.status_code == 200, resp.text
        payload = json.loads(resp.content, parse_float=Decimal)
        metric = _metric(payload, "total_credit")
        assert metric["value"] == Decimal("123456789012345.6789012345")
        assert isinstance(_metric(payload, "total_debit")["value"], int)


# ==============================================================================
# PART B: End-to-End Public HTTP Black-Box Workflows (Auth -> Settings)
# ==============================================================================
class TestEndToEndBlackBoxApiWorkflows:
    """Black-box system tests across all 17 mounted routes using public HTTP shapes."""

    def test_tc_bb_sys_001_public_health_requires_no_auth(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        resp = client.get("/api/health")
        assert resp.status_code == 200
        assert resp.json() == {"status": "ok", "service": "fingenie-api"}

    def test_tc_bb_sys_002_auth_required_and_me_verification(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        no_auth = client.get("/api/me")
        assert no_auth.status_code == 401
        assert no_auth.headers.get("WWW-Authenticate") == "Bearer"

        bad_auth = client.get(
            "/api/me", headers={"Authorization": "Bearer expired-or-invalid"}
        )
        assert bad_auth.status_code == 401

        ok = client.get("/api/me", headers=OWNER_HEADERS)
        assert ok.status_code == 200
        body = ok.json()
        assert set(body.keys()) == {"id"}

    def test_tc_bb_sys_003_upload_validation_failures(self, blackbox_client) -> None:
        client, _ = blackbox_client
        # Personal balance sheet rejected with 422 unsupported_document_type
        personal_bs = client.post(
            "/api/upload",
            headers=OWNER_HEADERS,
            data={"user_type": "personal", "document_type": "balance_sheet"},
            files={
                "file": (
                    "bs.csv",
                    layout_bytes("a", "csv", document_type="balance_sheet"),
                    "text/csv",
                )
            },
        )
        assert personal_bs.status_code == 422
        assert personal_bs.json()["detail"]["code"] == "unsupported_document_type"

        # Unsupported file type (.pdf) rejected with 415
        pdf = client.post(
            "/api/upload",
            headers=OWNER_HEADERS,
            data={"user_type": "personal", "document_type": "bank_statement"},
            files={"file": ("stmt.pdf", b"%PDF-1.4 fake", "application/pdf")},
        )
        assert pdf.status_code == 415

        # Renamed plain text pretending to be .xlsx rejected with 415/422
        fake_xlsx = client.post(
            "/api/upload",
            headers=OWNER_HEADERS,
            data={"user_type": "personal", "document_type": "bank_statement"},
            files={
                "file": (
                    "fake.xlsx",
                    b"not a zip workbook",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            },
        )
        assert fake_xlsx.status_code in (415, 422)

        # Oversized > 5 MiB rejected with 413
        oversized = client.post(
            "/api/upload",
            headers=OWNER_HEADERS,
            data={"user_type": "personal", "document_type": "bank_statement"},
            files={"file": ("big.csv", b"a" * (5 * 1024 * 1024 + 128), "text/csv")},
        )
        assert oversized.status_code == 413

    def test_tc_bb_sys_004_tenant_isolation_and_not_found_equivalence(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        uploaded = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert uploaded.status_code == 201
        ws_id = uploaded.json()["workspace"]["id"]
        missing_id = str(uuid4())

        for target_id in (ws_id, missing_id):
            for suffix in (
                "",
                "/transactions",
                "/analysis",
                "/dashboard",
                "/projections",
            ):
                res = client.get(
                    f"/api/workspaces/{target_id}{suffix}", headers=OTHER_HEADERS
                )
                assert res.status_code == 404
                assert res.json()["detail"]["code"] == "workspace_not_found"

        # Invalid UUID returns 422
        bad_uuid = client.get(
            "/api/workspaces/not-a-uuid/analysis", headers=OWNER_HEADERS
        )
        assert bad_uuid.status_code == 422

    def test_tc_bb_sys_005_projections_eligibility_and_error_states(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        # 1. Eligible 3-month bank history
        up_3m = statement_upload(client, PROJECTION_CSV_PATH.read_bytes(), "csv")
        assert up_3m.status_code == 201
        ws_3m = up_3m.json()["workspace"]["id"]

        proj_3 = client.get(
            f"/api/workspaces/{ws_3m}/projections", headers=OWNER_HEADERS
        )
        assert proj_3.status_code == 200
        data_3 = json.loads(proj_3.content, parse_float=Decimal)
        assert data_3["calculation_id"] == "bank.balance_projection.v1"
        assert [p["expected_balance"] for p in data_3["points"]] == [
            Decimal("6000.00"),
            Decimal("3000.00"),
            Decimal("0.00"),
        ]
        assert data_3["runway"]["status"] == "available"
        assert data_3["runway"]["value"] == Decimal("3.00")

        # 6-month horizon shows negative cash trajectory
        proj_6 = client.get(
            f"/api/workspaces/{ws_3m}/projections?months=6", headers=OWNER_HEADERS
        )
        assert proj_6.status_code == 200
        data_6 = json.loads(proj_6.content, parse_float=Decimal)
        assert len(data_6["points"]) == 6
        assert data_6["points"][-1]["expected_balance"] == Decimal("-9000.00")

        # Invalid query months=0 or months=7 -> 422
        assert (
            client.get(
                f"/api/workspaces/{ws_3m}/projections?months=0", headers=OWNER_HEADERS
            ).status_code
            == 422
        )
        assert (
            client.get(
                f"/api/workspaces/{ws_3m}/projections?months=7", headers=OWNER_HEADERS
            ).status_code
            == 422
        )

        # 2. One-month statement -> 409 insufficient_history
        up_1m = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert up_1m.status_code == 201
        ws_1m = up_1m.json()["workspace"]["id"]
        short_proj = client.get(
            f"/api/workspaces/{ws_1m}/projections", headers=OWNER_HEADERS
        )
        assert short_proj.status_code == 409
        assert short_proj.json()["detail"]["code"] == "insufficient_history"

        # 3. Balance sheet -> 409 unsupported_document_type
        up_bs = statement_upload(
            client,
            layout_bytes("a", "csv", document_type="balance_sheet"),
            "csv",
            user_type="business",
            document_type="balance_sheet",
        )
        assert up_bs.status_code == 201
        ws_bs = up_bs.json()["workspace"]["id"]
        bs_proj = client.get(
            f"/api/workspaces/{ws_bs}/projections", headers=OWNER_HEADERS
        )
        assert bs_proj.status_code == 409
        assert bs_proj.json()["detail"]["code"] == "unsupported_document_type"

    def test_tc_bb_sys_006_ai_summary_chat_validation_and_rate_limit(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        up = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert up.status_code == 201
        ws_id = up.json()["workspace"]["id"]

        # Summary & Chat succeed offline with disclaimer & calculation_ids
        s_resp = client.post(
            f"/api/workspaces/{ws_id}/summary", headers=OWNER_HEADERS, json={}
        )
        assert s_resp.status_code == 200
        s_body = s_resp.json()
        assert s_body["disclaimer"] == "This is not financial advice."
        assert len(s_body["calculation_ids"]) >= 1

        # Shared AI allowance is 10 per 60s; 1 summary used above -> 9 valid chats pass, 11th returns 429
        for _ in range(9):
            c_resp = client.post(
                f"/api/workspaces/{ws_id}/chat",
                headers=OWNER_HEADERS,
                json={"message": "What is my net cash flow?"},
            )
            assert c_resp.status_code == 200
        limited = client.post(
            f"/api/workspaces/{ws_id}/chat",
            headers=OWNER_HEADERS,
            json={"message": "What is my net cash flow?"},
        )
        assert limited.status_code == 429
        assert int(limited.headers["Retry-After"]) >= 1

        # Separate user quota verifies blank, >2000-char, and extra-field 422 validation
        up_b = client.post(
            "/api/upload",
            headers=OTHER_HEADERS,
            data={"user_type": "personal", "document_type": "bank_statement"},
            files={"file": ("b.csv", ONE_MONTH_CSV_PATH.read_bytes(), "text/csv")},
        )
        ws_b = up_b.json()["workspace"]["id"]
        assert (
            client.post(
                f"/api/workspaces/{ws_b}/chat",
                headers=OTHER_HEADERS,
                json={"message": "   "},
            ).status_code
            == 422
        )
        assert (
            client.post(
                f"/api/workspaces/{ws_b}/chat",
                headers=OTHER_HEADERS,
                json={"message": "x" * 2001},
            ).status_code
            == 422
        )
        assert (
            client.post(
                f"/api/workspaces/{ws_b}/chat",
                headers=OTHER_HEADERS,
                json={"message": "What is my net cash flow?", "extra": 1},
            ).status_code
            == 422
        )

    def test_tc_bb_sys_007_settings_preferences_and_data_deletion(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        up_a = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert up_a.status_code == 201
        ws_a = up_a.json()["workspace"]["id"]

        up_b = client.post(
            "/api/upload",
            headers=OTHER_HEADERS,
            data={"user_type": "personal", "document_type": "bank_statement"},
            files={"file": ("b.csv", ONE_MONTH_CSV_PATH.read_bytes(), "text/csv")},
        )
        assert up_b.status_code == 201
        ws_b = up_b.json()["workspace"]["id"]

        # Preferences update without mutating source currency
        pref = client.patch(
            "/api/me/preferences",
            headers=OWNER_HEADERS,
            json={"default_currency": "EUR", "theme": "dark"},
        )
        assert pref.status_code == 200
        assert pref.json() == {"default_currency": "EUR", "theme": "dark"}

        analysis_a = client.get(
            f"/api/workspaces/{ws_a}/analysis", headers=OWNER_HEADERS
        )
        assert analysis_a.status_code == 200
        assert analysis_a.json()["currency"] == "INR"

        # Invalid Idempotency-Key header format returns 422
        bad_key = client.delete(
            "/api/me/data",
            headers={**OWNER_HEADERS, "Idempotency-Key": "not-a-uuid"},
        )
        assert bad_key.status_code == 422

        del_headers = {**OWNER_HEADERS, "Idempotency-Key": str(uuid4())}
        deleted = client.delete("/api/me/data", headers=del_headers)
        assert deleted.status_code == 200
        assert deleted.json() == {"status": "deleted"}

        # Idempotent replay succeeds
        replayed = client.delete("/api/me/data", headers=del_headers)
        assert replayed.status_code == 200

        # Owner's workspace is revoked, preferences remain, other user unaffected
        assert (
            client.get(f"/api/workspaces/{ws_a}", headers=OWNER_HEADERS).status_code
            == 404
        )
        assert (
            client.get("/api/me/preferences", headers=OWNER_HEADERS).status_code == 200
        )
        assert (
            client.get(f"/api/workspaces/{ws_b}", headers=OTHER_HEADERS).status_code
            == 200
        )

    def test_tc_bb_sys_008_dashboard_not_ready_and_attempt_journal(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        up_bank = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert up_bank.status_code == 201
        ws_bank = up_bank.json()["workspace"]["id"]
        dash = client.get(f"/api/workspaces/{ws_bank}/dashboard", headers=OWNER_HEADERS)
        assert dash.status_code == 200
        dash_body = dash.json()
        assert dash_body["document_type"] == "bank_statement"
        assert len(dash_body["charts"]) >= 1

        # Missing currency statement withholds AI summary with 409 analysis_not_ready
        no_curr_csv = (
            b"Bank: Synthetic Demo Bank\n"
            b"Account Holder: Synthetic Person,Account Type: savings\n"
            b"Period: 2026-01-01 to 2026-01-31\n"
            b"Opening Balance: 10000\n"
            b"Date,Description,Debit,Credit,Balance\n"
            b"2026-01-05,Synthetic salary,0,5000,15000\n"
            b"Closing Balance: 15000\n"
        )
        up_nc = statement_upload(client, no_curr_csv, "csv")
        assert up_nc.status_code == 201
        ws_nc = up_nc.json()["workspace"]["id"]
        nc_summary = client.post(
            f"/api/workspaces/{ws_nc}/summary", headers=OWNER_HEADERS, json={}
        )
        assert nc_summary.status_code == 409
        assert nc_summary.json()["detail"]["code"] == "analysis_not_ready"

        # Upload attempts list & detail reachable for owner, isolated from other user
        attempts = client.get("/api/upload-attempts", headers=OWNER_HEADERS)
        assert attempts.status_code == 200
        items = attempts.json()["items"]
        assert len(items) >= 2
        att_id = items[0]["attempt_id"]
        detail = client.get(f"/api/upload-attempts/{att_id}", headers=OWNER_HEADERS)
        assert detail.status_code == 200
        assert detail.json()["status"] == "completed"
        foreign_att = client.get(
            f"/api/upload-attempts/{att_id}", headers=OTHER_HEADERS
        )
        assert foreign_att.status_code == 404

    def test_tc_bb_sys_009_number_guard_rejects_fabricated_ai_output(
        self, blackbox_client, monkeypatch
    ) -> None:
        client, _ = blackbox_client
        up = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert up.status_code == 201
        ws_id = up.json()["workspace"]["id"]

        class BadProvider:
            is_configured = True
            calls = 0

            async def generate(self, messages, **kwargs):
                self.calls += 1
                claims = next(
                    message["content"].split("\n", 1)[1]
                    for message in messages
                    if message["content"].startswith("Verified claims:\n")
                )
                payload = json.loads(claims)
                cash_flow = next(
                    claim
                    for claim in payload["claims"]
                    if claim["metric"] == "bank_net_cash_flow"
                )
                cash_flow["value"] = "999999"
                return SimpleNamespace(
                    content=json.dumps(payload), finish_reason="stop"
                )

        # Regular summaries on main are rendered locally. This case exercises
        # the provider-backed strict path and its rejection of a wrong value.
        monkeypatch.setattr(get_settings(), "number_guard_strict", True)
        provider = BadProvider()
        monkeypatch.setattr("app.ai.summary._default_provider", lambda: provider)
        res = client.post(
            f"/api/workspaces/{ws_id}/summary", headers=OWNER_HEADERS, json={}
        )
        assert provider.calls == 3
        assert res.status_code == 502
        assert res.json()["detail"]["code"] == "ai_validation_failed"
        assert "999999" not in res.text

    def test_tc_bb_sys_010_balance_sheet_transactions_409_and_pagination_bounds(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        up_bs = statement_upload(
            client,
            layout_bytes("a", "csv", document_type="balance_sheet"),
            "csv",
            user_type="business",
            document_type="balance_sheet",
        )
        assert up_bs.status_code == 201
        ws_bs = up_bs.json()["workspace"]["id"]

        tx_resp = client.get(
            f"/api/workspaces/{ws_bs}/transactions", headers=OWNER_HEADERS
        )
        assert tx_resp.status_code == 409
        assert tx_resp.json()["detail"]["code"] == "unsupported_document_type"

        dash_resp = client.get(
            f"/api/workspaces/{ws_bs}/dashboard", headers=OWNER_HEADERS
        )
        assert dash_resp.status_code == 200
        dash_body = json.loads(dash_resp.content, parse_float=Decimal)
        assert dash_body["document_type"] == "balance_sheet"
        ratio = next(
            m for m in dash_body["analysis"]["metrics"] if m["key"] == "current_ratio"
        )
        assert ratio["unit"] == "ratio"

        # Bank pagination bounds (limit=0 and limit=101 rejected with 422)
        up_bank = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert up_bank.status_code == 201
        ws_bank = up_bank.json()["workspace"]["id"]
        assert (
            client.get(
                f"/api/workspaces/{ws_bank}/transactions?limit=0",
                headers=OWNER_HEADERS,
            ).status_code
            == 422
        )
        assert (
            client.get(
                f"/api/workspaces/{ws_bank}/transactions?limit=101",
                headers=OWNER_HEADERS,
            ).status_code
            == 422
        )

    def test_tc_bb_sys_011_not_ready_document_and_manual_recovery_cleaned(
        self, blackbox_client
    ) -> None:
        client, server = blackbox_client
        server.reject_save = True
        server.reject_delete = True

        failed_up = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert failed_up.status_code == 503
        attempt_id = failed_up.json()["detail"]["attempt_id"]

        att_detail = client.get(
            f"/api/upload-attempts/{attempt_id}", headers=OWNER_HEADERS
        )
        assert att_detail.status_code == 200
        assert att_detail.json()["status"] == "pending"
        ws_id = att_detail.json()["workspace_id"]

        for suffix in ("/analysis", "/dashboard", "/projections"):
            resp = client.get(f"/api/workspaces/{ws_id}{suffix}", headers=OWNER_HEADERS)
            assert resp.status_code == 409
            assert resp.json()["detail"]["code"] == "document_not_ready"
        assert (
            client.post(
                f"/api/workspaces/{ws_id}/summary", headers=OWNER_HEADERS, json={}
            ).status_code
            == 409
        )
        assert (
            client.post(
                f"/api/workspaces/{ws_id}/chat",
                headers=OWNER_HEADERS,
                json={"message": "What is my balance?"},
            ).status_code
            == 409
        )

        # Allow cleanup and invoke manual recovery
        server.reject_delete = False
        rec = client.post(
            f"/api/upload-attempts/{attempt_id}/recover",
            headers=OWNER_HEADERS,
            json={},
        )
        assert rec.status_code == 200
        rec_body = rec.json()
        assert rec_body["status"] == "cleaned"
        assert rec_body["receipt"] is None

        assert (
            client.get(
                f"/api/workspaces/{ws_id}/analysis", headers=OWNER_HEADERS
            ).status_code
            == 404
        )

    def test_tc_bb_sys_012_manual_recovery_preserves_completed_receipt(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        up = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert up.status_code == 201
        ws_id = up.json()["workspace"]["id"]
        doc_id = up.json()["document"]["id"]

        attempts = client.get("/api/upload-attempts", headers=OWNER_HEADERS)
        att_id = attempts.json()["items"][0]["attempt_id"]

        rec = client.post(
            f"/api/upload-attempts/{att_id}/recover",
            headers=OWNER_HEADERS,
            json={},
        )
        assert rec.status_code == 200
        rec_body = rec.json()
        assert rec_body["status"] == "completed"
        assert rec_body["receipt"]["workspace_id"] == ws_id
        assert rec_body["receipt"]["document_id"] == doc_id
        assert rec_body["receipt"]["status"] == "parsed"
        assert rec_body["receipt"]["transaction_count"] >= 1

    def test_tc_bb_sys_013_upload_rate_limit_enforces_429(
        self, blackbox_client
    ) -> None:
        client, _ = blackbox_client
        # Upload allowance is 5 attempts per 60s window
        for _ in range(5):
            ok = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
            assert ok.status_code == 201
        sixth = statement_upload(client, ONE_MONTH_CSV_PATH.read_bytes(), "csv")
        assert sixth.status_code == 429
        assert int(sixth.headers["Retry-After"]) >= 1

    def test_tc_bb_sys_014_auth_unavailable_when_unconfigured(
        self, monkeypatch
    ) -> None:
        from app.core.config import Settings, get_settings

        monkeypatch.setitem(
            app.dependency_overrides,
            get_settings,
            lambda: Settings(supabase_url=None, supabase_publishable_key=None),
        )
        monkeypatch.delitem(app.dependency_overrides, get_auth_client, raising=False)
        with TestClient(app) as client:
            res = client.get("/api/me", headers=OWNER_HEADERS)
            assert res.status_code == 503
            assert res.json()["detail"]["code"] == "auth_unavailable"


# ==============================================================================
# PART C: Extended Sprint 3 Bank Statement Analytics Black-Box Suite
# ==============================================================================
class TestExtendedBankAnalyticsBlackBoxSuite:
    """Black-box verification of all Sprint 3 pure Bank Statement Analytics engines."""

    def test_tc_bb_ext_001_monthly_cash_flow_analyzer(self) -> None:
        stmt = json.loads(
            (CONTRACTS_DIR / "bank-statement.json").read_text(encoding="utf-8")
        )
        res = calculate_monthly_cash_flow(stmt)
        assert res["status"] == "available"
        assert res["calculation_id"] == CALCULATION_ID_MONTHLY_CASH_FLOW
        assert res["currency"] == "INR"
        assert len(res["months"]) == 1
        assert res["months"][0]["month"] == "2026-01"

    def test_tc_bb_ext_002_duplicate_transaction_detector(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {
                    "date": "2026-01-10",
                    "description": "Coffee Shop POS",
                    "debit": "250.00",
                    "credit": "0.00",
                    "source_row": 6,
                },
                {
                    "date": "2026-01-10",
                    "description": "Coffee Shop POS",
                    "debit": "250.00",
                    "credit": "0.00",
                    "source_row": 7,
                },
            ]
        )
        res = detect_duplicate_transactions(stmt)
        assert res["status"] == "available"
        assert res["calculation_id"] == CALCULATION_ID_DUPLICATE_DETECTOR
        assert res["duplicate_groups_count"] == 1

    def test_tc_bb_ext_003_recurring_transaction_detector(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {
                    "date": "2026-01-05",
                    "description": "Netflix Subscription",
                    "debit": "649.00",
                    "credit": "0.00",
                    "source_row": 6,
                },
                {
                    "date": "2026-02-05",
                    "description": "Netflix Subscription",
                    "debit": "649.00",
                    "credit": "0.00",
                    "source_row": 7,
                },
                {
                    "date": "2026-03-05",
                    "description": "Netflix Subscription",
                    "debit": "649.00",
                    "credit": "0.00",
                    "source_row": 8,
                },
            ]
        )
        res = detect_recurring_transactions(stmt)
        assert res["status"] == "available"
        assert res["calculation_id"] == CALCULATION_ID_RECURRING_DETECTOR
        assert res["recurring_streams_count"] == 1
        assert res["recurring_streams"][0]["cadence"] == "monthly"

    def test_tc_bb_ext_004_spending_category_analyzer(self) -> None:
        stmt = json.loads(
            (CONTRACTS_DIR / "bank-statement.json").read_text(encoding="utf-8")
        )
        res = analyze_spending_categories(stmt)
        assert res["status"] == "available"
        assert res["calculation_id"] == CALCULATION_ID_SPENDING_CATEGORIES
        assert len(res["categories"]) == 7

    def test_tc_bb_ext_005_unusual_transaction_detector(self) -> None:
        stmt = _base_stmt(
            transactions=[
                {
                    "date": "2026-01-01",
                    "description": "Lunch 1",
                    "debit": "100",
                    "credit": "0",
                    "source_row": 6,
                },
                {
                    "date": "2026-01-02",
                    "description": "Lunch 2",
                    "debit": "120",
                    "credit": "0",
                    "source_row": 7,
                },
                {
                    "date": "2026-01-03",
                    "description": "Lunch 3",
                    "debit": "110",
                    "credit": "0",
                    "source_row": 8,
                },
                {
                    "date": "2026-01-04",
                    "description": "Lunch 4",
                    "debit": "130",
                    "credit": "0",
                    "source_row": 9,
                },
                {
                    "date": "2026-01-05",
                    "description": "Lunch 5",
                    "debit": "115",
                    "credit": "0",
                    "source_row": 10,
                },
                {
                    "date": "2026-01-06",
                    "description": "Overdraft Penalty Fee",
                    "debit": "5000",
                    "credit": "0",
                    "source_row": 11,
                },
            ]
        )
        res = detect_unusual_transactions(stmt)
        assert res["status"] == "available"
        assert res["calculation_id"] == CALCULATION_ID_UNUSUAL_DETECTOR
        assert res["unusual_transactions_count"] == 1
        assert set(res["unusual_transactions"][0]["anomaly_types"]) == {
            "amount_outlier",
            "spending_spike",
            "account_penalty_or_fee",
        }

    def test_tc_bb_ext_006_immutability_of_canonical_input(self) -> None:
        stmt = json.loads(
            (CONTRACTS_DIR / "bank-statement.json").read_text(encoding="utf-8")
        )
        snapshot = deepcopy(stmt)
        analyze_bank_statement(stmt)
        calculate_monthly_cash_flow(stmt)
        detect_duplicate_transactions(stmt)
        detect_recurring_transactions(stmt)
        analyze_spending_categories(stmt)
        detect_unusual_transactions(stmt)
        assert stmt == snapshot
