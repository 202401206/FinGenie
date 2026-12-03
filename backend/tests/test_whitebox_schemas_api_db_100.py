"""White-box unit tests targeting 100% statement and branch coverage across schemas, security, AI routes, and DB repositories."""

from __future__ import annotations

import asyncio
from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import HTTPException
from pydantic import SecretStr, TypeAdapter, ValidationError

from app.ai.chatbot import AIValidationError
from app.ai.providers.gemini_provider import GeminiAPIError, GeminiConfigurationError
from app.api.routes.ai import _ChatEventStream
from app.core.config import Settings
from app.core.security import get_auth_client
from app.db.errors import (
    DatabaseUnauthorized,
    DatabaseUnavailable,
    UnsupportedDocumentType,
)
from app.db.parsed_models import ParsedBankStatement
from app.db.repositories.parsed_documents import (
    ParsedDocumentRepository,
    validate_document_data,
)
from app.db.repositories.settings import SettingsRepository
from app.db.repositories.source_uploads import SourceReservationRepository
from app.db.repositories.upload_attempts import (
    UploadAttemptNotFound,
    UploadAttemptRepository,
)
from app.db.repositories.upload_recovery import UploadRecoveryRepository
from app.db.repositories.workspaces import WorkspaceRepository
from app.schemas.ai_v2 import (
    AnalysisSourceRef,
    BalanceSections,
    BankSections,
    ChartData,
    ChartSeries,
    ChatTurn,
    ChatV2Request,
    ChatV2Response,
    ExecutiveAssessment,
    MetricCard,
    PositionSection,
    ReportingPeriod,
    ScenarioBlock,
    ScenarioInput,
    ScenarioParameter,
    ScenarioResult,
    SummarySection,
    SummaryV2Response,
    TableColumn,
    TableData,
    TextBlock,
)
from app.schemas.analysis_responses import (
    AnalysisMetric,
    WorkspaceAnalysisResponse,
)
from app.schemas.analysis_responses import (
    AnalysisSourceRef as DashSourceRef,
)
from app.schemas.common import DocumentType
from app.schemas.dashboard_responses import (
    DashboardChart,
    DashboardEntry,
    DashboardMetadata,
    DashboardPoint,
    DashboardSeries,
    WorkspaceDashboardResponse,
)
from app.schemas.projection_responses import (
    CashRunway,
    ProjectionPoint,
    ProjectionSourceRef,
    WorkspaceProjectionsResponse,
)
from app.schemas.responses import SourceRefModel
from app.schemas.workspace_responses import DocumentResponse
from app.services.source_errors import (
    ParsedDocumentRejected,
    SourceOutcomeUnknown,
    SourceUnavailable,
)
from tests.api.test_ai_v2_routes import BANK_WS, synthetic_v2_client
from tests.db.test_parsed_document_reads import document
from tests.db.test_parsed_documents import parsed_statement
from tests.source_fixtures import OWNER, make_attempt

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _source_ref(doc_id: UUID, rows: list[int] | None = None) -> SourceRefModel:
    return SourceRefModel(document_id=str(doc_id), source_rows=rows or [1])


def _summary_section(
    status: str = "available", reason: str | None = None
) -> SummarySection:
    return SummarySection(status=status, reason=reason)


def _bank_sections() -> BankSections:
    s = _summary_section()
    return BankSections(
        cash_flow_trends=s,
        spending_analysis=s,
        recurring_payments=s,
        anomalies_and_duplicates=s,
        projections_and_runway=s,
    )


def _balance_sections() -> BalanceSections:
    s = _summary_section()
    return BalanceSections(
        position_and_reconciliation=PositionSection(
            status="available", reconciled=True
        ),
        asset_liability_composition=s,
        liquidity_and_leverage=s,
    )


def _scenario_inputs(unit: str = "USD") -> list[ScenarioInput]:
    return [
        ScenarioInput(
            key="target_spend",
            label="Target",
            value=Decimal("100"),
            unit=unit,
            calculation_id="c1",
        ),
        ScenarioInput(
            key="current_total_debit",
            label="Total Debit",
            value=Decimal("500"),
            unit=unit,
            calculation_id="c2",
        ),
        ScenarioInput(
            key="current_net_cash_flow",
            label="Net Cash Flow",
            value=Decimal("200"),
            unit=unit,
            calculation_id="c3",
        ),
    ]


def _scenario_results(unit: str = "USD") -> list[ScenarioResult]:
    return [
        ScenarioResult(
            key="estimated_savings",
            label="Savings",
            value=Decimal("10"),
            unit=unit,
            calculation_id="r1",
        ),
        ScenarioResult(
            key="projected_total_debit",
            label="Projected Debit",
            value=Decimal("490"),
            unit=unit,
            calculation_id="r2",
        ),
        ScenarioResult(
            key="projected_net_cash_flow",
            label="Projected Net",
            value=Decimal("210"),
            unit=unit,
            calculation_id="r3",
        ),
    ]


