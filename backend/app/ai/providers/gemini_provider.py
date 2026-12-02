"""Gemini LLM provider adapter using Google's Interactions API (v1)."""

from __future__ import annotations

import json
import re
from typing import Any

import httpx

from app.ai.providers.groq_provider import GroqResponse, ToolCall
from app.core.config import Settings, get_settings

GEMINI_SUPPORTED_MODELS: tuple[str, ...] = (
    "gemini-4-hydrogen",
    "gemini-4-argon",
    "gemini-4-neon",
    "gemini-4-carbon",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemma-4-31b-it",
    "gemma-4-26b-a4b-it",
)

_DEPRECATED_GEMINI_RE = re.compile(r"^gemini-(?:1\.5|2\.0|2\.5)-", re.IGNORECASE)


def resolve_gemini_model(model: str | None) -> str:
    """Return a current Gemini model ID, upgrading deprecated 1.5/2.0/2.5 names."""
    cleaned = (model or "").strip()
    if not cleaned or _DEPRECATED_GEMINI_RE.match(cleaned):
        return "gemini-4-hydrogen"
    return cleaned


class GeminiError(Exception):
    """Base exception for Gemini provider errors."""


class GeminiConfigurationError(GeminiError):
    """Raised when Gemini API key is missing or blank."""


class GeminiAPIError(GeminiError):
    """Raised when Gemini Interactions API fails or returns an error status."""

    def __init__(self, status_code: int, message: str) -> None:
        self.status_code = status_code
        self.message = message
        super().__init__(f"Gemini API error ({status_code}): {message}")


