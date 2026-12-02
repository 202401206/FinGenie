"""AI LLM providers and provider factory."""

from __future__ import annotations

from typing import Any

from app.ai.providers.gemini_provider import (
    GEMINI_SUPPORTED_MODELS,
    GeminiAPIError,
    GeminiConfigurationError,
    GeminiError,
    GeminiProvider,
    resolve_gemini_model,
)
from app.ai.providers.groq_provider import (
    GroqAPIError,
    GroqConfigurationError,
    GroqError,
    GroqProvider,
    GroqResponse,
    ToolCall,
)
from app.core.config import Settings, get_settings

LLMProvider = GroqProvider | GeminiProvider


def get_llm_provider(settings: Settings | None = None) -> LLMProvider:
    """Select the active LLM provider based on configuration.

    - ``gemini`` -> ``GeminiProvider``
    - ``groq`` -> ``GroqProvider``
    - ``auto`` (default) -> configured Groq first, else configured Gemini, else unconfigured Groq
    """
    cfg = settings or get_settings()
    choice = (getattr(cfg, "llm_provider", "auto") or "auto").strip().lower()
    if choice == "gemini":
        return GeminiProvider(settings=cfg)
    if choice == "groq":
        return GroqProvider(settings=cfg)
    groq = GroqProvider(settings=cfg)
    if groq.is_configured:
        return groq
    gemini = GeminiProvider(settings=cfg)
    if gemini.is_configured:
        return gemini
    return groq


def is_gemini_model(model: str | None) -> bool:
    """Return True if the requested model ID targets Gemini / Gemma."""
    low = (model or "").strip().lower()
    return low.startswith("gemini-") or low.startswith("gemma-")


__all__ = [
    "GEMINI_SUPPORTED_MODELS",
    "GeminiAPIError",
    "GeminiConfigurationError",
    "GeminiError",
    "GeminiProvider",
    "GroqAPIError",
    "GroqConfigurationError",
    "GroqError",
    "GroqProvider",
    "GroqResponse",
    "LLMProvider",
    "ToolCall",
    "get_llm_provider",
    "is_gemini_model",
    "resolve_gemini_model",
]


def __getattr__(name: str) -> Any:  # pragma: no cover - defensive
    raise AttributeError(name)