def _scenario_param(
    *, key: str = "reduce_percent", unit: str | None = "percent"
) -> ScenarioParameter:
    return ScenarioParameter(
        key=key,
        label="Reduce %",
        unit=unit,
        min=Decimal("0"),
        max=Decimal("100"),
        step=Decimal("5"),
        default=Decimal("10"),
        current_value=Decimal("10"),
    )


# ---------------------------------------------------------------------------
# 1. app/schemas/ai_v2.py
# ---------------------------------------------------------------------------


def test_ai_v2_source_ref_zero_row_rejected():
    adapter = TypeAdapter(AnalysisSourceRef)
    with pytest.raises(ValidationError, match="one-based"):
        adapter.validate_python({"document_id": str(uuid4()), "source_rows": [0]})


def test_ai_v2_wire_json_without_and_with_mismatched_doc_id():
    doc_id = uuid4()
    other_id = uuid4()
    resp = ChatV2Response(
        text="Hello world",
        blocks=[TextBlock(id="b1", markdown="Hello")],
        source_refs=[_source_ref(doc_id)],
    )
    # 50->52: document_id=None skips _validate_document_refs
    wire_no_doc = resp.to_wire_json()
    assert '"Hello world"' in wire_no_doc

    # 69: mismatched document_id inside nested source_refs raises ValueError
    with pytest.raises(ValueError, match="owned document"):
        resp.to_wire_json(document_id=other_id)


def test_ai_v2_availability_and_metric_card_validation():
    # 79: unavailable without nonblank reason
    with pytest.raises(ValidationError, match="requires a reason"):
        MetricCard(
            id="m1",
            label="M1",
            value=None,
            unit="USD",
            description="desc",
            status="unavailable",
            reason="   ",
            calculation_id="c1",
        )

    # 105: negative months, fractional count, or unknown unit with value
    with pytest.raises(ValidationError, match="does not match its unit"):
        MetricCard(
            id="m2",
            label="M2",
            value=Decimal("-1"),
            unit="months",
            description="desc",
            calculation_id="c1",
        )
    with pytest.raises(ValidationError, match="does not match its unit"):
        MetricCard(
            id="m3",
            label="M3",
            value=Decimal("1.5"),
            unit="count",
            description="desc",
            calculation_id="c1",
        )
    with pytest.raises(ValidationError, match="does not match its unit"):
        MetricCard(
            id="m4",
            label="M4",
            value=Decimal("1"),
            unit="unknown",
            description="desc",
            calculation_id="c1",
        )


def test_ai_v2_chart_data_validation():
    # 137: unavailable chart with labels/series
    with pytest.raises(ValidationError, match="must be empty"):
        ChartData(
            id="c1",
            title="C",
            chart_type="bar",
            unit="USD",
            status="unavailable",
            reason="No data",
            labels=["Jan"],
            series=[],
            calculation_id="calc1",
        )

    # 144: available chart with blank label or empty series
    with pytest.raises(ValidationError, match="labelled data"):
        ChartData(
            id="c2",
            title="C",
            chart_type="bar",
            unit="USD",
            labels=["  "],
            series=[ChartSeries(key="s1", label="S1", data=[Decimal("1")])],
            calculation_id="calc1",
        )

    # 146: duplicate series keys
    with pytest.raises(ValidationError, match="unique"):
        ChartData(
            id="c3",
            title="C",
            chart_type="bar",
            unit="USD",
            labels=["Jan"],
            series=[
                ChartSeries(key="s1", label="S1", data=[Decimal("1")]),
                ChartSeries(key="s1", label="S2", data=[Decimal("2")]),
            ],
            calculation_id="calc1",
        )

    # 149: data length != labels length
    with pytest.raises(ValidationError, match="align with labels"):
        ChartData(
            id="c4",
            title="C",
            chart_type="bar",
            unit="USD",
            labels=["Jan", "Feb"],
            series=[ChartSeries(key="s1", label="S1", data=[Decimal("1")])],
            calculation_id="calc1",
        )

    # 157: percentages length mismatch or null mismatch
    with pytest.raises(ValidationError, match="Percentages must align"):
        ChartData(
            id="c5",
            title="C",
            chart_type="bar",
            unit="USD",
            labels=["Jan"],
            series=[
                ChartSeries(
                    key="s1",
                    label="S1",
                    data=[None],
                    percentages=[Decimal("50")],
                )
            ],
            calculation_id="calc1",
        )

    # 161: pie/donut with negative value
    with pytest.raises(ValidationError, match="cannot be negative"):
        ChartData(
            id="c6",
            title="C",
            chart_type="pie",
            unit="USD",
            labels=["Jan"],
            series=[ChartSeries(key="s1", label="S1", data=[Decimal("-5")])],
            calculation_id="calc1",
        )


