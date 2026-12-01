"""Real uploads, SQL ownership and read-only projection HTTP responses."""

from copy import deepcopy
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

import pytest
import simplejson

from tests.integration.test_bank_projection_pipeline import (
    PROJECTION_CSV_PATH,
    csv_to_xlsx_bytes,
)
from tests.integration.test_persistence_recovery import (
    ROOT,
    layout_bytes,
    statement_upload,
)
from tests.integration.test_persistence_recovery import (
    api_database_client as api_database_client,
)
from tests.integration.test_persistence_recovery import database as database
from tests.integration.test_workspace_dashboard_integration import financial_snapshot

HEADERS = {"Authorization": "Bearer token-a"}


def upload_projection(client, content=None, *, kind="csv", user_type="personal"):
    if content is None:
        content = PROJECTION_CSV_PATH.read_bytes()
    if kind == "xlsx":
        content = csv_to_xlsx_bytes(content, sheet_name="Synthetic projection account")
    uploaded = statement_upload(client, content, kind, user_type=user_type)
    assert uploaded.status_code == 201, uploaded.text
    saved = uploaded.json()
    return saved, content, f"/api/workspaces/{saved['workspace']['id']}/projections"


@pytest.mark.parametrize("kind", ["csv", "xlsx"])
@pytest.mark.parametrize("user_type", ["personal", "business"])
@pytest.mark.parametrize("months", [None, 6])
def test_uploaded_owned_projection_is_exact_traced_repeatable_and_read_only(
    api_database_client, monkeypatch, kind, user_type, months
):
    client, server = api_database_client
    saved, content, url = upload_projection(client, kind=kind, user_type=user_type)
    workspace_id, document_id = saved["workspace"]["id"], saved["document"]["id"]
    before = financial_snapshot(server, workspace_id)
    files_before = deepcopy(server.files)
    calls = []
    handle = server.handle

    def record(request):
        calls.append((request.method, request.url.path))
        return handle(request)

    monkeypatch.setattr(server, "handle", record)
    params = {} if months is None else {"months": months}
    with patch(
        "app.ai.chatbot.GroqProvider", side_effect=AssertionError("No AI expected")
    ):
        first = client.get(url, headers=HEADERS, params=params)
        repeated = client.get(url, headers=HEADERS, params=params)
    assert first.status_code == repeated.status_code == 200, first.text
    assert first.content == repeated.content
    body = simplejson.loads(first.content, use_decimal=True)
    assert body["workspace_id"] == workspace_id
    assert body["document_id"] == document_id
    assert body["currency"] == "INR"
    assert body["history_start"] == "2026-01-01"
    assert body["history_end"] == "2026-03-31"
    assert body["baseline_month"] == "2026-03"
    assert [point["expected_balance"] for point in body["points"]] == [
        Decimal(9000 - 3000 * k) for k in range(1, (months or 3) + 1)
    ]
    assert body["runway"]["value"] == Decimal("3.00")
    refs = body["source_refs"] + body["runway"]["source_refs"]
    for ref in refs:
        assert ref["document_id"] == document_id
        assert ref["sheet_name"] == (
            "Synthetic projection account" if kind == "xlsx" else None
        )
        # CSV evidence uses logical records; embedded newlines count once.
        # Preserve the parser/saved evidence rather than renumbering it here.
        assert ref["source_rows"] == [3, 6, 7, 8, 9, 10]
        assert {"period_start", "period_end", "closing_balance"} <= set(
            ref["field_paths"]
        )
        assert all(
            f"transactions[{index}].{field}" in ref["field_paths"]
            for index in range(4)
            for field in ("credit", "debit")
        )
    assert all(method == "GET" for method, _ in calls)
    assert sum(path == "/rest/v1/documents" for _, path in calls) == 2
    assert financial_snapshot(server, workspace_id) == before
    assert server.files == files_before and content in server.files.values()
    for private in (
        "parsed_json",
        "file_path",
        "user_id",
        "access_token",
        "account_holder",
    ):
        assert private not in body
    foreign = client.get(url, headers={"Authorization": "Bearer token-b"})
    missing = client.get(f"/api/workspaces/{uuid4()}/projections", headers=HEADERS)
    assert foreign.status_code == missing.status_code == 404
    assert foreign.json() == missing.json()

    if kind == "csv" and user_type == "personal" and months is None:
        example = simplejson.loads(
            (ROOT / "contracts/examples/bank-projections.json").read_bytes(),
            use_decimal=True,
        )
        normalized = first.content.decode().replace(
            workspace_id, example["workspace_id"]
        )
        normalized = normalized.replace(document_id, example["document_id"])
        assert simplejson.loads(normalized, use_decimal=True) == example


