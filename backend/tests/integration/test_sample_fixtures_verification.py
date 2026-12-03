"""Verify all synthetic CSV/XLSX sample files in samples/ against samples/expected_outputs.json."""

import json
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import pytest

from app.analysis.balance_sheet_kpis import analyze_balance_sheet
from app.analysis.bank_kpis import analyze_bank_statement
from app.analysis.projections import ProjectionUnavailable, build_bank_projections
from app.db.parsed_models import ParsedBankStatement
from app.db.parsed_read_models import ParsedBalanceSheet
from app.parsers.balance_sheet import parse_balance_sheet
from app.parsers.bank_statement import parse_bank_statement
from app.parsers.errors import (
    AmbiguousWorksheetError,
    InvalidStatementError,
    UnsupportedFormatError,
)

ROOT = Path(__file__).resolve().parents[3]
SAMPLES_DIR = ROOT / "samples"
EXPECTED_PATH = SAMPLES_DIR / "expected_outputs.json"

ERROR_MAP = {
    "UnsupportedFormatError": UnsupportedFormatError,
    "InvalidStatementError": InvalidStatementError,
    "AmbiguousWorksheetError": AmbiguousWorksheetError,
}


def _load_manifest() -> dict:
    return json.loads(EXPECTED_PATH.read_text(encoding="utf-8"))["files"]


