"""Combined workspace flows using real parsers, repositories and local SQL/RLS.

Auth and Storage use the existing synthetic transport; AI is explicitly offline.
Includes the merged projection route and its original saved-document evidence.
"""

from copy import deepcopy
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
import simplejson
from fastapi.testclient import TestClient

from app.core.security import get_auth_client
from app.main import app
from tests.integration.test_bank_projection_pipeline import (
    PROJECTION_CSV_PATH,
    csv_to_xlsx_bytes,
)
from tests.integration.test_persistence_recovery import database as database
from tests.integration.test_persistence_recovery import (
    layout_bytes,
    local_api_connection,
    statement_upload,
)
from tests.integration.test_settings import SettingsSupabase
from tests.integration.test_workspace_dashboard_integration import financial_snapshot

OWNER_HEADERS = {"Authorization": "Bearer token-a"}
OTHER_HEADERS = {"Authorization": "Bearer token-b"}


@pytest.fixture
def workflow_client(database, monkeypatch):
    # This callable talks only to the disposable PGlite bridge, never Supabase.
    reset = database(
        "truncate public.upload_attempts, public.data_deletion_sources, "
        "public.data_deletion_jobs, public.financial_data_state, "
        "public.user_preferences, public.upload_cancellations, "
        "public.transactions, public.documents, public.workspaces, storage.objects"
    )
    assert "error" not in reset, reset
    server = SettingsSupabase(database)
    provider_calls = []

    def offline_provider():
        provider_calls.append("offline")
        return SimpleNamespace(is_configured=False)

    async def connection():
        async with local_api_connection(server) as client:
            yield client

    monkeypatch.setitem(app.dependency_overrides, get_auth_client, connection)
    for module in ("summary", "chatbot"):
        monkeypatch.setattr(f"app.ai.{module}.GroqProvider", offline_provider)
    with TestClient(app) as client:
        yield client, server, provider_calls


def workspace_views(client, workspace_id, headers=OWNER_HEADERS):
    """Visit the pages and on-demand AI actions for one selected workspace."""
    url = f"/api/workspaces/{workspace_id}"
    responses = {
        key: client.get(f"{url}{suffix}", headers=headers)
        for key, suffix in (
            ("details", ""),
            ("transactions", "/transactions"),
            ("analysis", "/analysis"),
            ("dashboard", "/dashboard"),
            ("projections", "/projections"),
        )
    }
    responses["summary"] = client.post(f"{url}/summary", headers=headers, json={})
    responses["chat"] = client.post(
        f"{url}/chat",
        headers=headers,
        json={"message": "What is my net cash flow or working capital?"},
    )
    return responses


def decoded(response):
    assert response.status_code == 200, response.text
    return simplejson.loads(response.content, use_decimal=True)


def assert_not_found(responses):
    for response in responses.values():
        assert response.status_code == 404, response.text
        assert response.json()["detail"]["code"] == "workspace_not_found"


@pytest.mark.parametrize("document_type", ["bank_statement", "balance_sheet"])
@pytest.mark.parametrize("kind,layout", [("csv", "a"), ("xlsx", "b")])
def test_uploaded_workspace_has_consistent_views_and_source_currency(
    workflow_client, document_type, kind, layout
):
    client, server, _ = workflow_client
    content = layout_bytes(layout, kind, document_type=document_type)
    uploaded = statement_upload(
        client,
        content,
        kind,
        user_type="business" if document_type == "balance_sheet" else "personal",
        document_type=document_type,
    )
    assert uploaded.status_code == 201, uploaded.text
    receipt = uploaded.json()
    workspace_id = receipt["workspace"]["id"]
    document_id = receipt["document"]["id"]
    library = decoded(client.get("/api/workspaces", headers=OWNER_HEADERS))
    assert [item["id"] for item in library["items"]] == [workspace_id]
    before = financial_snapshot(server, workspace_id)
    sources = deepcopy(server.files)

    views = workspace_views(client, workspace_id)
    details = decoded(views["details"])
    assert details["workspace"]["id"] == workspace_id
    assert details["documents"][0]["id"] == document_id
    analysis = decoded(views["analysis"])
    dashboard = decoded(views["dashboard"])
    assert dashboard["document_id"] == document_id
    assert analysis["reliability"] == dashboard["analysis"]["reliability"] == "valid"
    metrics = {item["key"]: item for item in analysis["metrics"]}
    dashboard_metrics = {item["key"]: item for item in dashboard["analysis"]["metrics"]}
    assert all(dashboard_metrics[key] == value for key, value in metrics.items())

    if document_type == "bank_statement":
        transactions = decoded(views["transactions"])
        expected = Decimal(2500 if layout == "a" else 11000)
        credit = sum(row["credit"] for row in transactions["items"])
        debit = sum(row["debit"] for row in transactions["items"])
        assert credit - debit == metrics["net_cash_flow"]["value"] == expected
        assert all(row["document_id"] == document_id for row in transactions["items"])
        metric_key = "net_cash_flow"
    else:
        assert views["transactions"].status_code == 409
        assert (
            views["transactions"].json()["detail"]["code"]
            == "unsupported_document_type"
        )
        expected = Decimal(7_000_000 if layout == "a" else 400_000_000)
        assert metrics["working_capital"]["value"] == expected
        metric_key = "working_capital"

    assert views["projections"].status_code == 409
    assert views["projections"].json()["detail"]["code"] == (
        "insufficient_history"
        if document_type == "bank_statement"
        else "unsupported_document_type"
    )

    currency = analysis["currency"]
    assert currency == dashboard["metadata"]["currency"]
    for action in ("summary", "chat"):
        answer = decoded(views[action])
        assert f"{currency} {expected}" in answer["text"]
        assert answer["disclaimer"] == "This is not financial advice."
        assert any(metric_key in identifier for identifier in answer["calculation_ids"])
        assert answer["source_refs"]
        assert all(ref["document_id"] == document_id for ref in answer["source_refs"])
        assert all(ref["source_rows"] for ref in answer["source_refs"])

    changed = client.patch(
        "/api/me/preferences",
        headers=OWNER_HEADERS,
        json={"default_currency": "EUR", "theme": "dark"},
    )
    assert changed.status_code == 200, changed.text
    repeated = workspace_views(client, workspace_id)
    for key, response in views.items():
        assert repeated[key].content == response.content
    assert financial_snapshot(server, workspace_id) == before
    assert server.files == sources and content in sources.values()