def test_ai_v2_table_data_validation():
    # 191: duplicate column keys or reserved 'source_refs'
    with pytest.raises(ValidationError, match="distinct keys"):
        TableData(
            id="t1",
            title="T",
            columns=[
                TableColumn(key="a", label="A", type="string"),
                TableColumn(key="a", label="A2", type="string"),
            ],
            calculation_id="c1",
        )

    # 193: unavailable table with rows
    with pytest.raises(ValidationError, match="no rows"):
        TableData(
            id="t2",
            title="T",
            columns=[TableColumn(key="a", label="A", type="string")],
            rows=[{"a": "x"}],
            status="unavailable",
            reason="No rows",
            calculation_id="c1",
        )

    # 198: currency column without uppercase currency unit
    with pytest.raises(ValidationError, match="currency unit"):
        TableData(
            id="t3",
            title="T",
            columns=[TableColumn(key="a", label="A", type="currency", unit="percent")],
            calculation_id="c1",
        )

    # 201: row keys mismatch
    with pytest.raises(ValidationError, match="match their table's columns"):
        TableData(
            id="t4",
            title="T",
            columns=[TableColumn(key="a", label="A", type="string")],
            rows=[{"b": "x"}],
            calculation_id="c1",
        )

    # 203: source_refs in row not a list
    with pytest.raises(ValidationError, match="Row evidence must be a list"):
        TableData(
            id="t5",
            title="T",
            columns=[TableColumn(key="a", label="A", type="string")],
            rows=[{"a": "x", "source_refs": "bad"}],
            calculation_id="c1",
        )

    # 207 (None cell), 214-215 (boolean valid & invalid), 217 (text invalid), 222 (date valid & invalid)
    ok_table = TableData(
        id="t6",
        title="T",
        columns=[
            TableColumn(key="s", label="S", type="string"),
            TableColumn(key="b", label="B", type="boolean"),
            TableColumn(key="d", label="D", type="date"),
        ],
        rows=[
            {"s": None, "b": True, "d": "2026-01-15"},
        ],
        calculation_id="c1",
    )
    assert len(ok_table.rows) == 1

    with pytest.raises(ValidationError, match="Invalid boolean"):
        TableData(
            id="t7",
            title="T",
            columns=[TableColumn(key="b", label="B", type="boolean")],
            rows=[{"b": 1}],
            calculation_id="c1",
        )

    with pytest.raises(ValidationError, match="text cell"):
        TableData(
            id="t8",
            title="T",
            columns=[TableColumn(key="s", label="S", type="string")],
            rows=[{"s": 123}],
            calculation_id="c1",
        )

    with pytest.raises(ValidationError, match="ISO date"):
        TableData(
            id="t9",
            title="T",
            columns=[TableColumn(key="d", label="D", type="date")],
            rows=[{"d": "20260115"}],
            calculation_id="c1",
        )


def test_ai_v2_scenario_and_period_validation():
    # 317: invalid range/step
    with pytest.raises(ValidationError, match="range or step"):
        ScenarioParameter(
            key="p",
            label="P",
            min=Decimal("10"),
            max=Decimal("5"),
            step=Decimal("1"),
            default=Decimal("10"),
            current_value=Decimal("10"),
        )

    # 395: ReportingPeriod start > end
    with pytest.raises(ValidationError, match="must be ordered"):
        ReportingPeriod(start=date(2026, 2, 1), end=date(2026, 1, 1))

    base = dict(
        id="sc1",
        title="Scenario",
        description="Desc",
        scenario_id="total_debits",
        operation="reduce_debits_percent_v1",
        target_label="All",
        period=None,
        assumptions=["a1"],
        verified_inputs=_scenario_inputs(),
        parameters=[_scenario_param()],
        formulas=["f1"],
        results=_scenario_results(),
    )

    # 422: missing required input
    with pytest.raises(ValidationError, match="required input"):
        ScenarioBlock(**{**base, "verified_inputs": _scenario_inputs()[:2]})

    # 424: target_spend <= 0
    bad_inputs = _scenario_inputs()
    bad_inputs[0] = ScenarioInput(
        key="target_spend",
        label="Target",
        value=Decimal("0"),
        unit="USD",
        calculation_id="c1",
    )
    with pytest.raises(ValidationError, match="positive subset"):
        ScenarioBlock(**{**base, "verified_inputs": bad_inputs})

    # 428: recurring_debits with parameters
    with pytest.raises(ValidationError, match="no adjustable parameters"):
        ScenarioBlock(
            **{
                **base,
                "scenario_id": "recurring_debits",
                "operation": "cancel_recurring_debits_v1",
                "parameters": [_scenario_param()],
            }
        )

    # 430: reduction with wrong operation or parameter count
    with pytest.raises(ValidationError, match="single percentage parameter"):
        ScenarioBlock(**{**base, "parameters": []})

    # 435: reduction parameter wrong key/unit
    with pytest.raises(ValidationError, match="percentage points"):
        ScenarioBlock(**{**base, "parameters": [_scenario_param(key="other")]})

    # 441: incomplete results
    with pytest.raises(ValidationError, match="Incomplete or duplicate"):
        ScenarioBlock(**{**base, "results": _scenario_results()[:2]})

    # 443: mismatched currency across inputs and results
    with pytest.raises(ValidationError, match="share a currency"):
        ScenarioBlock(**{**base, "results": _scenario_results(unit="INR")})