@pytest.mark.parametrize("filename", list(_load_manifest().keys()))
def test_sample_fixture_matches_expected_output(filename: str) -> None:
    """Every synthetic sample file parses, validates at DB boundary, and produces exact expected outputs."""
    spec = _load_manifest()[filename]
    file_path = SAMPLES_DIR / filename
    assert file_path.exists(), f"Missing sample file {file_path}"
    content = file_path.read_bytes()
    doc_id = uuid4()
    kind = spec["file_kind"]
    doc_type = spec["document_type"]

    if "expected_error" in spec:
        exc_cls = ERROR_MAP[spec["expected_error"]]
        with pytest.raises(exc_cls):
            if doc_type == "bank_statement":
                parse_bank_statement(content, file_kind=kind, document_id=doc_id)
            else:
                parse_balance_sheet(content, file_kind=kind, document_id=doc_id)
        return

    if doc_type == "bank_statement":
        parsed_model = parse_bank_statement(content, file_kind=kind, document_id=doc_id)
        payload = parsed_model.model_dump(mode="python")
        db_model = ParsedBankStatement.model_validate(payload)
        db_dict = db_model.model_dump(mode="python")

        p_exp = spec["parser"]
        assert parsed_model.bank == p_exp["bank"]
        assert parsed_model.currency == p_exp["currency"]
        assert str(parsed_model.period_start) == p_exp["period_start"]
        assert str(parsed_model.period_end) == p_exp["period_end"]
        assert parsed_model.opening_balance == Decimal(p_exp["opening_balance"])
        assert parsed_model.closing_balance == Decimal(p_exp["closing_balance"])
        assert len(parsed_model.transactions) == p_exp["transaction_count"]
        assert [t.source_row for t in parsed_model.transactions] == p_exp[
            "transaction_source_rows"
        ]
        assert parsed_model.source_metadata.sheet_name == p_exp["sheet_name"]

        analysis = analyze_bank_statement(
            db_dict, str(uuid4()), include_reconciliation_metric=True
        )
        a_exp = spec["analysis"]
        assert analysis["reliability"] == a_exp["reliability"]
        by_key = {m["key"]: m for m in analysis["metrics"]}
        assert by_key["total_credit"]["value"] == Decimal(a_exp["total_credit"])
        assert by_key["total_debit"]["value"] == Decimal(a_exp["total_debit"])
        assert by_key["net_cash_flow"]["value"] == Decimal(a_exp["net_cash_flow"])
        assert by_key["balance_reconciliation"]["value"] == Decimal(
            a_exp["reconciliation_discrepancy"]
        )

        proj_exp = spec["projections"]
        if proj_exp["status"] == "available":
            res3 = build_bank_projections(db_dict, months=3)
            assert res3["baseline_month"] == proj_exp["baseline_month"]
            assert [
                {"month": p["month"], "expected_balance": str(p["expected_balance"])}
                for p in res3["points"]
            ] == proj_exp["months_3"]
            r_exp = proj_exp["runway"]
            assert res3["runway"]["status"] == r_exp["status"]
            assert (
                str(res3["runway"]["value"])
                if res3["runway"]["value"] is not None
                else None
            ) == r_exp["value"]
            assert res3["runway"]["reason"] == r_exp["reason"]

            if "months_6" in proj_exp:
                res6 = build_bank_projections(db_dict, months=6)
                assert [
                    {
                        "month": p["month"],
                        "expected_balance": str(p["expected_balance"]),
                    }
                    for p in res6["points"]
                ] == proj_exp["months_6"]
        else:
            with pytest.raises(ProjectionUnavailable) as exc_info:
                build_bank_projections(db_dict, months=3)
            assert exc_info.value.code == proj_exp["error_code"]

    else:
        parsed_model = parse_balance_sheet(content, file_kind=kind, document_id=doc_id)
        payload = parsed_model.model_dump(mode="python")
        db_model = ParsedBalanceSheet.model_validate(payload)
        db_dict = db_model.model_dump(mode="python")

        p_exp = spec["parser"]
        assert parsed_model.company == p_exp["company"]
        assert str(parsed_model.reporting_date) == p_exp["reporting_date"]
        assert parsed_model.currency == p_exp["currency"]
        assert parsed_model.unit_scale == p_exp["unit_scale"]
        assert parsed_model.assets.total == Decimal(p_exp["assets_total"])
        assert parsed_model.liabilities.total == Decimal(p_exp["liabilities_total"])
        assert parsed_model.equity.total == Decimal(p_exp["equity_total"])
        assert parsed_model.source_metadata.sheet_name == p_exp["sheet_name"]
        if "prior_period_count" in p_exp:
            prior = [
                u for u in parsed_model.unmapped if u.reason == "prior_period_value"
            ]
            assert len(prior) == p_exp["prior_period_count"]
        if "retained_earnings" in p_exp:
            assert parsed_model.equity.retained_earnings == Decimal(
                p_exp["retained_earnings"]
            )

        analysis = analyze_balance_sheet(
            db_dict, str(uuid4()), include_current_ratio=True
        )
        a_exp = spec["analysis"]
        assert analysis["reliability"] == a_exp["reliability"]
        by_key = {m["key"]: m for m in analysis["metrics"]}
        assert by_key["working_capital"]["value"] == Decimal(a_exp["working_capital"])
        assert by_key["balance_difference"]["value"] == Decimal(
            a_exp["balance_difference"]
        )
        if "current_ratio" in a_exp:
            assert by_key["current_ratio"]["value"] == Decimal(a_exp["current_ratio"])
        else:
            assert by_key["current_ratio"]["status"] == a_exp["current_ratio_status"]


