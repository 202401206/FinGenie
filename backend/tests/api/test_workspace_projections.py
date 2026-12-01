"""Projection HTTP behavior over real owned-reader and calculator code."""

import json
from copy import deepcopy
from datetime import date
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch
from uuid import UUID

import pytest
import simplejson

from app.analysis.projections import ProjectionUnavailable, build_bank_projections
from app.main import app
from app.parsers.bank_statement.csv_parser import parse_bank_statement_csv
from app.schemas.projection_responses import WorkspaceProjectionsResponse
from tests.api.test_workspace_dashboard import dashboard_client as dashboard_client
from tests.db.test_parsed_document_reads import DOCUMENT, WORKSPACE, document

URL = f"/api/workspaces/{WORKSPACE}/projections"
HEADERS = {"Authorization": "Bearer owner"}
FIXTURE = (
    Path(__file__).resolve().parents[1]
    / "parsers/fixtures/synthetic_bank_statement_projection_history.csv"
)


@pytest.fixture
def projection_client(dashboard_client):
    client, state = dashboard_client
    state["rows"][0]["parsed_json"] = parse_bank_statement_csv(
        FIXTURE.read_bytes(), document_id=DOCUMENT
    ).model_dump(mode="python")
    state["rows"] = simplejson.loads(
        simplejson.dumps(state["rows"], use_decimal=True, default=str), use_decimal=True
    )
    return client, state


@pytest.mark.parametrize("months", [None, 1, 6])
def test_owned_projection_default_and_boundary_horizons(projection_client, months):
    client, state = projection_client
    before = deepcopy(state["rows"])
    response = client.get(
        URL, headers=HEADERS, params={} if months is None else {"months": months}
    )
    assert response.status_code == 200, response.text
    body = json.loads(response.content, parse_float=Decimal)
    count = 3 if months is None else months
    assert body["workspace_id"] == str(WORKSPACE)
    assert body["document_id"] == str(DOCUMENT)
    assert body["currency"] == "INR"
    assert body["history_start"] == "2026-01-01"
    assert body["history_end"] == "2026-03-31"
    assert body["history_months"] == 3
    assert body["method"] == "monthly_average_net_flow"
    assert body["calculation_id"] == "bank.balance_projection.v1"
    assert len(body["points"]) == count
    assert [p["expected_balance"] for p in body["points"]] == [
        9000 - 3000 * k for k in range(1, count + 1)
    ]
    assert body["runway"]["value"] == Decimal("3.00")
    assert body["runway"]["calculation_id"] == "bank.cash_runway.v1"
    assert body["assumptions"]
    assert all(
        ref["document_id"] == str(DOCUMENT) and ref["field_paths"]
        for ref in body["source_refs"] + body["runway"]["source_refs"]
    )
    assert state["rows"] == before
    assert state["reads"] == ["/rest/v1/workspaces", "/rest/v1/documents"]


@pytest.mark.parametrize("months", ["0", "7", "-1", "1.5", "invalid", "true", ""])
def test_invalid_horizon_is_422_without_financial_reads(projection_client, months):
    client, state = projection_client
    result = client.get(URL, headers=HEADERS, params={"months": months})
    assert result.status_code == 422
    assert state["reads"] == []


def test_invalid_uuid_is_422(projection_client):
    client, state = projection_client
    result = client.get("/api/workspaces/invalid/projections", headers=HEADERS)
    assert result.status_code == 422
    assert state["reads"] == []


@pytest.mark.parametrize(
    "token", [None, "Basic invalid", "Bearer invalid", "Bearer expired"]
)
def test_unverified_identity_cannot_read_projections(projection_client, token):
    client, state = projection_client
    result = client.get(URL, headers={} if token is None else {"Authorization": token})
    assert result.status_code == 401
    assert result.headers["www-authenticate"] == "Bearer"
    assert state["reads"] == []


def test_missing_and_foreign_workspaces_match_before_calculation(projection_client):
    client, state = projection_client
    with patch("app.api.routes.projections.build_workspace_projections") as calculate:
        foreign = client.get(URL, headers={"Authorization": "Bearer other"})
        missing = client.get(
            f"/api/workspaces/{UUID(int=999)}/projections", headers=HEADERS
        )
    assert foreign.status_code == missing.status_code == 404
    assert foreign.json() == missing.json()
    assert state["reads"] == ["/rest/v1/workspaces", "/rest/v1/workspaces"]
    calculate.assert_not_called()


@pytest.mark.parametrize("status", ["uploaded", "failed", "absent"])
def test_unparsed_document_blocks_calculation(projection_client, status):
    client, state = projection_client
    if status == "absent":
        state["rows"] = []
    else:
        state["rows"][0]["status"] = status
    with patch("app.api.routes.projections.build_workspace_projections") as calculate:
        result = client.get(URL, headers=HEADERS)
    assert result.status_code == 409
    assert result.json()["detail"]["code"] == "document_not_ready"
    calculate.assert_not_called()