@pytest.mark.parametrize(
    "old,new,code",
    [
        (b"Currency: INR,", b"", "projection_not_ready"),
        (b"Opening Balance: 18000", b"", "projection_not_ready"),
        (b"Closing Balance: 9000", b"", "projection_not_ready"),
        (b"Closing Balance: 9000", b"Closing Balance: 9001", "projection_not_ready"),
        (
            b"2026-01-01 to 2026-03-31",
            b"2026-01-02 to 2026-03-31",
            "insufficient_history",
        ),
    ],
)
def test_valid_uploads_with_history_or_value_gaps_return_readiness_errors(
    api_database_client, old, new, code
):
    client, server = api_database_client
    content = PROJECTION_CSV_PATH.read_bytes()
    assert old in content
    saved, _, url = upload_projection(client, content=content.replace(old, new, 1))
    before = financial_snapshot(server, saved["workspace"]["id"])
    response = client.get(url, headers=HEADERS)
    assert response.status_code == 409, response.text
    assert response.json()["detail"]["code"] == code
    assert financial_snapshot(server, saved["workspace"]["id"]) == before


def test_one_month_upload_remains_valid_but_projections_require_more_history(
    api_database_client,
):
    client, _ = api_database_client
    _, _, url = upload_projection(client, content=layout_bytes("a", "csv"))
    result = client.get(url, headers=HEADERS)
    assert result.status_code == 409
    assert result.json()["detail"]["code"] == "insufficient_history"


def test_uploaded_balance_is_not_a_bank_projection(api_database_client):
    client, _ = api_database_client
    result = statement_upload(
        client,
        layout_bytes("a", "csv", document_type="balance_sheet"),
        user_type="business",
        document_type="balance_sheet",
    )
    assert result.status_code == 201, result.text
    workspace_id = result.json()["workspace"]["id"]
    response = client.get(
        f"/api/workspaces/{workspace_id}/projections", headers=HEADERS
    )
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "unsupported_document_type"


def test_source_currency_and_positive_flow_runway_survive_real_save(
    api_database_client,
):
    client, _ = api_database_client
    content = (
        b"Currency: USD,Period: 2026-01-01 to 2026-03-31\n"
        b"Opening Balance: 1000000000000000000000000000000.00\n"
        b"Date,Description,Debit,Credit,Balance\n"
        b"2026-01-10,Synthetic receipt,0,0.03,1000000000000000000000000000000.03\n"
        b"Closing Balance: 1000000000000000000000000000000.03\n"
    )
    _, _, url = upload_projection(client, content=content)
    result = client.get(url, headers=HEADERS)
    assert result.status_code == 200, result.text
    body = simplejson.loads(result.content, use_decimal=True)
    assert body["currency"] == "USD"
    assert [point["expected_balance"] for point in body["points"]] == [
        Decimal("1000000000000000000000000000000.04"),
        Decimal("1000000000000000000000000000000.05"),
        Decimal("1000000000000000000000000000000.06"),
    ]
    assert body["runway"]["value"] is None
    assert body["runway"]["reason"] == "not_depleting"
    assert b"1000000000000000000000000000000.04" in result.content
