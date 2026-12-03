"""Integration tests for AI Summary V2, Chat V2, and Chat V2 SSE Streaming."""

from __future__ import annotations

import json
from collections.abc import Iterator
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.security import get_auth_client
from app.db.dependencies import get_workspace_repository
from app.db.errors import DocumentNotReady, WorkspaceNotFound
from app.db.models import WorkspaceRecord
from app.db.parsed_models import ParsedBankStatement
from app.db.parsed_read_models import ParsedBalanceSheet, ParsedDocumentContext
from app.main import app
from tests.db.test_parsed_document_reads import DOCUMENT, OWNER, document, workspace

BANK_WS = "20000000-0000-4000-8000-000000000017"
BALANCE_SHEET_WS = "20000000-0000-4000-8000-000000000018"
NONEXISTENT_WS = "00000000-0000-4000-8000-000000000099"


@pytest.fixture
def ai_v2_contexts():
    return {
        BANK_WS: ("bank_statement", document()),
        BALANCE_SHEET_WS: ("balance_sheet", document("balance_sheet")),
    }


@pytest.fixture
def auth_client(monkeypatch, ai_v2_contexts) -> Iterator[TestClient]:
    async def synthetic_auth():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(
                lambda request: httpx.Response(200, json={"id": str(OWNER)})
            ),
        ) as client:
            yield client

    async def read(workspace_id: UUID) -> ParsedDocumentContext:
        entry = ai_v2_contexts.get(str(workspace_id))
        if entry is None:
            raise WorkspaceNotFound()
        kind, row = entry
        if row["status"] != "parsed":
            raise DocumentNotReady()
        model = ParsedBankStatement if kind == "bank_statement" else ParsedBalanceSheet
        return ParsedDocumentContext(
            workspace=WorkspaceRecord.model_validate(
                workspace(kind) | {"id": workspace_id}
            ),
            document_id=DOCUMENT,
            parsed_json=model.model_validate(row["parsed_json"]),
        )

    monkeypatch.setitem(app.dependency_overrides, get_auth_client, synthetic_auth)
    monkeypatch.setitem(
        app.dependency_overrides,
        get_workspace_repository,
        lambda: SimpleNamespace(get_parsed_document=read),
    )
    for module in ("summary", "chatbot", "chatbot_v2"):
        monkeypatch.setattr(
            f"app.ai.{module}.GroqProvider",
            lambda: SimpleNamespace(is_configured=False),
        )
        monkeypatch.setattr(
            f"app.ai.{module}.GeminiProvider",
            lambda settings=None: SimpleNamespace(is_configured=False),
        )
    with TestClient(app) as client:
        client.headers["Authorization"] = "Bearer synthetic-ai-v2-test"
        yield client


