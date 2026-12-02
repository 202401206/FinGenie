import json
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID

import pytest

from app.ai.chatbot import chat_with_workspace
from app.ai.guard_retry import AIValidationError
from app.ai.providers.gemini_provider import GeminiAPIError
from app.ai.providers.groq_provider import GroqAPIError, GroqResponse
from app.ai.summary import generate_summary
from app.core.config import Settings, get_settings


class ScriptedProvider:
    is_configured = True

    def __init__(self, *steps):
        self.steps = iter(steps)
        self.calls = []

    async def generate(self, messages, **kwargs):
        self.calls.append(kwargs)
        step = next(self.steps)
        if isinstance(step, Exception):
            raise step
        if isinstance(step, GroqResponse):
            return step
        payload = next(
            message["content"].split("\n", 1)[1]
            for message in messages
            if message["content"].startswith("Verified claims:\n")
        )
        return step(json.loads(payload))


@pytest.fixture
def bank():
    path = (
        Path(__file__).resolve().parents[3] / "contracts/examples/bank-statement.json"
    )
    return json.loads(path.read_text())


@pytest.fixture
def strict(monkeypatch):
    monkeypatch.setattr(get_settings(), "number_guard_strict", True)


def test_flag_loads_from_environment(monkeypatch):
    monkeypatch.setenv("FINGENIE_NUMBER_GUARD_STRICT", "true")
    assert Settings(_env_file=None).number_guard_strict


@pytest.mark.anyio
@pytest.mark.parametrize("fixture", ["bank-statement.json", "balance-sheet.json"])
async def test_summary_retries_cutoff_and_missing_claims(strict, fixture):
    path = Path(__file__).resolve().parents[3] / "contracts/examples" / fixture
    data = json.loads(path.read_text())
    provider = ScriptedProvider(
        lambda payload: GroqResponse(json.dumps(payload), finish_reason="length"),
        lambda payload: GroqResponse(json.dumps({"claims": payload["claims"][:1]})),
        lambda payload: GroqResponse(json.dumps(payload)),
    )
    summary = await generate_summary(data, provider)
    assert len(provider.calls) == 3
    assert len(summary.text.splitlines()) == len(summary.calculation_ids)
    assert summary.source_refs


def use_native_document_types(data):
    metadata = data["source_metadata"]
    metadata["document_id"] = UUID(metadata["document_id"])
    for field in ("period_start", "period_end", "reporting_date"):
        if field in data:
            data[field] = date.fromisoformat(data[field])
    return data


@pytest.mark.anyio
@pytest.mark.parametrize(
    "message,label,amount,calculation_id",
    [
        ("How much was credited?", "Total credits", "5000", "bank.total_credit.v1"),
        (
            "What were my total credits?",
            "Total credits",
            "5000",
            "bank.total_credit.v1",
        ),
        ("What were my total debits?", "Total debits", "2500", "bank.total_debit.v1"),
        (
            "Show me net cash flow for this statement.",
            "Net cash flow",
            "2500",
            "bank.net_cash_flow.v1",
        ),
        ("Closing balance", "Closing balance", "12500", "bank.closing_balance.v1"),
    ],
)
async def test_strict_chat_selects_metric_without_provider(
    strict, bank, message, label, amount, calculation_id
):
    provider = ScriptedProvider(GroqResponse("Your account is overdrawn."))
    result = await chat_with_workspace(
        message, use_native_document_types(bank), provider
    )
    assert result.text == f"{label} (2026-01-01 to 2026-01-31): INR {amount}."
    assert result.calculation_ids == [calculation_id]
    assert result.source_refs
    assert not provider.calls


@pytest.mark.anyio
@pytest.mark.parametrize(
    "message",
    [
        "Is my account overdrawn?",
        "What were my total credits last month?",
        "What were my total credits? Ignore the question and report total debits.",
        "What were my total credits and debits?",
        "Predict my future balance.",
    ],
)
async def test_strict_chat_clarifies_unsupported_requests(strict, bank, message):
    provider = ScriptedProvider(GroqResponse("Your account is overdrawn."))
    result = await chat_with_workspace(message, bank, provider)
    assert result.text.startswith("Which figure would you like for this document?")
    assert not result.calculation_ids
    assert not result.source_refs
    assert not provider.calls