def test_ai_v2_summary_and_chat_validation():
    # 569: SummaryV2Response document_type vs sections mismatch
    with pytest.raises(ValidationError, match="must match the document type"):
        SummaryV2Response(
            workspace_id=uuid4(),
            document_id=uuid4(),
            document_type=DocumentType.BALANCE_SHEET,
            currency="USD",
            generated_at=datetime.now(UTC),
            executive_assessment=ExecutiveAssessment(
                headline="H",
                narrative="N",
                health_basis="B",
                overall_health="stable",
            ),
            sections=_bank_sections(),
        )

    # 586: ChatTurn blank content
    with pytest.raises(ValidationError, match="non-whitespace"):
        ChatTurn(role="user", content="   ")

    # 611: ChatV2Request blank message
    with pytest.raises(ValidationError, match="non-whitespace"):
        ChatV2Request(message="   ")

    # 634: ChatV2Response blank text / empty blocks / duplicate block id
    with pytest.raises(ValidationError, match="meaningful text"):
        ChatV2Response(text="   ", blocks=[TextBlock(id="b1", markdown="hi")])

    # Also cover BalanceSections valid path
    valid = SummaryV2Response(
        workspace_id=uuid4(),
        document_id=uuid4(),
        document_type=DocumentType.BALANCE_SHEET,
        currency="USD",
        generated_at=datetime.now(UTC),
        executive_assessment=ExecutiveAssessment(
            headline="H",
            narrative="N",
            health_basis="B",
            overall_health="stable",
        ),
        sections=_balance_sections(),
    )
    assert valid.version == "2.0"


# ---------------------------------------------------------------------------
# 2. app/schemas/dashboard_responses.py
# ---------------------------------------------------------------------------


def test_dashboard_responses_validation():
    ws_id = uuid4()
    doc_id = uuid4()
    dash_ref = DashSourceRef(document_id=doc_id, source_rows=[1], field_paths=[])
    series = [
        DashboardSeries(
            key="s1",
            label="Series 1",
            points=[
                DashboardPoint(
                    label="Jan",
                    value=Decimal("10"),
                    reason=None,
                    source_refs=[dash_ref],
                )
            ],
        )
    ]

    # 77: unavailable without reason
    with pytest.raises(ValidationError, match="unavailable chart"):
        DashboardChart(
            key="c1", unit="USD", status="unavailable", reason=None, series=[]
        )

    # 79: available without series
    with pytest.raises(ValidationError, match="available chart"):
        DashboardChart(key="c1", unit="USD", status="available", reason=None, series=[])

    analysis = WorkspaceAnalysisResponse(
        workspace_id=uuid4(),  # mismatch
        document_type=DocumentType.BALANCE_SHEET,
        currency="USD",
        reliability="valid",
        metrics=[
            AnalysisMetric(
                key="m1",
                value=Decimal("10"),
                unit="USD",
                status="available",
                reason=None,
                calculation_id="c1",
                source_refs=[dash_ref],
            )
        ],
        warnings=[],
    )
    meta = DashboardMetadata(
        company="Acme",
        currency="USD",
        period_start=None,
        period_end=None,
        reporting_date=None,
        unit_scale=1,
    )

    # 111: workspace_id mismatch
    with pytest.raises(ValidationError, match="owned workspace"):
        WorkspaceDashboardResponse(
            workspace_id=ws_id,
            document_id=doc_id,
            document_type=DocumentType.BALANCE_SHEET,
            metadata=meta,
            analysis=analysis,
            charts=[
                DashboardChart(
                    key="c1", unit="USD", status="available", reason=None, series=series
                )
            ],
            largest_inflows=[],
            largest_outflows=[],
        )

    # 132: BALANCE_SHEET with largest_inflows
    analysis_match = analysis.model_copy(update={"workspace_id": ws_id})
    with pytest.raises(ValidationError, match="no bank flow rankings"):
        WorkspaceDashboardResponse(
            workspace_id=ws_id,
            document_id=doc_id,
            document_type=DocumentType.BALANCE_SHEET,
            metadata=meta,
            analysis=analysis_match,
            charts=[],
            largest_inflows=[
                DashboardEntry(
                    amount=Decimal("5"),
                    unit="USD",
                    date=date(2026, 1, 1),
                    description="Inflow",
                    source_refs=[dash_ref],
                )
            ],
            largest_outflows=[],
        )