def test_balance_sheet_is_rejected_without_bank_calculation(projection_client):
    client, state = projection_client
    state.update(kind="balance_sheet", rows=[document("balance_sheet")])
    with patch(
        "app.services.workspace_projections.build_bank_projections"
    ) as calculate:
        result = client.get(URL, headers=HEADERS)
    assert result.status_code == 409
    assert result.json()["detail"] == {
        "code": "unsupported_document_type",
        "message": "Projections are available only for bank statements.",
    }
    calculate.assert_not_called()


@pytest.mark.parametrize("field", ["currency", "opening_balance", "closing_balance"])
def test_missing_required_saved_values_have_readiness_error(projection_client, field):
    client, state = projection_client
    state["rows"][0]["parsed_json"][field] = None
    result = client.get(URL, headers=HEADERS)
    assert result.status_code == 409
    assert result.json()["detail"]["code"] == "projection_not_ready"


@pytest.mark.parametrize(
    "case", ["missing_period", "short_period", "partial_period", "unreconciled"]
)
def test_history_and_reliability_errors_are_distinct(projection_client, case):
    client, state = projection_client
    parsed = state["rows"][0]["parsed_json"]
    if case == "missing_period":
        parsed["period_start"] = None
    elif case == "short_period":
        state["rows"] = [document()]
    elif case == "partial_period":
        parsed["period_start"] = "2026-01-02"
    else:
        parsed["closing_balance"] = Decimal("9001")
    result = client.get(URL, headers=HEADERS)
    assert result.status_code == 409
    assert result.json()["detail"]["code"] == (
        "projection_not_ready" if case == "unreconciled" else "insufficient_history"
    )


@pytest.mark.parametrize("status", [401, 503])
def test_database_errors_preserve_existing_safe_contract(projection_client, status):
    client, state = projection_client
    state["db_error"] = status
    result = client.get(URL, headers=HEADERS)
    assert result.status_code == status
    assert result.json()["detail"]["code"] == (
        "unauthorized" if status == 401 else "database_unavailable"
    )
    assert "private SQL" not in result.text


@pytest.mark.parametrize("error", [ValueError, ArithmeticError, RuntimeError])
def test_unexpected_calculator_failure_is_safe_503(projection_client, error):
    client, _ = projection_client
    with patch(
        "app.services.workspace_projections.build_bank_projections",
        side_effect=error("private calculation diagnostics"),
    ):
        result = client.get(URL, headers=HEADERS)
    assert result.status_code == 503
    assert result.json()["detail"]["code"] == "projections_unavailable"
    assert "private" not in result.text and "points" not in result.json()


@pytest.mark.parametrize(
    "code,status", [("projection_not_ready", 409), ("unknown_private_code", 503)]
)
def test_domain_error_messages_cannot_expose_calculator_details(
    projection_client, code, status
):
    client, _ = projection_client
    with patch(
        "app.services.workspace_projections.build_bank_projections",
        side_effect=ProjectionUnavailable(code, "private calculation diagnostics"),
    ):
        result = client.get(URL, headers=HEADERS)
    assert result.status_code == status
    assert "private" not in result.text


@pytest.mark.parametrize(
    "case",
    [
        "float",
        "bool",
        "string",
        "nan",
        "infinity",
        "foreign_source",
        "foreign_runway_source",
        "wrong_month",
        "wrong_count",
        "invalid_runway",
        "private_field",
    ],
)
def test_invalid_calculator_output_is_rejected(projection_client, case):
    client, _ = projection_client

    def invalid(data, *, months):
        result = build_bank_projections(data, months)
        if case in {"float", "bool", "string", "nan", "infinity"}:
            result["points"][0]["expected_balance"] = {
                "float": 0.1,
                "bool": True,
                "string": "6000",
                "nan": Decimal("NaN"),
                "infinity": Decimal("Infinity"),
            }[case]
        elif case == "foreign_source":
            result["source_refs"][0]["document_id"] = str(UUID(int=99))
        elif case == "foreign_runway_source":
            result["runway"]["source_refs"] = deepcopy(result["runway"]["source_refs"])
            result["runway"]["source_refs"][0]["document_id"] = str(UUID(int=99))
        elif case == "wrong_month":
            result["points"][0]["month"] = "2026-03"
        elif case == "wrong_count":
            result["points"].pop()
        elif case == "invalid_runway":
            result["runway"].update(value=None, status="available")
        else:
            result["private_path"] = "private/synthetic.csv"
        return result

    with patch(
        "app.services.workspace_projections.build_bank_projections", side_effect=invalid
    ):
        result = client.get(URL, headers=HEADERS)
    assert result.status_code == 503
    assert result.json()["detail"]["code"] == "projections_unavailable"
    assert "private/synthetic.csv" not in result.text


