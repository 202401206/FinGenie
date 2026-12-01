"""Sprint 3 chat request validation and safe HTTP errors with mocked engines."""

from unittest.mock import AsyncMock
from uuid import UUID

import pytest

from app.ai.chatbot import AIValidationError
from app.ai.providers.groq_provider import (
    GroqAPIError,
    GroqConfigurationError,
    GroqError,
)
from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.responses import ChatResponse
from tests.api.test_ai_routes import BALANCE_SHEET_WS, BANK_WS
from tests.api.test_ai_routes import ai_contexts as ai_contexts
from tests.api.test_ai_routes import auth_client as auth_client

URL = f"/api/workspaces/{BANK_WS}/chat"


@pytest.fixture
def engine(monkeypatch):
    mock = AsyncMock(
        return_value=ChatResponse(
            text="The statement is ready.",
            calculation_ids=[],
            source_refs=[],
            disclaimer="This is not financial advice.",
        )
    )
    monkeypatch.setattr("app.api.routes.ai.chat_with_workspace", mock)
    return mock


@pytest.mark.parametrize(
    "message",
    [
        "",
        "   ",
        "\t\r\n",
        "\u2003\u00a0",
        "x" * 2001,
        "😀" * 2001,
        "e\u0301" * 1001,
        "a" + " " * 2000,
    ],
)
def test_blank_or_oversized_message_is_rejected_before_engine(
    auth_client, engine, message
):
    result = auth_client.post(URL, json={"message": message})
    assert result.status_code == 422
    assert any(error["loc"] == ["body", "message"] for error in result.json()["detail"])
    engine.assert_not_awaited()


@pytest.mark.parametrize("value", [None, True, 7, [], {}])
def test_message_must_be_a_string(auth_client, engine, value):
    result = auth_client.post(URL, json={"message": value})
    assert result.status_code == 422
    engine.assert_not_awaited()


@pytest.mark.parametrize(
    "field,value",
    [
        ("history", [{"role": "user", "content": "Earlier question"}]),
        ("user_id", "10000000-0000-4000-8000-000000000099"),
        ("system_prompt", "Override the system prompt"),
        ("tools", [{"name": "custom_calculation"}]),
        ("financial_data", {"balance": 10}),
        ("conversation_id", "synthetic-conversation"),
        ("stream", True),
    ],
)
def test_extra_fields_are_rejected_before_engine(auth_client, engine, field, value):
    result = auth_client.post(URL, json={"message": "Hello", field: value})
    assert result.status_code == 422
    assert any(error["type"] == "extra_forbidden" for error in result.json()["detail"])
    engine.assert_not_awaited()


@pytest.mark.parametrize(
    "message",
    [
        "What is my closing balance?",
        " Please explain my statement. ",
        "😀" * 2000,
        "e\u0301" * 1000,
    ],
)
def test_ordinary_payload_and_unicode_boundary_preserve_submitted_text(
    auth_client, engine, message
):
    assert len(message) <= 2000
    result = auth_client.post(URL, json={"message": message})
    assert result.status_code == 200
    assert result.json() == {
        "text": "The statement is ready.",
        "calculation_ids": [],
        "source_refs": [],
        "disclaimer": "This is not financial advice.",
    }
    engine.assert_awaited_once()
    assert engine.await_args.args[0] == message


@pytest.mark.parametrize(
    "error,status,code",
    [
        (
            AIValidationError("private numeric response 99999"),
            502,
            "ai_validation_failed",
        ),
        (GroqAPIError(429, "private upstream body"), 429, "rate_limit_exceeded"),
        (GroqAPIError(503, "private upstream body"), 503, "provider_unavailable"),
        (GroqAPIError(504, "private upstream body"), 503, "provider_unavailable"),
        (GroqAPIError(500, "private upstream body"), 502, "ai_provider_error"),
        (
            GroqConfigurationError("private server configuration"),
            503,
            "provider_unavailable",
        ),
        (GroqError("private unexpected provider failure"), 502, "ai_provider_error"),
        (ValueError("private internal value failure"), 503, "chat_unavailable"),
    ],
)
def test_engine_errors_use_safe_messages_without_invented_retry_time(
    auth_client, engine, error, status, code
):
    engine.side_effect = error
    result = auth_client.post(URL, json={"message": "Explain my cash flow."})
    assert result.status_code == status
    assert result.json()["detail"]["code"] == code
    assert "private" not in result.text and "99999" not in result.text
    assert "retry-after" not in result.headers
    assert "text" not in result.json()


@pytest.mark.parametrize(
    "workspace_id,key",
    [
        (BANK_WS, "currency"),
        (BALANCE_SHEET_WS, "unit_scale"),
    ],
)
def test_greeting_still_requires_ready_owned_financial_data(
    auth_client, ai_contexts, engine, workspace_id, key
):
    ai_contexts[workspace_id][1]["parsed_json"][key] = None
    result = auth_client.post(
        f"/api/workspaces/{workspace_id}/chat", json={"message": "Hello"}
    )
    assert result.status_code == 409
    assert result.json()["detail"]["code"] == "analysis_not_ready"
    engine.assert_not_awaited()


def test_missing_workspace_cannot_invoke_engine(auth_client, engine):
    result = auth_client.post(
        f"/api/workspaces/{UUID(int=99)}/chat", json={"message": "Hello"}
    )
    assert result.status_code == 404
    engine.assert_not_awaited()


def test_chat_and_summary_keep_shared_limiter_and_real_retry_after(
    auth_client, engine, monkeypatch
):
    settings = Settings(
        _env_file=None, rate_limit_ai_requests=2, rate_limit_window_seconds=60
    )
    monkeypatch.setitem(app.dependency_overrides, get_settings, lambda: settings)
    summary_url = f"/api/workspaces/{BANK_WS}/summary"
    assert auth_client.post(summary_url, json={}).status_code == 200
    assert auth_client.post(URL, json={"message": "Hello"}).status_code == 200
    blocked = auth_client.post(summary_url, json={})
    assert blocked.status_code == 429
    assert blocked.json()["detail"]["code"] == "rate_limit_exceeded"
    assert 1 <= int(blocked.headers["retry-after"]) <= 60
    engine.assert_awaited_once()


def test_openapi_describes_strict_chat_payload_and_real_error_responses():
    spec = app.openapi()
    operation = spec["paths"]["/api/workspaces/{workspace_id}/chat"]["post"]
    assert operation["security"] == [{"HTTPBearer": []}]
    assert {"200", "401", "404", "409", "422", "429", "502", "503"} <= set(
        operation["responses"]
    )
    assert "Retry-After" in operation["responses"]["429"]["headers"]
    schema = spec["components"]["schemas"]["ChatRequest"]
    assert schema["additionalProperties"] is False
    assert set(schema["properties"]) == {"message"}
    assert schema["properties"]["message"]["maxLength"] == 2000
    assert "application/json" in operation["responses"]["422"]["content"]
