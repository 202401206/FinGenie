"""Regenerate frontend AI V2 fixtures using the API and synthetic document contexts."""

import json
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import simplejson
from pytest import MonkeyPatch

from tests.api.test_ai_v2_routes import (
    BALANCE_SHEET_WS,
    BANK_WS,
    NONEXISTENT_WS,
    document,
    parse_events,
    synthetic_v2_client,
)

OUTPUT = Path(__file__).resolve().parents[2] / "contracts/examples/ai-v2"
PARTIAL = "20000000-0000-4000-8000-000000000019"
UNRECONCILED = "20000000-0000-4000-8000-000000000020"


class FixtureClock(datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 4, 1, tzinfo=tz)


def full_statement():
    row = document()
    data = row["parsed_json"]
    data.update(period_end="2026-03-31", unmapped=[], transactions=[])
    data["source_locations"]["closing_balance"]["source_row"] = 29
    balance = data["opening_balance"]
    for month in ("01", "02", "03"):
        for day, label, debit, credit in [
            ("05", "Synthetic deposit", 0, 500),
            ("10", "Synthetic streaming subscription", 600, 0),
            ("15", "Synthetic groceries", 50, 0),
            ("15", "Synthetic groceries", 50, 0),
            ("20", "Synthetic supermarket", 100, 0),
        ]:
            balance += credit - debit
            data["transactions"].append(
                {
                    "date": f"2026-{month}-{day}",
                    "description": label,
                    "debit": debit,
                    "credit": credit,
                    "balance": balance,
                    "source_row": 6 + len(data["transactions"]),
                }
            )
    data["closing_balance"] = balance
    return row


def write(filename, data):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / filename).write_text(
        simplejson.dumps(data, use_decimal=True, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def make_fixtures():
    unreconciled = document("balance_sheet")
    unreconciled["parsed_json"]["assets"]["total"] += 1
    contexts = {
        BANK_WS: ("bank_statement", full_statement()),
        BALANCE_SHEET_WS: ("balance_sheet", document("balance_sheet")),
        PARTIAL: ("bank_statement", document()),
        UNRECONCILED: ("balance_sheet", unreconciled),
    }

    def summary(name, workspace_id):
        with (
            MonkeyPatch.context() as monkeypatch,
            synthetic_v2_client(monkeypatch, contexts) as client,
        ):
            response = client.post(f"/api/workspaces/{workspace_id}/summary/v2")
        response.raise_for_status()
        write(
            f"summary-{name}.json", simplejson.loads(response.content, use_decimal=True)
        )

    def chat(message, history=(), *, stream=False):
        req = {"message": message, "history": list(history)}
        suffix = "/stream" if stream else ""
        with (
            MonkeyPatch.context() as monkeypatch,
            synthetic_v2_client(monkeypatch, contexts) as client,
        ):
            response = client.post(
                f"/api/workspaces/{BANK_WS}/chat/v2{suffix}", json=req
            )
        response.raise_for_status()
        payload = (
            [
                {"event": event, "data": data}
                for event, data in parse_events(response.text)
            ]
            if stream
            else simplejson.loads(response.content, use_decimal=True)
        )
        return {"request": req, "events" if stream else "response": payload}

    with patch("app.ai.summary_v2.datetime", FixtureClock):
        summary("bank", BANK_WS)
        summary("balance", BALANCE_SHEET_WS)
        summary("partial", PARTIAL)
        summary("unreconciled", UNRECONCILED)
    first = chat("Show my spending categories")
    history = [
        {"role": "user", "content": first["request"]["message"]},
        {"role": "assistant", "content": first["response"]["text"]},
    ]
    conversation = [first, chat("Why is that so high?", history)]
    write("chat-multi-turn.json", conversation)
    cases = {
        "breakdown": first,
        "debits": chat("What are my total debits?"),
        "transactions": conversation[-1],
        "flags": chat("Flag unusual or duplicate transactions"),
        "unavailable": chat("What is my credit score?"),
        "total_scenario": chat("What if I reduce spending by 20%?"),
        "category_scenario": chat("What if I reduce Food and Groceries by 12.50%?"),
        "recurring_scenario": chat("Cancel synthetic streaming"),
    }
    types = {
        b["type"] for example in cases.values() for b in example["response"]["blocks"]
    }
    assert types == {
        "text",
        "chart",
        "table",
        "metrics",
        "transactions",
        "scenario",
        "findings",
        "recommendations",
        "unavailable",
    }, types
    for key in ("total_scenario", "category_scenario", "recurring_scenario"):
        assert any(b["type"] == "scenario" for b in cases[key]["response"]["blocks"]), (
            key
        )
    write("chat-blocks.json", cases)
    write("sse-success.json", chat("Show my spending categories", stream=True))

    class InvalidClaims:
        is_configured = True

        async def generate(self, **kwargs):
            return SimpleNamespace(
                tool_calls=[],
                content="Invented debits: INR 99999999.",
                finish_reason="stop",
            )

    with patch("app.ai.chatbot_v2._default_llm", return_value=InvalidClaims()):
        error = chat("Analyze spending", stream=True)
    assert error["events"][-1]["event"] == "error"
    write("sse-error.json", error)
    with (
        MonkeyPatch.context() as monkeypatch,
        synthetic_v2_client(monkeypatch, contexts) as client,
    ):
        missing = client.post(
            f"/api/workspaces/{NONEXISTENT_WS}/chat/v2/stream",
            json={"message": "Analyze spending"},
        )
    write(
        "sse-preflight-error.json",
        {"http_status": missing.status_code, "response": json.loads(missing.content)},
    )


if __name__ == "__main__":
    make_fixtures()