def test_sample_upload_route_accepts_valid_and_rejects_invalid_and_personal_balance_sheet(
    monkeypatch,
) -> None:
    """Verify sample fixtures through the real FastAPI /api/upload route with mocked Supabase transport."""
    import httpx
    import simplejson
    from fastapi.testclient import TestClient

    from app.api.rate_limits import get_rate_limiter
    from app.core.rate_limits import RequestRateLimiter
    from app.core.security import get_auth_client
    from app.main import app

    owner = "10000000-0000-4000-8000-000000000001"
    events: list[str] = []
    state: dict = {}

    def handle(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/auth/v1/user":
            return httpx.Response(200, json={"id": owner})
        if path.endswith("/get_upload_generation"):
            return httpx.Response(200, json={"generation": 0})
        if path.endswith("/create_upload_attempt"):
            events.append("create_upload_attempt")
            data = simplejson.loads(request.content, use_decimal=True)
            ctx = data["p_context"]
            state["journal"] = {
                "attempt_id": data["p_attempt_id"],
                "workspace_id": ctx["workspace_id"],
                "document_id": ctx["document_id"],
                "document_type": ctx["document_type"],
                "status": "pending",
                "last_error_code": None,
                "receipt": None,
                "created_at": "2026-12-03T09:00:00Z",
                "updated_at": "2026-12-03T09:00:00Z",
            }
            return httpx.Response(200, json=state["journal"])
        if path.endswith("/reserve_source_upload_at_generation"):
            events.append("reserve")
            values = simplejson.loads(request.content)
            return httpx.Response(
                200,
                json={
                    "workspace": {
                        "id": values["p_workspace_id"],
                        "name": values["p_name"],
                        "user_type": values["p_user_type"],
                        "document_type": values["p_document_type"],
                        "created_at": "2026-12-03T09:00:00Z",
                    },
                    "document": {
                        "id": values["p_document_id"],
                        "status": "uploaded",
                        "file_path": f"{owner}/{values['p_workspace_id']}/{values['p_document_id']}/source.{values['p_file_extension']}",
                    },
                },
            )
        if path.startswith("/storage/v1/object/financial-documents/"):
            events.append("storage")
            return httpx.Response(
                200, json={"Key": path.removeprefix("/storage/v1/object/")}
            )
        if path.endswith("/finalize_bank_statement") or path.endswith(
            "/finalize_balance_sheet"
        ):
            events.append("finalize")
            values = simplejson.loads(request.content, use_decimal=True)
            txs = values["p_parsed_json"].get("transactions", [])
            state["receipt"] = {
                "workspace_id": values["p_workspace_id"],
                "document_id": values["p_document_id"],
                "status": "parsed",
                "transaction_count": len(txs),
            }
            return httpx.Response(200, json=state["receipt"])
        if path.endswith("/settle_upload_attempt"):
            events.append("settle")
            state["journal"]["status"] = "completed"
            state["journal"]["receipt"] = state["receipt"]
            return httpx.Response(200, json=state["journal"])
        raise AssertionError(f"Unexpected path {path}")

    async def connection():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            headers={"apikey": "sb_publishable_synthetic"},
            transport=httpx.MockTransport(handle),
        ) as upstream:
            yield upstream

    previous = app.dependency_overrides.copy()
    limiter = RequestRateLimiter()
    app.dependency_overrides[get_auth_client] = connection
    app.dependency_overrides[get_rate_limiter] = lambda: limiter
    try:
        manifest = _load_manifest()
        with TestClient(app) as client:
            for fname, spec in manifest.items():
                limiter._windows.clear()
                mime = (
                    "text/csv"
                    if spec["file_kind"] == "csv"
                    else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                )
                content = (SAMPLES_DIR / fname).read_bytes()
                events.clear()
                user_type = (
                    "business"
                    if spec["document_type"] == "balance_sheet"
                    else "personal"
                )
                resp = client.post(
                    "/api/upload",
                    headers={"Authorization": "Bearer token-a"},
                    data={
                        "user_type": user_type,
                        "document_type": spec["document_type"],
                    },
                    files={"file": (fname, content, mime)},
                )
                assert resp.status_code == spec["expected_upload_http_status"], (
                    fname,
                    resp.text,
                )
                if resp.status_code != 201:
                    assert events == []

                if "personal_user_expected_http_status" in spec:
                    events.clear()
                    resp_p = client.post(
                        "/api/upload",
                        headers={"Authorization": "Bearer token-a"},
                        data={
                            "user_type": "personal",
                            "document_type": spec["document_type"],
                        },
                        files={"file": (fname, content, mime)},
                    )
                    assert (
                        resp_p.status_code == spec["personal_user_expected_http_status"]
                    )
                    assert events == []
    finally:
        app.dependency_overrides = previous