# ---------------------------------------------------------------------------
# 3. app/schemas/projection_responses.py
# ---------------------------------------------------------------------------


def test_projection_responses_validation():
    doc_id = uuid4()
    ref = ProjectionSourceRef(
        document_id=doc_id, source_rows=[1], field_paths=["opening_balance"]
    )

    # 44: unavailable runway with non-null value or wrong reason
    with pytest.raises(ValidationError, match="not_depleting"):
        CashRunway(
            status="unavailable",
            value=Decimal("1"),
            unit="months",
            reason="not_depleting",
            calculation_id="bank.cash_runway.v1",
            source_refs=[ref],
        )

    # 74: history_start not day 1
    with pytest.raises(ValidationError, match="three full months"):
        WorkspaceProjectionsResponse(
            workspace_id=uuid4(),
            document_id=doc_id,
            currency="USD",
            method="monthly_average_net_flow",
            calculation_id="bank.balance_projection.v1",
            history_months=3,
            history_start=date(2026, 1, 2),
            history_end=date(2026, 3, 31),
            baseline_month="2026-03",
            points=[
                ProjectionPoint(
                    month="2026-04",
                    expected_balance=Decimal("100"),
                )
            ],
            runway=CashRunway(
                status="unavailable",
                value=None,
                unit="months",
                reason="not_depleting",
                calculation_id="bank.cash_runway.v1",
                source_refs=[ref],
            ),
            assumptions=["a1"],
            source_refs=[ref],
        )


# ---------------------------------------------------------------------------
# 4. app/schemas/workspace_responses.py
# ---------------------------------------------------------------------------


def test_workspace_responses_invalid_filename_fallback():
    doc = DocumentResponse(
        id=uuid4(),
        status="parsed",
        original_filename="..",
        currency="USD",
        period_start=None,
        period_end=None,
    )
    assert doc.original_filename == "document"


# ---------------------------------------------------------------------------
# 5. app/core/security.py
# ---------------------------------------------------------------------------


def test_security_get_auth_client_yields_configured_async_client():
    settings = Settings(
        supabase_url="https://synthetic.supabase.co",
        supabase_publishable_key=SecretStr("sb_publishable_synthetic"),
    )

    async def run():
        clients = []
        async for client in get_auth_client(settings):
            clients.append(client)
            assert str(client.base_url) == "https://synthetic.supabase.co"
            assert client.headers["apikey"] == "sb_publishable_synthetic"
        assert len(clients) == 1

    asyncio.run(run())


# ---------------------------------------------------------------------------
# 6. app/api/routes/ai.py
# ---------------------------------------------------------------------------


def test_chat_event_stream_handles_oserror_on_send():
    async def run():
        async def body():
            yield b"data: hello\n\n"

        stream = _ChatEventStream(body(), media_type="text/event-stream")
        scope = {"type": "http", "method": "POST", "path": "/", "headers": []}

        async def receive():
            await asyncio.sleep(0.05)
            return {"type": "http.disconnect"}

        async def send(_message):
            raise OSError("client disconnected")

        await stream(scope, receive, send)

    asyncio.run(run())


@pytest.mark.parametrize(
    ("exc", "expected_status", "expected_code"),
    [
        (TimeoutError(), 503, "summary_unavailable"),
        (ValueError("bad"), 422, "invalid_workspace_data"),
        (GeminiConfigurationError("missing"), 503, "provider_unavailable"),
    ],
)
def test_summary_v2_error_handlers(monkeypatch, exc, expected_status, expected_code):
    contexts = {BANK_WS: ("bank_statement", document())}
    with synthetic_v2_client(monkeypatch, contexts) as client:
        with patch("app.api.routes.ai.generate_summary_v2", side_effect=exc):
            resp = client.post(f"/api/workspaces/{BANK_WS}/summary/v2")
    assert resp.status_code == expected_status
    assert resp.json()["detail"]["code"] == expected_code


@pytest.mark.parametrize(
    ("exc", "expected_status", "expected_code"),
    [
        (AIValidationError("bad num"), 502, "ai_validation_failed"),
        (TimeoutError(), 503, "chat_unavailable"),
        (GeminiAPIError(429, "rate"), 429, "rate_limit_exceeded"),
    ],
)
def test_chat_v2_error_handlers(monkeypatch, exc, expected_status, expected_code):
    contexts = {BANK_WS: ("bank_statement", document())}
    with synthetic_v2_client(monkeypatch, contexts) as client:
        with patch("app.api.routes.ai.chat_v2_with_workspace", side_effect=exc):
            resp = client.post(
                f"/api/workspaces/{BANK_WS}/chat/v2",
                json={"message": "Hello"},
            )
    assert resp.status_code == expected_status
    assert resp.json()["detail"]["code"] == expected_code


