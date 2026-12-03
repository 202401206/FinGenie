"""Unit tests for GeminiProvider (Interactions API v1) and provider factory."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import httpx
import pytest

from app.ai.chatbot import chat_with_workspace
from app.ai.providers import (
    GEMINI_SUPPORTED_MODELS,
    GeminiAPIError,
    GeminiConfigurationError,
    GeminiProvider,
    GroqProvider,
    get_llm_provider,
    is_gemini_model,
    resolve_gemini_model,
)
from app.ai.tools import FINANCIAL_TOOLS
from app.core.config import Settings


def _make_settings(**overrides: Any) -> Settings:
    defaults: dict[str, Any] = {
        "groq_api_key": None,
        "gemini_api_key": "test-gemini-key",
        "gemini_model": "gemini-4-hydrogen",
        "llm_provider": "auto",
    }
    defaults.update(overrides)
    return Settings(**defaults)


def test_resolve_gemini_model_upgrades_deprecated() -> None:
    assert resolve_gemini_model("gemini-2.5-flash") == "gemini-4-hydrogen"
    assert resolve_gemini_model("gemini-2.0-flash-exp") == "gemini-4-hydrogen"
    assert resolve_gemini_model("gemini-1.5-pro") == "gemini-4-hydrogen"
    assert resolve_gemini_model("") == "gemini-4-hydrogen"
    assert resolve_gemini_model("gemini-4-argon") == "gemini-4-argon"
    assert "gemini-4-hydrogen" in GEMINI_SUPPORTED_MODELS
    assert is_gemini_model("gemini-4-neon") is True
    assert is_gemini_model("openai/gpt-oss-120b") is False


def test_provider_factory_selection() -> None:
    only_gemini = _make_settings(groq_api_key=None, gemini_api_key="gem-key")
    assert isinstance(get_llm_provider(only_gemini), GeminiProvider)

    both_auto = _make_settings(
        groq_api_key="groq-key", gemini_api_key="gem-key", llm_provider="auto"
    )
    assert isinstance(get_llm_provider(both_auto), GroqProvider)

    both_prefer_gemini = _make_settings(
        groq_api_key="groq-key", gemini_api_key="gem-key", llm_provider="gemini"
    )
    assert isinstance(get_llm_provider(both_prefer_gemini), GeminiProvider)

    neither = _make_settings(groq_api_key=None, gemini_api_key=None)
    p = get_llm_provider(neither)
    assert isinstance(p, GroqProvider)
    assert p.is_configured is False


def test_gemini_provider_missing_key_raises() -> None:
    provider = GeminiProvider(settings=_make_settings(gemini_api_key=None))
    assert provider.is_configured is False
    with pytest.raises(GeminiConfigurationError):
        asyncio.run(provider.generate([{"role": "user", "content": "Hi"}]))


def test_gemini_provider_tool_call_and_result_roundtrip() -> None:
    captured_payloads: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("x-goog-api-key") == "test-gemini-key"
        assert request.url.path.endswith("/v1/interactions")
        body = json.loads(request.content.decode("utf-8"))
        captured_payloads.append(body)

        if len(captured_payloads) == 1:
            return httpx.Response(
                200,
                json={
                    "id": "int-1",
                    "model": "gemini-4-hydrogen",
                    "status": "requires_action",
                    "steps": [
                        {
                            "type": "function_call",
                            "id": "call-1",
                            "name": "bank_net_cash_flow",
                            "arguments": {},
                        }
                    ],
                },
            )
        return httpx.Response(
            200,
            json={
                "id": "int-2",
                "model": "gemini-4-hydrogen",
                "status": "completed",
                "steps": [
                    {
                        "type": "model_output",
                        "content": [
                            {
                                "type": "text",
                                "text": "Your net cash flow is INR 80000.00.",
                            }
                        ],
                    }
                ],
            },
        )

    async def run() -> tuple[Any, Any]:
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as client:
            provider = GeminiProvider(settings=_make_settings(), client=client)
            r1 = await provider.generate(
                messages=[
                    {"role": "system", "content": "Be exact."},
                    {"role": "user", "content": "What is my net cash flow?"},
                ],
                tools=FINANCIAL_TOOLS[:2],
            )
            r2 = await provider.generate(
                messages=[
                    {"role": "system", "content": "Be exact."},
                    {"role": "user", "content": "What is my net cash flow?"},
                    {
                        "role": "assistant",
                        "content": "",
                        "tool_calls": [
                            {
                                "id": "call-1",
                                "type": "function",
                                "function": {
                                    "name": "bank_net_cash_flow",
                                    "arguments": "{}",
                                },
                            }
                        ],
                    },
                    {
                        "role": "tool",
                        "tool_call_id": "call-1",
                        "content": json.dumps({"value": "80000.00", "unit": "INR"}),
                    },
                ],
                tools=FINANCIAL_TOOLS[:2],
            )
            return r1, r2

    r1, r2 = asyncio.run(run())
    assert r1.finish_reason == "tool_calls"
    assert len(r1.tool_calls) == 1
    assert r1.tool_calls[0].name == "bank_net_cash_flow"
    assert r2.finish_reason == "stop"
    assert r2.content == "Your net cash flow is INR 80000.00."
    assert captured_payloads[0]["store"] is False
    assert captured_payloads[0]["system_instruction"] == "Be exact."
    assert captured_payloads[0]["tools"][0]["type"] == "function"
    assert captured_payloads[1]["input"][-1]["type"] == "function_result"
    assert captured_payloads[1]["input"][-1]["name"] == "bank_net_cash_flow"


def test_gemini_provider_api_error_raises() -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": {"message": "Invalid API key"}})

    async def run() -> None:
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as client:
            provider = GeminiProvider(settings=_make_settings(), client=client)
            await provider.generate([{"role": "user", "content": "Hi"}])

    with pytest.raises(GeminiAPIError, match="401"):
        asyncio.run(run())


def test_chat_with_workspace_using_gemini_provider() -> None:
    step = {"n": 0}

    def handler(_request: httpx.Request) -> httpx.Response:
        step["n"] += 1
        if step["n"] == 1:
            return httpx.Response(
                200,
                json={
                    "status": "requires_action",
                    "steps": [
                        {
                            "type": "function_call",
                            "id": "call-net",
                            "name": "bank_net_cash_flow",
                            "arguments": {},
                        }
                    ],
                },
            )
        return httpx.Response(
            200,
            json={
                "status": "completed",
                "steps": [
                    {
                        "type": "model_output",
                        "content": [
                            {
                                "type": "text",
                                "text": "Your net cash flow is **INR 60000.00**.",
                            }
                        ],
                    }
                ],
            },
        )

    data = {
        "currency": "INR",
        "transactions": [
            {
                "date": "2026-09-01",
                "description": "SALARY",
                "credit": "80000.00",
                "debit": "0",
                "source_row": 2,
            },
            {
                "date": "2026-09-05",
                "description": "RENT",
                "credit": "0",
                "debit": "20000.00",
                "source_row": 3,
            },
        ],
    }

    async def run() -> Any:
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as client:
            provider = GeminiProvider(settings=_make_settings(), client=client)
            return await chat_with_workspace(
                "What is my net cash flow?", data, provider=provider
            )

    resp = asyncio.run(run())
    assert "60000.00" in resp.text
    assert resp.calculation_ids == ["bank.net_cash_flow.v1"]