def test_v2_endpoints_require_auth() -> None:
    with TestClient(app) as client:
        assert client.post(f"/api/workspaces/{BANK_WS}/summary/v2").status_code == 401
        assert (
            client.post(
                f"/api/workspaces/{BANK_WS}/chat/v2",
                json={"message": "Show spending"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                f"/api/workspaces/{BANK_WS}/chat/v2/stream",
                json={"message": "Show spending"},
            ).status_code
            == 401
        )


def test_v2_missing_workspace_returns_404(auth_client: TestClient) -> None:
    assert (
        auth_client.post(f"/api/workspaces/{NONEXISTENT_WS}/summary/v2").status_code
        == 404
    )
    assert (
        auth_client.post(
            f"/api/workspaces/{NONEXISTENT_WS}/chat/v2",
            json={"message": "Show spending"},
        ).status_code
        == 404
    )


def test_summary_v2_bank_statement_structured_sections(auth_client: TestClient) -> None:
    resp = auth_client.post(f"/api/workspaces/{BANK_WS}/summary/v2")
    assert resp.status_code == 200
    body = resp.json()

    assert body["version"] == "2.0"
    assert body["document_type"] == "bank_statement"
    assert body["currency"] == "INR"
    assert body["executive_assessment"]["headline"]
    assert body["executive_assessment"]["narrative"]
    assert body["executive_assessment"]["overall_health"] in {
        "strong",
        "stable",
        "caution",
        "critical",
        "unreliable",
    }

    metric_ids = {m["id"] for m in body["metrics"]}
    assert {
        "total_credit",
        "total_debit",
        "net_cash_flow",
        "closing_balance",
    } <= metric_ids

    sections = body["sections"]
    assert set(sections.keys()) == {
        "cash_flow_trends",
        "spending_analysis",
        "recurring_payments",
        "anomalies_and_duplicates",
        "projections_and_runway",
    }
    assert sections["spending_analysis"]["charts"][0]["chart_type"] == "donut"
    assert sections["spending_analysis"]["tables"][0]["id"] == "merchant_concentration"
    assert body["calculation_ids"]
    assert body["disclaimer"] == "This is not financial advice."


def test_summary_v2_balance_sheet_structured_sections(auth_client: TestClient) -> None:
    resp = auth_client.post(f"/api/workspaces/{BALANCE_SHEET_WS}/summary/v2")
    assert resp.status_code == 200
    body = resp.json()

    assert body["version"] == "2.0"
    assert body["document_type"] == "balance_sheet"
    assert body["executive_assessment"]["overall_health"] in {
        "strong",
        "stable",
        "caution",
    }

    metric_ids = {m["id"] for m in body["metrics"]}
    assert {
        "working_capital",
        "current_ratio",
        "debt_to_equity",
        "balance_difference",
    } <= metric_ids

    sections = body["sections"]
    assert set(sections.keys()) == {
        "position_and_reconciliation",
        "asset_liability_composition",
        "liquidity_and_leverage",
    }
    assert sections["asset_liability_composition"]["charts"][0]["chart_type"] == "bar"
    assert body["findings"]
    assert body["recommendations"]


def test_chat_v2_history_and_scenario_blocks(auth_client: TestClient) -> None:
    # 1. Initial spending question -> chart + table
    r1 = auth_client.post(
        f"/api/workspaces/{BANK_WS}/chat/v2",
        json={"message": "Show my spending categories"},
    )
    assert r1.status_code == 200
    b1 = r1.json()
    assert b1["version"] == "2.0"
    block_types_1 = {blk["type"] for blk in b1["blocks"]}
    assert {"text", "chart", "table"} <= block_types_1
    assert b1["suggestions"]

    # 2. Follow-up with history -> resolves context and returns transactions
    r2 = auth_client.post(
        f"/api/workspaces/{BANK_WS}/chat/v2",
        json={
            "message": "Why is that so high?",
            "history": [
                {"role": "user", "content": "Show my spending categories"},
                {"role": "assistant", "content": b1["text"]},
            ],
        },
    )
    assert r2.status_code == 200
    b2 = r2.json()
    assert any(blk["type"] == "transactions" for blk in b2["blocks"])

    # 3. Interactive scenario analysis
    r3 = auth_client.post(
        f"/api/workspaces/{BANK_WS}/chat/v2",
        json={"message": "What if I reduce spending by 20%?"},
    )
    assert r3.status_code == 200
    b3 = r3.json()
    scenario_blocks = [blk for blk in b3["blocks"] if blk["type"] == "scenario"]
    assert len(scenario_blocks) == 1
    sc = scenario_blocks[0]
    assert sc["verified_inputs"]
    assert sc["parameters"]
    assert sc["formulas"]
    assert sc["results"]


def test_chat_v2_adaptive_greeting_and_unavailable(auth_client: TestClient) -> None:
    greet = auth_client.post(
        f"/api/workspaces/{BANK_WS}/chat/v2",
        json={"message": "hi"},
    )
    assert greet.status_code == 200
    assert [b["type"] for b in greet.json()["blocks"]] == ["text"]

    unavail = auth_client.post(
        f"/api/workspaces/{BANK_WS}/chat/v2",
        json={"message": "What is my credit score?"},
    )
    assert unavail.status_code == 200
    assert any(b["type"] == "unavailable" for b in unavail.json()["blocks"])


def test_chat_v2_stream_emits_processing_events_and_done(
    auth_client: TestClient,
) -> None:
    with auth_client.stream(
        "POST",
        f"/api/workspaces/{BANK_WS}/chat/v2/stream",
        json={"message": "Show my spending categories"},
    ) as resp:
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/event-stream")
        raw = "".join(resp.iter_text())

    events = []
    for frame in raw.strip().split("\n\n"):
        lines = frame.splitlines()
        ev = next(
            line.removeprefix("event: ") for line in lines if line.startswith("event: ")
        )
        data = json.loads(
            next(
                line.removeprefix("data: ")
                for line in lines
                if line.startswith("data: ")
            )
        )
        events.append((ev, data))

    event_names = [e[0] for e in events]
    assert "status" in event_names
    assert "tool_start" in event_names
    assert "tool_result" in event_names
    assert "verifying" in event_names
    assert event_names[-1] == "done"
    done_payload = events[-1][1]
    assert done_payload["version"] == "2.0"
    assert done_payload["blocks"]


def test_summary_v2_enforces_number_guard_on_llm_output(
    auth_client: TestClient,
) -> None:
    class BadLLM:
        is_configured = True

        async def generate(self, **kwargs):
            return SimpleNamespace(
                content="Total credits were INR 999999999.00.", tool_calls=[]
            )

    with patch("app.ai.summary_v2._default_provider", return_value=BadLLM()):
        resp = auth_client.post(f"/api/workspaces/{BANK_WS}/summary/v2")
    assert resp.status_code == 502
    assert resp.json()["detail"]["code"] == "ai_validation_failed"


def test_v1_endpoints_remain_backward_compatible(auth_client: TestClient) -> None:
    s1 = auth_client.post(f"/api/workspaces/{BANK_WS}/summary")
    assert s1.status_code == 200
    assert set(s1.json().keys()) == {
        "text",
        "calculation_ids",
        "source_refs",
        "disclaimer",
    }

    c1 = auth_client.post(
        f"/api/workspaces/{BANK_WS}/chat",
        json={"message": "What is my net cash flow?"},
    )
    assert c1.status_code == 200
    assert set(c1.json().keys()) == {
        "text",
        "calculation_ids",
        "source_refs",
        "disclaimer",
    }