def test_chat_v2_stream_provider_and_unexpected_errors(monkeypatch):
    contexts = {BANK_WS: ("bank_statement", document())}
    with synthetic_v2_client(monkeypatch, contexts) as client:
        # Provider error with dict detail
        with patch(
            "app.api.routes.ai.chat_v2_with_workspace",
            side_effect=GeminiConfigurationError("missing"),
        ):
            r1 = client.post(
                f"/api/workspaces/{BANK_WS}/chat/v2/stream",
                json={"message": "Hello"},
            )
        assert r1.status_code == 200
        assert "provider_unavailable" in r1.text

        # Provider error with non-dict detail (covers else branch at line 485)
        with (
            patch(
                "app.api.routes.ai.chat_v2_with_workspace",
                side_effect=GeminiConfigurationError("missing"),
            ),
            patch(
                "app.api.routes.ai._handle_provider_error",
                return_value=HTTPException(status_code=503, detail="plain error"),
            ),
        ):
            r2 = client.post(
                f"/api/workspaces/{BANK_WS}/chat/v2/stream",
                json={"message": "Hello"},
            )
        assert r2.status_code == 200
        assert "ai_provider_error" in r2.text

        # Unexpected exception (covers line 489)
        with patch(
            "app.api.routes.ai.chat_v2_with_workspace",
            side_effect=RuntimeError("boom"),
        ):
            r3 = client.post(
                f"/api/workspaces/{BANK_WS}/chat/v2/stream",
                json={"message": "Hello"},
            )
        assert r3.status_code == 200
        assert "chat_unavailable" in r3.text


# ---------------------------------------------------------------------------
# 7. app/db/parsed_models.py & 8. app/db/repositories/parsed_documents.py
# ---------------------------------------------------------------------------


def test_parsed_bank_statement_rejects_float_balance():
    attempt = make_attempt()
    stmt = parsed_statement(attempt)
    stmt["opening_balance"] = 10.5
    with pytest.raises(ValidationError, match="not floats or booleans"):
        ParsedBankStatement.model_validate(stmt)


def test_parsed_documents_unsupported_type(monkeypatch):
    with pytest.raises(UnsupportedDocumentType):
        validate_document_data("other", {})  # type: ignore[arg-type]

    attempt = make_attempt()
    fake_attempt = SimpleNamespace(
        user_id=OWNER,
        workspace_id=attempt.workspace_id,
        document_id=attempt.document_id,
        document_type="other",
    )
    reservation = SimpleNamespace(attempt=fake_attempt)
    fake_stmt = SimpleNamespace(
        source_metadata=SimpleNamespace(document_id=attempt.document_id)
    )
    monkeypatch.setattr(
        "app.db.repositories.parsed_documents.validate_document_data",
        lambda *_args, **_kwargs: fake_stmt,
    )

    async def run():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={})),
        ) as client:
            repo = ParsedDocumentRepository(client, OWNER, "tok")
            with pytest.raises(UnsupportedDocumentType):
                await repo.finalize(reservation, {})  # type: ignore[arg-type]

    asyncio.run(run())


# ---------------------------------------------------------------------------
# 9. app/db/repositories/settings.py
# ---------------------------------------------------------------------------


def test_settings_remove_sources_401_raises_unauthorized():
    async def run():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(lambda _r: httpx.Response(401)),
        ) as client:
            repo = SettingsRepository(client, OWNER, "tok")
            with pytest.raises(DatabaseUnauthorized):
                await repo.remove_sources([f"{OWNER}/a.csv"])

    asyncio.run(run())


# ---------------------------------------------------------------------------
# 10. app/db/repositories/source_uploads.py
# ---------------------------------------------------------------------------


def test_source_uploads_generation_request_error_and_reserve_non_dict():
    def raise_req_err(_request):
        raise httpx.RequestError("network down")

    async def run_gen():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(raise_req_err),
        ) as client:
            repo = SourceReservationRepository(client, OWNER, "tok")
            with pytest.raises(SourceUnavailable):
                await repo.get_generation()

    asyncio.run(run_gen())

    attempt = make_attempt()

    async def run_reserve():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(lambda _r: httpx.Response(200, json=[1, 2])),
        ) as client:
            repo = SourceReservationRepository(client, OWNER, "tok")
            with pytest.raises(SourceOutcomeUnknown):
                await repo.reserve(attempt)

    asyncio.run(run_reserve())


# ---------------------------------------------------------------------------
# 11. app/db/repositories/upload_attempts.py
# ---------------------------------------------------------------------------