def test_serialization_failure_is_sanitized(projection_client):
    client, _ = projection_client
    with patch.object(
        WorkspaceProjectionsResponse,
        "to_wire_json",
        side_effect=TypeError("private serialization diagnostics"),
    ):
        result = client.get(URL, headers=HEADERS)
    assert result.status_code == 503
    assert "private" not in result.text


def test_large_decimal_wire_numbers_and_not_depleting_runway(projection_client):
    client, state = projection_client
    parsed = state["rows"][0]["parsed_json"]
    amount = Decimal("123456789012345678901234567890.12")
    parsed.update(opening_balance=amount, closing_balance=amount)
    parsed["transactions"] = [
        {
            "date": "2026-01-10",
            "description": "Synthetic zero flow",
            "debit": 0,
            "credit": 0,
            "balance": amount,
            "source_row": 6,
        }
    ]
    result = client.get(URL, headers=HEADERS)
    assert result.status_code == 200, result.text
    assert b"123456789012345678901234567890.12" in result.content
    body = json.loads(result.content, parse_float=Decimal)
    assert all(p["expected_balance"] == amount for p in body["points"])
    assert body["runway"]["value"] is None
    assert body["runway"]["status"] == "unavailable"
    assert body["runway"]["reason"] == "not_depleting"


def test_zero_runway_is_available_and_future_points_may_be_negative(projection_client):
    client, state = projection_client
    parsed = state["rows"][0]["parsed_json"]
    parsed["closing_balance"] = 0
    parsed["transactions"] = [
        {
            "date": "2026-01-10",
            "description": "Synthetic depletion",
            "debit": 18000,
            "credit": 0,
            "balance": 0,
            "source_row": 6,
        }
    ]
    result = client.get(URL, headers=HEADERS)
    assert result.status_code == 200, result.text
    body = result.json()
    assert body["points"][0]["expected_balance"] == -6000
    assert body["runway"]["value"] == 0
    assert body["runway"]["status"] == "available"
    assert body["runway"]["reason"] is None


def test_calendar_year_rollover(projection_client):
    client, state = projection_client
    parsed = state["rows"][0]["parsed_json"]
    parsed.update(period_start="2025-10-01", period_end="2025-12-31")
    for row in parsed["transactions"]:
        day = date.fromisoformat(row["date"])
        row["date"] = date(2025, 10 if day.month == 1 else 12, day.day).isoformat()
    result = client.get(URL, headers=HEADERS)
    assert result.status_code == 200, result.text
    assert [p["month"] for p in result.json()["points"]] == [
        "2026-01",
        "2026-02",
        "2026-03",
    ]


def test_projections_do_not_use_ai_or_the_ai_allowance(projection_client):
    client, state = projection_client
    with patch(
        "app.ai.chatbot.GroqProvider", side_effect=AssertionError("No AI expected")
    ):
        for _ in range(11):
            assert client.get(URL, headers=HEADERS).status_code == 200
    assert len(state["reads"]) == 22


def test_openapi_describes_projection_numbers_auth_and_query():
    spec = app.openapi()
    operation = spec["paths"]["/api/workspaces/{workspace_id}/projections"]["get"]
    assert operation["security"] == [{"HTTPBearer": []}]
    assert {"200", "401", "404", "409", "422", "503"} <= set(operation["responses"])
    assert "429" not in operation["responses"]
    months = next(p for p in operation["parameters"] if p["name"] == "months")["schema"]
    assert months["minimum"] == 1 and months["maximum"] == 6 and months["default"] == 3
    schemas = spec["components"]["schemas"]
    assert (
        schemas["ProjectionPoint"]["properties"]["expected_balance"]["type"] == "number"
    )
    assert {
        s["type"] for s in schemas["CashRunway"]["properties"]["value"]["anyOf"]
    } == {"number", "null"}
    assert schemas["WorkspaceProjectionsResponse"]["additionalProperties"] is False


def test_published_projection_example_validates_and_round_trips_exactly():
    path = (
        Path(__file__).resolve().parents[3] / "contracts/examples/bank-projections.json"
    )
    example = simplejson.loads(path.read_bytes(), use_decimal=True)
    payload = WorkspaceProjectionsResponse.model_validate(example)
    assert simplejson.loads(payload.to_wire_json(), use_decimal=True) == example
    assert payload.runway.value == Decimal("3.00")
    assert [point.expected_balance for point in payload.points] == [
        Decimal("6000.00"),
        Decimal("3000.00"),
        Decimal("0.00"),
    ]