@pytest.mark.parametrize("document_type", ["bank_statement", "balance_sheet"])
def test_account_deletion_revokes_all_old_views_without_touching_other_user(
    workflow_client, document_type
):
    client, server, provider_calls = workflow_client
    receipts = []
    for token, layout in (("token-a", "a"), ("token-b", "b")):
        response = statement_upload(
            client,
            layout_bytes(layout, "csv", document_type=document_type),
            token=token,
            user_type="business",
            document_type=document_type,
        )
        assert response.status_code == 201, response.text
        receipts.append(response.json())
    owner_id, other_id = [row["workspace"]["id"] for row in receipts]
    other_views = workspace_views(client, other_id, OTHER_HEADERS)
    assert decoded(other_views["dashboard"])["workspace_id"] == other_id
    files_before = deepcopy(server.files)
    provider_count = len(provider_calls)

    foreign = workspace_views(client, owner_id, OTHER_HEADERS)
    missing = workspace_views(client, uuid4(), OTHER_HEADERS)
    assert_not_found(foreign)
    assert_not_found(missing)
    assert all(foreign[key].json() == missing[key].json() for key in foreign)
    assert len(provider_calls) == provider_count

    preferences = decoded(client.get("/api/me/preferences", headers=OWNER_HEADERS))
    operation_headers = OWNER_HEADERS | {"Idempotency-Key": str(uuid4())}
    for _ in range(2):
        response = client.delete("/api/me/data", headers=operation_headers)
        assert response.status_code == 200, response.text
    assert_not_found(workspace_views(client, owner_id))
    assert len(provider_calls) == provider_count
    assert decoded(client.get("/api/workspaces", headers=OWNER_HEADERS))["total"] == 0
    assert (
        decoded(client.get("/api/upload-attempts", headers=OWNER_HEADERS))["total"] == 0
    )
    assert (
        decoded(client.get("/api/me/preferences", headers=OWNER_HEADERS)) == preferences
    )
    assert client.get("/api/me", headers=OWNER_HEADERS).status_code == 200

    remaining = workspace_views(client, other_id, OTHER_HEADERS)
    assert all(
        remaining[key].content == response.content
        for key, response in other_views.items()
    )
    other_document = receipts[1]["document"]["id"]
    assert server.files == {
        path: content
        for path, content in files_before.items()
        if other_document in path
    }

    # A new upload must use the new deletion generation; the old key cannot remove it.
    fresh = statement_upload(
        client,
        layout_bytes("a", "csv", document_type=document_type),
        user_type="business",
        document_type=document_type,
    )
    assert fresh.status_code == 201, fresh.text
    fresh_id = fresh.json()["workspace"]["id"]
    assert fresh_id != owner_id
    conflict = client.delete("/api/me/data", headers=operation_headers)
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["detail"]["code"] == "deletion_request_outdated"
    assert decoded(
        client.get(f"/api/workspaces/{fresh_id}/dashboard", headers=OWNER_HEADERS)
    )