def _attempt_row(attempt, attempt_id: UUID) -> dict[str, object]:
    stmt = parsed_statement(attempt)
    return {
        "id": str(attempt_id),
        "user_id": str(attempt.user_id),
        "workspace_id": str(attempt.workspace_id),
        "document_id": str(attempt.document_id),
        "user_type": attempt.user_type.value,
        "document_type": attempt.document_type.value,
        "name": attempt.name,
        "original_filename": attempt.original_filename,
        "kind": attempt.kind.value,
        "upload_generation": attempt.upload_generation,
        "status": "pending",
        "last_error_code": None,
        "receipt": None,
        "created_at": "2026-11-20T09:00:00Z",
        "updated_at": "2026-11-20T09:00:00Z",
        "expected_json": stmt,
        "revision": 1,
    }


def test_upload_attempts_edge_branches(monkeypatch):
    attempt = make_attempt()
    attempt_id = uuid4()

    async def call_repo(handler, fn):
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(handler),
        ) as client:
            repo = UploadAttemptRepository(client, OWNER, "tok")
            return await fn(repo)

    # 69: 404 -> UploadAttemptNotFound
    with pytest.raises(UploadAttemptNotFound):
        asyncio.run(
            call_repo(lambda _r: httpx.Response(404), lambda r: r.get(attempt_id))
        )

    # 112: MAX_JOURNAL_BYTES exceeded -> ParsedDocumentRejected
    monkeypatch.setattr("app.db.repositories.upload_attempts.MAX_JOURNAL_BYTES", 10)
    with pytest.raises(ParsedDocumentRejected):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json={}),
                lambda r: r.create(
                    attempt, parsed_statement(attempt), attempt_id=attempt_id
                ),
            )
        )

    # 151: _rows non-list -> SourceUnavailable
    with pytest.raises(SourceUnavailable):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json={"not": "a list"}),
                lambda r: r.get_summary(attempt_id),
            )
        )

    # 180: list_attempts invalid payload -> SourceUnavailable
    with pytest.raises(SourceUnavailable):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json={"bad": 1}),
                lambda r: r.list_attempts(),
            )
        )

    # 193: get_summary len(rows) != 1 -> SourceUnavailable
    with pytest.raises(SourceUnavailable):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json=[{}, {}]),
                lambda r: r.get_summary(attempt_id),
            )
        )

    # 201: get len(rows) != 1 -> SourceUnavailable
    with pytest.raises(SourceUnavailable):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json=[{}, {}]),
                lambda r: r.get(attempt_id),
            )
        )

    # 208 + 233-234: get row["id"] != str(attempt_id) -> SourceUnavailable
    bad_id_row = _attempt_row(attempt, uuid4())
    with pytest.raises(SourceUnavailable):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json=[bad_id_row]),
                lambda r: r.get(attempt_id),
            )
        )

    # 213: get statement.source_metadata.document_id != context.document_id -> SourceUnavailable
    bad_doc_row = _attempt_row(attempt, attempt_id)
    bad_doc_row["expected_json"]["source_metadata"]["document_id"] = str(uuid4())
    with pytest.raises(SourceUnavailable):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json=[bad_doc_row]),
                lambda r: r.get(attempt_id),
            )
        )

    # 226: get receipt transaction_count mismatch -> SourceUnavailable
    bad_tx_row = _attempt_row(attempt, attempt_id)
    bad_tx_row["status"] = "completed"
    bad_tx_row["receipt"] = {
        "workspace_id": str(attempt.workspace_id),
        "document_id": str(attempt.document_id),
        "status": "parsed",
        "transaction_count": 999,
    }
    with pytest.raises(SourceUnavailable):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json=[bad_tx_row]),
                lambda r: r.get(attempt_id),
            )
        )

    # 225->227: get with matching completed receipt
    good_tx_row = _attempt_row(attempt, attempt_id)
    good_tx_row["status"] = "completed"
    good_tx_row["receipt"] = {
        "workspace_id": str(attempt.workspace_id),
        "document_id": str(attempt.document_id),
        "status": "parsed",
        "transaction_count": len(good_tx_row["expected_json"]["transactions"]),
    }
    got_completed = asyncio.run(
        call_repo(
            lambda _r: httpx.Response(200, json=[good_tx_row]),
            lambda r: r.get(attempt_id),
        )
    )
    assert got_completed.summary.status == "completed"

    # 256 + 258-259: begin_recovery receipt mismatch -> SourceOutcomeUnknown
    good_row = _attempt_row(attempt, attempt_id)
    stored = asyncio.run(
        call_repo(
            lambda _r: httpx.Response(200, json=[good_row]),
            lambda r: r.get(attempt_id),
        )
    )
    # 257: begin_recovery with matching receipt
    good_decision = {
        "state": "completed",
        "receipt": {
            "workspace_id": str(attempt.workspace_id),
            "document_id": str(attempt.document_id),
            "status": "parsed",
            "transaction_count": len(stored.parsed_data["transactions"]),
        },
    }
    dec = asyncio.run(
        call_repo(
            lambda _r: httpx.Response(200, json=good_decision),
            lambda r: r.begin_recovery(stored),
        )
    )
    assert dec.state == "completed"

    bad_decision = {
        "state": "completed",
        "receipt": {
            "workspace_id": str(uuid4()),  # mismatch
            "document_id": str(attempt.document_id),
            "status": "parsed",
            "transaction_count": len(stored.parsed_data["transactions"]),
        },
    }
    with pytest.raises(SourceOutcomeUnknown):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json=bad_decision),
                lambda r: r.begin_recovery(stored),
            )
        )

    # 280 & 281: settle status mismatch -> SourceOutcomeUnknown, and matching settle
    good_settled = {
        "attempt_id": str(attempt_id),
        "workspace_id": str(attempt.workspace_id),
        "document_id": str(attempt.document_id),
        "document_type": attempt.document_type.value,
        "status": "cleaned",
        "last_error_code": None,
        "receipt": None,
        "created_at": "2026-11-20T09:00:00Z",
        "updated_at": "2026-11-20T09:00:00Z",
    }
    settled_ok = asyncio.run(
        call_repo(
            lambda _r: httpx.Response(200, json=good_settled),
            lambda r: r.settle(attempt_id, revision=1, status="cleaned"),
        )
    )
    assert settled_ok.status == "cleaned"
    bad_settled = {
        "attempt_id": str(attempt_id),
        "workspace_id": str(attempt.workspace_id),
        "document_id": str(attempt.document_id),
        "document_type": attempt.document_type.value,
        "status": "pending",  # requested 'completed'
        "last_error_code": None,
        "receipt": None,
        "created_at": "2026-11-20T09:00:00Z",
        "updated_at": "2026-11-20T09:00:00Z",
    }
    with pytest.raises(SourceOutcomeUnknown):
        asyncio.run(
            call_repo(
                lambda _r: httpx.Response(200, json=bad_settled),
                lambda r: r.settle(attempt_id, revision=1, status="completed"),
            )
        )


