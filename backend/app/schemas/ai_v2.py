"""Pydantic V2 schemas for AI Summary V2 and Conversational Assistant V2."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal, Union
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    WithJsonSchema,
    field_validator,
)

from app.schemas.common import DocumentType
from app.schemas.responses import SourceRefModel

ExactNumber = Annotated[
    Decimal,
    PlainSerializer(lambda v: float(v), return_type=float, when_used="json"),
    WithJsonSchema({"type": "number"}, mode="serialization"),
]


class MetricCard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    label: str
    value: ExactNumber | None = Field(default=None, allow_inf_nan=False)
    unit: str
    description: str
    status: Literal["available", "unavailable"] = "available"
    reason: str | None = None
    calculation_id: str
    source_refs: list[SourceRefModel] = Field(default_factory=list)


class ChartSeries(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    data: list[ExactNumber | None] = Field(default_factory=list)
    percentages: list[ExactNumber | None] | None = None


class ChartData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    chart_type: Literal["bar", "line", "pie", "donut", "area"]
    unit: str
    status: Literal["available", "unavailable"] = "available"
    reason: str | None = None
    labels: list[str] = Field(default_factory=list)
    series: list[ChartSeries] = Field(default_factory=list)
    calculation_id: str
    source_refs: list[SourceRefModel] = Field(default_factory=list)


class TableColumn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    type: Literal["string", "number", "currency", "percent", "date", "boolean"]
    unit: str | None = None


class TableData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    columns: list[TableColumn] = Field(default_factory=list)
    rows: list[dict[str, Any]] = Field(default_factory=list)
    status: Literal["available", "unavailable"] = "available"
    reason: str | None = None
    calculation_id: str
    source_refs: list[SourceRefModel] = Field(default_factory=list)


class SupportingMetric(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    value: ExactNumber
    unit: str


class FindingItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    explanation: str
    importance: Literal["critical", "high", "medium", "low", "info"]
    category: str | None = None
    supporting_metrics: list[SupportingMetric] = Field(default_factory=list)
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[SourceRefModel] = Field(default_factory=list)


class PotentialImpact(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: ExactNumber
    unit: str
    basis: str


class RecommendationItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    action: str
    reasoning: str
    priority: Literal["high", "medium", "low"]
    potential_impact: PotentialImpact | None = None
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[SourceRefModel] = Field(default_factory=list)


class TransactionItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str
    description: str
    amount: ExactNumber
    direction: Literal["credit", "debit"]
    category: str | None = None
    flags: list[str] = Field(default_factory=list)
    source_ref: SourceRefModel | None = None


class ScenarioInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    value: ExactNumber
    unit: str
    calculation_id: str
    source_refs: list[SourceRefModel] = Field(default_factory=list)


class ScenarioParameter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    type: Literal["number", "string"] = "number"
    unit: str | None = None
    min: ExactNumber | None = None
    max: ExactNumber | None = None
    step: ExactNumber | None = None
    default: ExactNumber | str
    current_value: ExactNumber | str


class ScenarioResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    value: ExactNumber
    unit: str
    calculation_id: str


class SuggestedAction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    prompt: str
    action_type: Literal["query", "scenario", "drilldown"] = "query"


# --- Response Blocks (Chat V2) ---


class TextBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["text"] = "text"
    id: str
    markdown: str


class MetricsBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["metrics"] = "metrics"
    id: str
    title: str | None = None
    items: list[MetricCard]


class ChartBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["chart"] = "chart"
    id: str
    chart: ChartData


class TableBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["table"] = "table"
    id: str
    table: TableData


class TransactionsBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["transactions"] = "transactions"
    id: str
    title: str
    currency: str
    total_count: int
    items: list[TransactionItem]
    calculation_id: str


class ScenarioBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["scenario"] = "scenario"
    id: str
    title: str
    description: str
    verified_inputs: list[ScenarioInput]
    parameters: list[ScenarioParameter]
    formulas: list[str]
    results: list[ScenarioResult]
    source_refs: list[SourceRefModel] = Field(default_factory=list)


class FindingsBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["findings"] = "findings"
    id: str
    items: list[FindingItem]


class RecommendationsBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["recommendations"] = "recommendations"
    id: str
    items: list[RecommendationItem]


class UnavailableBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["unavailable"] = "unavailable"
    id: str
    topic: str
    status: Literal["unavailable"] = "unavailable"
    reason: str
    limitations: list[str] = Field(default_factory=list)


ResponseBlock = Annotated[
    Union[
        TextBlock,
        MetricsBlock,
        ChartBlock,
        TableBlock,
        TransactionsBlock,
        ScenarioBlock,
        FindingsBlock,
        RecommendationsBlock,
        UnavailableBlock,
    ],
    Field(discriminator="type"),
]


# --- Summary V2 ---


class ExecutiveAssessment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    headline: str
    narrative: str
    overall_health: Literal["strong", "stable", "caution", "critical", "unreliable"]
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[SourceRefModel] = Field(default_factory=list)


class SummarySection(BaseModel):
    model_config = ConfigDict(extra="allow")

    status: Literal["available", "partial", "unavailable"]
    reason: str | None = None
    methodology: str | None = None
    limitations: list[str] = Field(default_factory=list)
    metrics: list[MetricCard] = Field(default_factory=list)
    charts: list[ChartData] = Field(default_factory=list)
    tables: list[TableData] = Field(default_factory=list)


class SummaryV2Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SummaryV2Response(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: Literal["2.0"] = "2.0"
    workspace_id: UUID
    document_id: UUID
    document_type: DocumentType
    currency: str
    generated_at: datetime
    executive_assessment: ExecutiveAssessment
    metrics: list[MetricCard] = Field(default_factory=list)
    sections: dict[str, SummarySection] = Field(default_factory=dict)
    findings: list[FindingItem] = Field(default_factory=list)
    recommendations: list[RecommendationItem] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[SourceRefModel] = Field(default_factory=list)
    disclaimer: str = "This is not financial advice."


# --- Chat V2 ---


class ChatTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(..., strict=True, min_length=1, max_length=4000)

    @field_validator("content")
    @classmethod
    def require_nonblank_content(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("History message must contain non-whitespace characters.")
        return value


class ChatV2Request(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(
        ...,
        strict=True,
        min_length=1,
        max_length=2000,
        description="One nonblank question, at most 2,000 Python Unicode characters.",
    )
    history: list[ChatTurn] = Field(
        default_factory=list,
        max_length=20,
        description="Recent conversation turns for multi-turn context.",
    )
    client_request_id: str | None = Field(default=None, max_length=128)

    @field_validator("message")
    @classmethod
    def require_nonblank_message(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Message must contain non-whitespace characters.")
        return value


class ChatV2Response(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: Literal["2.0"] = "2.0"
    text: str
    blocks: list[ResponseBlock] = Field(default_factory=list)
    suggestions: list[SuggestedAction] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[SourceRefModel] = Field(default_factory=list)
    disclaimer: str = "This is not financial advice."