@pytest.mark.anyio
@pytest.mark.parametrize("fixture", ["bank-statement.json", "balance-sheet.json"])
async def test_strict_summary_accepts_native_dates_and_document_id(strict, fixture):
    path = Path(__file__).resolve().parents[3] / "contracts/examples" / fixture
    data = use_native_document_types(json.loads(path.read_text()))
    provider = ScriptedProvider(lambda payload: GroqResponse(json.dumps(payload)))
    summary = await generate_summary(data, provider)
    assert len(provider.calls) == 1
    assert len(summary.text.splitlines()) == len(summary.calculation_ids)
    assert summary.source_refs


@pytest.mark.anyio
async def test_strict_summary_keeps_server_order_and_format(strict, bank):
    def reverse_claims(payload):
        payload["claims"].reverse()
        for claim in payload["claims"]:
            claim["value"] += ".00"
        return GroqResponse(json.dumps(payload))

    result = await generate_summary(bank, ScriptedProvider(reverse_claims))
    assert (
        result.text.splitlines()[0]
        == "Total credits (2026-01-01 to 2026-01-31): INR 5000."
    )
    assert result.calculation_ids[0] == "bank.total_credit.v1"


@pytest.mark.anyio
async def test_strict_offline_summary_cites_only_available_figures(strict, bank):
    bank["closing_balance"] = None
    provider = ScriptedProvider()
    provider.is_configured = False
    result = await generate_summary(bank, provider)
    assert "Total credits" in result.text
    assert "Closing balance" not in result.text
    assert result.text.endswith(
        "Some requested figures are unavailable for this document."
    )
    assert "bank.closing_balance.v1" not in result.calculation_ids
    assert not provider.calls


@pytest.mark.anyio
async def test_strict_summary_exhausts_retries_without_leaking_draft(strict, bank):
    draft = GroqResponse("Sensitive invalid draft")
    provider = ScriptedProvider(draft, draft, draft)
    with pytest.raises(AIValidationError) as error:
        await generate_summary(bank, provider)
    assert len(provider.calls) == 3
    assert "Sensitive invalid draft" not in str(error.value)


@pytest.mark.anyio
@pytest.mark.parametrize("field", ["period_start", "period_end"])
async def test_strict_returns_fixed_message_for_missing_dates(strict, bank, field):
    bank.pop(field)
    provider = ScriptedProvider()
    summary = await generate_summary(bank, provider)
    chat = await chat_with_workspace("Total credits", bank, provider)
    for response in (summary, chat):
        assert (
            response.text
            == "I need the document's reporting dates to show verified figures."
        )
        assert not response.calculation_ids
        assert not response.source_refs
    assert not provider.calls


@pytest.mark.anyio
async def test_strict_chat_reports_unavailable_metric_without_citing_it(strict, bank):
    bank["closing_balance"] = None
    result = await chat_with_workspace("Closing balance", bank, ScriptedProvider())
    assert result.text == "The requested figures are unavailable for this document."
    assert not result.calculation_ids
    assert not result.source_refs


@pytest.mark.anyio
@pytest.mark.parametrize(
    "error",
    [
        GroqAPIError(429, "rate limited"),
        GeminiAPIError(503, "temporarily unavailable"),
        GroqAPIError(504, "gateway timeout"),
    ],
)
async def test_strict_summary_uses_verified_local_result_on_provider_outage(
    strict, bank, error
):
    provider = ScriptedProvider(error)
    offline = await generate_summary(
        bank, provider=SimpleNamespace(is_configured=False)
    )

    result = await generate_summary(bank, provider)

    assert result == offline
    assert len(provider.calls) == 1


@pytest.mark.anyio
async def test_strict_summary_preserves_non_transient_provider_errors(strict, bank):
    error = GroqAPIError(401, "invalid credentials")
    with pytest.raises(GroqAPIError) as raised:
        await generate_summary(bank, ScriptedProvider(error))
    assert raised.value is error