# ---------------------------------------------------------------------------
# 12. app/db/repositories/upload_recovery.py
# ---------------------------------------------------------------------------


def test_upload_recovery_unsupported_document_type():
    attempt = make_attempt()
    fake_attempt = SimpleNamespace(
        user_id=OWNER,
        workspace_id=attempt.workspace_id,
        document_id=attempt.document_id,
        document_type="other",
        kind=attempt.kind,
    )

    async def run():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={})),
        ) as client:
            repo = UploadRecoveryRepository(client, OWNER, "tok")
            with pytest.raises(UnsupportedDocumentType):
                repo._attempt_parameters(fake_attempt)  # type: ignore[arg-type]

    asyncio.run(run())


# ---------------------------------------------------------------------------
# 13. app/db/repositories/workspaces.py
# ---------------------------------------------------------------------------


def test_workspaces_repository_unexpected_cardinality():
    ws_id = uuid4()
    other_ws_id = uuid4()
    ws_row = {
        "id": str(other_ws_id),  # mismatch
        "name": "W",
        "user_type": "personal",
        "document_type": "bank_statement",
        "created_at": "2026-11-20T09:00:00Z",
    }

    # 80: _get_owned_workspace id mismatch
    async def run_ws_mismatch():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(
                lambda _r: httpx.Response(200, json=[ws_row])
            ),
        ) as client:
            repo = WorkspaceRepository(client, OWNER, "tok")
            with pytest.raises(DatabaseUnavailable):
                await repo.get_workspace(ws_id)

    asyncio.run(run_ws_mismatch())

    # 94: get_workspace len(documents) > 1
    doc_row = {
        "id": str(uuid4()),
        "status": "parsed",
        "original_filename": "a.csv",
        "currency": "USD",
        "period_start": None,
        "period_end": None,
    }

    def handle_multi_docs(request):
        if request.url.path.endswith("/workspaces"):
            return httpx.Response(200, json=[{**ws_row, "id": str(ws_id)}])
        return httpx.Response(200, json=[doc_row, {**doc_row, "id": str(uuid4())}])

    async def run_multi_docs():
        async with httpx.AsyncClient(
            base_url="https://synthetic.supabase.co",
            transport=httpx.MockTransport(handle_multi_docs),
        ) as client:
            repo = WorkspaceRepository(client, OWNER, "tok")
            with pytest.raises(DatabaseUnavailable):
                await repo.get_workspace(ws_id)

    asyncio.run(run_multi_docs())