@pytest.mark.parametrize("document_type", ["bank_statement", "balance_sheet"])
def test_pending_cleanup_cannot_be_read_as_a_completed_workspace(
    workflow_client, document_type
):
    client, server, provider_calls = workflow_client
    server.reject_save = server.reject_delete = True
    uploaded = statement_upload(
        client,
        layout_bytes("a", "csv", document_type=document_type),
        user_type="business",
        document_type=document_type,
    )
    assert uploaded.status_code == 503, uploaded.text
    attempt_id = uploaded.json()["detail"]["attempt_id"]
    attempt = decoded(
        client.get(f"/api/upload-attempts/{attempt_id}", headers=OWNER_HEADERS)
    )
    assert attempt["status"] == "pending"
    workspace_id = attempt["workspace_id"]
    before = financial_snapshot(server, workspace_id)
    sources = deepcopy(server.files)
    views = workspace_views(client, workspace_id)
    for name in ("analysis", "dashboard", "projections", "summary", "chat"):
        assert views[name].status_code == 409, views[name].text
        assert views[name].json()["detail"]["code"] == "document_not_ready"
    assert not provider_calls
    assert (
        financial_snapshot(server, workspace_id) == before and server.files == sources
    )

    server.reject_delete = False
    recovery = f"/api/upload-attempts/{attempt_id}/recover"
    for _ in range(2):
        response = client.post(recovery, headers=OWNER_HEADERS, json={})
        assert response.status_code == 200, response.text
        assert response.json()["status"] == "cleaned"
    assert_not_found(workspace_views(client, workspace_id))
    assert not provider_calls and not server.files


@pytest.mark.parametrize("document_type", ["bank_statement", "balance_sheet"])
def test_incomplete_metadata_keeps_the_dashboard_but_blocks_both_ai_actions(
    workflow_client, document_type
):
    client, server, provider_calls = workflow_client
    content = layout_bytes("a", "csv", document_type=document_type)
    metadata = (
        b"Currency: INR,"
        if document_type == "bank_statement"
        else b"Currency: INR,Scale: Lakhs"
    )
    assert metadata in content
    uploaded = statement_upload(
        client,
        content.replace(metadata, b"", 1),
        user_type="business",
        document_type=document_type,
    )
    assert uploaded.status_code == 201, uploaded.text
    workspace_id = uploaded.json()["workspace"]["id"]
    before = financial_snapshot(server, workspace_id)
    views = workspace_views(client, workspace_id)
    assert decoded(views["analysis"])["reliability"] == "insufficient_data"
    assert decoded(views["dashboard"])["analysis"]["reliability"] == "insufficient_data"
    for name in ("summary", "chat"):
        assert views[name].status_code == 409, views[name].text
        assert views[name].json()["detail"]["code"] == "analysis_not_ready"
    assert not provider_calls
    assert financial_snapshot(server, workspace_id) == before


@pytest.mark.parametrize("kind", ["csv", "xlsx"])
def test_projection_workflow_survives_preferences_then_revokes_deleted_ids(
    workflow_client, kind
):
    client, server, provider_calls = workflow_client
    content = PROJECTION_CSV_PATH.read_bytes()
    if kind == "xlsx":
        content = csv_to_xlsx_bytes(content)
    uploaded = statement_upload(client, content, kind=kind)
    assert uploaded.status_code == 201, uploaded.text
    workspace_id = uploaded.json()["workspace"]["id"]
    document_id = uploaded.json()["document"]["id"]
    before = financial_snapshot(server, workspace_id)
    sources = deepcopy(server.files)
    views = workspace_views(client, workspace_id)
    projections = decoded(views["projections"])
    assert [point["expected_balance"] for point in projections["points"]] == [
        Decimal("6000.00"),
        Decimal("3000.00"),
        Decimal("0.00"),
    ]
    assert projections["runway"]["value"] == Decimal("3.00")
    assert projections["document_id"] == document_id
    assert projections["currency"] == decoded(views["analysis"])["currency"] == "INR"
    dashboard = decoded(views["dashboard"])
    net = next(
        item
        for item in dashboard["analysis"]["metrics"]
        if item["key"] == "net_cash_flow"
    )
    assert net["value"] == Decimal("-9000")
    assert "INR -9000" in decoded(views["chat"])["text"]
    assert "INR -9000" in decoded(views["summary"])["text"]
    assert all(ref["document_id"] == document_id for ref in projections["source_refs"])
    assert projections["source_refs"][0]["sheet_name"] == (
        "Synthetic account" if kind == "xlsx" else None
    )

    changed = client.patch(
        "/api/me/preferences", headers=OWNER_HEADERS, json={"default_currency": "EUR"}
    )
    assert changed.status_code == 200, changed.text
    repeated = workspace_views(client, workspace_id)
    assert all(
        repeated[key].content == response.content for key, response in views.items()
    )
    assert financial_snapshot(server, workspace_id) == before
    assert server.files == sources

    provider_count = len(provider_calls)
    foreign = workspace_views(client, workspace_id, OTHER_HEADERS)
    missing = workspace_views(client, uuid4(), OTHER_HEADERS)
    assert_not_found(foreign)
    assert_not_found(missing)
    assert all(foreign[key].json() == missing[key].json() for key in foreign)
    assert len(provider_calls) == provider_count

    removed = client.delete(
        "/api/me/data", headers=OWNER_HEADERS | {"Idempotency-Key": str(uuid4())}
    )
    assert removed.status_code == 200, removed.text
    assert_not_found(workspace_views(client, workspace_id))
    assert len(provider_calls) == provider_count
    assert not server.files
