"""Previously missed API failures, using the real request/dependency boundary."""

from unittest.mock import AsyncMock, patch

import httpx
import pytest

from app.api.routes.workspaces import encode_transaction_value
from tests.api.test_upload_routes import upload_client as upload_client
from tests.api.test_workspace_dashboard import dashboard_client as dashboard_client
from tests.api.test_workspace_projections import HEADERS, WORKSPACE
from tests.integration.test_persistence_recovery import database as database
from tests.integration.test_persistence_recovery import layout_bytes, statement_upload
from tests.integration.test_settings import auth
from tests.integration.test_settings import settings_client as settings_client


@pytest.mark.parametrize(
    "endpoint,status,code",
    [
        ("/rest/v1/user_preferences", 401, "unauthorized"),
        ("/rest/v1/rpc/get_upload_generation", 401, "unauthorized"),
        ("/rest/v1/rpc/get_upload_generation", 503, "upload_unavailable"),
        ("/rest/v1/rpc/list_upload_attempts", 401, "unauthorized"),
        ("/rest/v1/rpc/list_upload_attempts", 409, "state_conflict"),
    ],
)
def test_upstream_access_failures_are_safe_and_do_not_write(
    settings_client, monkeypatch, endpoint, status, code
):
    client, server = settings_client
    handle = server.handle

    def failure(request):
        if request.url.path == endpoint:
            return httpx.Response(status, text="private dependency diagnostics")
        return handle(request)

    monkeypatch.setattr(server, "handle", failure)
    if endpoint.endswith("get_upload_generation"):
        result = statement_upload(client, layout_bytes("a", "csv"))
        assert not server.files
        assert "reserve_source_upload_at_generation" not in {
            path.rsplit("/", 1)[-1] for path in server.calls
        }
    else:
        url = (
            "/api/me/preferences"
            if "user_preferences" in endpoint
            else "/api/upload-attempts"
        )
        result = client.get(url, headers=auth())
    assert result.status_code == status
    assert result.json()["detail"]["code"] == code
    assert "private" not in result.text
    if status == 401:
        assert result.headers["www-authenticate"] == "Bearer"


def test_invalid_summary_data_returns_static_error(dashboard_client):
    client, _ = dashboard_client
    with patch(
        "app.api.routes.ai.generate_summary",
        AsyncMock(side_effect=ValueError("private calculation diagnostics")),
    ):
        response = client.post(
            f"/api/workspaces/{WORKSPACE}/summary", headers=HEADERS, json={}
        )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "invalid_workspace_data"
    assert "private" not in response.text


@pytest.mark.parametrize("wrong_field", ["file", "user_type", "document_type"])
def test_multipart_field_type_confusion_stops_before_parser(upload_client, wrong_field):
    client, harness = upload_client
    fields = {"user_type": "personal", "document_type": "bank_statement"}
    files = {"file": ("synthetic.csv", harness.content, "text/csv")}
    if wrong_field == "file":
        files["file"] = (None, "synthetic-not-a-file")
    else:
        fields.pop(wrong_field)
        files[wrong_field] = ("synthetic.csv", b"wrong field type", "text/csv")
    result = client.post(
        "/api/upload",
        headers={"Authorization": "Bearer owner"},
        data=fields,
        files=files,
    )
    assert result.status_code == 422
    assert result.json()["detail"]["code"] == "invalid_upload_fields"
    assert harness.calls == []


def test_dashboard_without_any_amounts_explains_unavailable_values(dashboard_client):
    client, state = dashboard_client
    parsed = state["rows"][0]["parsed_json"]
    parsed.update(transactions=[], opening_balance=None, closing_balance=None)
    response = client.get(f"/api/workspaces/{WORKSPACE}/dashboard", headers=HEADERS)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["analysis"]["reliability"] == "insufficient_data"
    assert body["analysis"]["warnings"]
    assert body["largest_inflows"] == body["largest_outflows"] == []


def test_transaction_encoder_rejects_unsupported_objects():
    with pytest.raises(TypeError, match="Unexpected transaction value type"):
        encode_transaction_value(object())


def test_client_disconnect_stops_upload_without_parsing_or_writes(upload_client):
    import asyncio

    from starlette.requests import ClientDisconnect

    client, harness = upload_client
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/api/upload",
        "raw_path": b"/api/upload",
        "root_path": "",
        "query_string": b"",
        "headers": [
            (b"authorization", b"Bearer owner"),
            (b"content-type", b"multipart/form-data; boundary=synthetic"),
        ],
        "client": ("127.0.0.1", 1234),
        "server": ("testserver", 80),
    }

    async def receive():
        return {"type": "http.disconnect"}

    async def send(message):
        pass

    with pytest.raises(ClientDisconnect):
        asyncio.run(client.app(scope, receive, send))
    assert harness.calls == []


@pytest.mark.parametrize("wrong_field", ["file", "user_type", "document_type"])
def test_inconsistent_multipart_parser_output_fails_closed(
    upload_client, monkeypatch, wrong_field
):
    """White-box dependency fault; normal multipart limits reject these earlier."""
    from contextlib import asynccontextmanager

    from starlette.datastructures import FormData
    from starlette.requests import Request

    client, harness = upload_client
    file = harness.file()
    fields = {"file": file, "user_type": "personal", "document_type": "bank_statement"}
    fields[wrong_field] = "not-a-file" if wrong_field == "file" else file

    @asynccontextmanager
    async def invalid_form(self, **limits):
        yield FormData(fields)

    monkeypatch.setattr(Request, "form", invalid_form)
    try:
        result = client.post(
            "/api/upload",
            headers={
                "Authorization": "Bearer owner",
                "Content-Type": "multipart/form-data; boundary=synthetic",
            },
            content=b"",
        )
        assert result.status_code == 422
        assert result.json()["detail"]["code"] == "invalid_upload_fields"
        assert harness.calls == []
    finally:
        import asyncio

        asyncio.run(file.close())