def _convert_tools(tools: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Convert OpenAI-style function tool schemas to Interactions API format."""
    if not tools:
        return []
    converted: list[dict[str, Any]] = []
    for tool in tools:
        fn = tool.get("function") if tool.get("type") == "function" else tool
        if not isinstance(fn, dict) or not fn.get("name"):
            continue
        entry: dict[str, Any] = {
            "type": "function",
            "name": str(fn["name"]),
            "description": str(fn.get("description", "")),
        }
        if isinstance(fn.get("parameters"), dict):
            entry["parameters"] = fn["parameters"]
        converted.append(entry)
    return converted


def _convert_messages(
    messages: list[dict[str, Any]],
    call_signatures: dict[str, str] | None = None,
) -> tuple[str | None, list[dict[str, Any]]]:
    """Convert OpenAI-style chat messages to (system_instruction, Interactions steps)."""
    system_parts: list[str] = []
    steps: list[dict[str, Any]] = []
    call_names: dict[str, str] = {}

    for msg in messages:
        role = msg.get("role")
        content = msg.get("content") or ""

        if role == "system":
            if isinstance(content, str) and content.strip():
                system_parts.append(content.strip())
            continue

        if role == "user":
            steps.append(
                {
                    "type": "user_input",
                    "content": [{"type": "text", "text": str(content)}],
                }
            )
            continue

        if role == "assistant":
            if isinstance(content, str) and content.strip():
                steps.append(
                    {
                        "type": "model_output",
                        "content": [{"type": "text", "text": content}],
                    }
                )
            for tc in msg.get("tool_calls") or []:
                fn = tc.get("function") or {}
                call_id = str(tc.get("id") or "")
                name = str(fn.get("name") or "")
                raw_args = fn.get("arguments", {})
                if isinstance(raw_args, str):
                    try:
                        parsed_args = json.loads(raw_args) if raw_args.strip() else {}
                    except json.JSONDecodeError:
                        parsed_args = {}
                elif isinstance(raw_args, dict):
                    parsed_args = raw_args
                else:
                    parsed_args = {}
                if call_id and name:
                    call_names[call_id] = name
                if call_signatures and call_id in call_signatures:
                    steps.append(
                        {"type": "thought", "signature": call_signatures[call_id]}
                    )
                steps.append(
                    {
                        "type": "function_call",
                        "id": call_id,
                        "name": name,
                        "arguments": parsed_args,
                    }
                )
            continue

        if role == "tool":
            call_id = str(msg.get("tool_call_id") or "")
            tool_name = str(msg.get("name") or call_names.get(call_id, "tool"))
            steps.append(
                {
                    "type": "function_result",
                    "call_id": call_id,
                    "name": tool_name,
                    "result": [{"type": "text", "text": str(content)}],
                }
            )

    system_instruction = "\n\n".join(system_parts) if system_parts else None
    return system_instruction, steps


class GeminiProvider:
    """Async client for Gemini Interactions API with native tool calling."""

    def __init__(
        self,
        settings: Settings | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._client = client
        self._call_signatures: dict[str, str] = {}

    @property
    def is_configured(self) -> bool:
        """Check if Gemini API key is available."""
        if not self._settings.gemini_api_key:
            return False
        return bool(self._settings.gemini_api_key.get_secret_value().strip())

    async def generate(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        temperature: float = 0.1,
        timeout: float = 60.0,
    ) -> GroqResponse:
        """Send an interaction request to Gemini and normalize into GroqResponse."""
        if not self.is_configured:
            raise GeminiConfigurationError(
                "Gemini API key is not configured. Set FINGENIE_GEMINI_API_KEY in .env."
            )

        api_key = self._settings.gemini_api_key.get_secret_value()  # type: ignore[union-attr]
        base = self._settings.gemini_base_url.rstrip("/")
        url = f"{base}/interactions"
        model_name = resolve_gemini_model(self._settings.gemini_model)

        system_instruction, input_steps = _convert_messages(
            messages, call_signatures=self._call_signatures
        )
        payload: dict[str, Any] = {
            "model": model_name,
            "input": input_steps,
            "store": False,
            "generation_config": {"temperature": temperature},
        }
        if system_instruction:
            payload["system_instruction"] = system_instruction

        converted_tools = _convert_tools(tools)
        if converted_tools:
            payload["tools"] = converted_tools

        headers = {
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        }

        if self._client is not None:
            return await self._execute_request(
                self._client, url, headers, payload, model_name
            )

        async with httpx.AsyncClient(timeout=timeout) as client:
            return await self._execute_request(
                client, url, headers, payload, model_name
            )

    async def _execute_request(
        self,
        client: httpx.AsyncClient,
        url: str,
        headers: dict[str, str],
        payload: dict[str, Any],
        model_name: str,
    ) -> GroqResponse:
        try:
            response = await client.post(url, headers=headers, json=payload)
        except httpx.RequestError as exc:
            raise GeminiAPIError(
                status_code=503,
                message=f"Network error contacting Gemini API: {exc}",
            ) from exc

        if response.status_code != 200:
            error_detail = response.text
            try:
                err_json = response.json()
                if isinstance(err_json.get("error"), dict):
                    error_detail = err_json["error"].get("message", error_detail)
                elif isinstance(err_json.get("message"), str):
                    error_detail = err_json["message"]
            except Exception:
                pass
            raise GeminiAPIError(
                status_code=response.status_code,
                message=error_detail,
            )

        try:
            data = response.json()
        except Exception as exc:
            raise GeminiAPIError(
                status_code=502,
                message=f"Invalid JSON received from Gemini API: {exc}",
            ) from exc

        steps = data.get("steps") or data.get("outputs") or []
        if not isinstance(steps, list):
            raise GeminiAPIError(
                status_code=502,
                message="Malformed response from Gemini API: missing steps.",
            )

        tool_calls: list[ToolCall] = []
        text_parts: list[str] = []
        latest_thought_sig: str | None = None

        for step in steps:
            if not isinstance(step, dict):
                continue
            step_type = step.get("type")
            if step_type == "thought":
                sig = step.get("signature")
                if isinstance(sig, str) and sig:
                    latest_thought_sig = sig
            elif step_type == "function_call":
                call_id = str(step.get("id") or "")
                sig = (
                    step.get("thought_signature")
                    or step.get("signature")
                    or latest_thought_sig
                )
                if call_id and isinstance(sig, str) and sig:
                    self._call_signatures[call_id] = sig
                raw_args = step.get("arguments")
                args = raw_args if isinstance(raw_args, dict) else {}
                tool_calls.append(
                    ToolCall(
                        id=call_id,
                        name=str(step.get("name") or ""),
                        arguments=args,
                    )
                )
            elif step_type == "model_output":
                for item in step.get("content") or []:
                    if isinstance(item, dict) and item.get("type") == "text":
                        part = item.get("text")
                        if isinstance(part, str) and part:
                            text_parts.append(part)

        status = str(data.get("status") or "completed")
        finish_reason = (
            "tool_calls"
            if tool_calls
            else ("stop" if status in ("completed", "requires_action") else status)
        )

        return GroqResponse(
            content="\n".join(text_parts).strip() if text_parts else None,
            tool_calls=tool_calls,
            finish_reason=finish_reason,
            model=str(data.get("model") or model_name),
        )
