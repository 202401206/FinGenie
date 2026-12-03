"""Pydantic V2 schemas for AI Summary V2 and Conversational Assistant V2."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal, Self, Union
from uuid import UUID

import simplejson
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    WithJsonSchema,
    field_validator,
    model_validator,
)

from app.schemas.common import DocumentType
from app.schemas.responses import SourceRefModel

ExactNumber = Annotated[
    Decimal,
    Field(allow_inf_nan=False),
    WithJsonSchema({"type": "number"}, mode="serialization"),
]
Percent = Annotated[ExactNumber, Field(ge=0, le=100)]
Unit = Annotated[
    str, Field(pattern=r"^(?:[A-Z]{3}|percent|ratio|count|months|unknown)$")
]
Identifier = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_.-]+$", max_length=128)]
Cell = str | ExactNumber | int | bool | None


def _validate_ref(ref: SourceRefModel) -> SourceRefModel:
    UUID(ref.document_id)
    if any(row < 1 for row in ref.source_rows):
        raise ValueError("Source row numbers are one-based.")
    return ref


AnalysisSourceRef = Annotated[SourceRefModel, AfterValidator(_validate_ref)]


class AIWireResponse(BaseModel):
    def to_wire_json(self, *, document_id: UUID | None = None) -> str:
        data = self.model_dump(mode="python")
        if document_id is not None:
            _validate_document_refs(data, str(document_id))
        return simplejson.dumps(
            data,
            use_decimal=True,
            allow_nan=False,
            default=_wire_object,
        )


def _wire_object(value):
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def _validate_document_refs(value, document_id):
    if isinstance(value, dict):
        if "document_id" in value and str(value["document_id"]) != document_id:
            raise ValueError("Response evidence must refer to the owned document.")
        for item in value.values():
            _validate_document_refs(item, document_id)
    elif isinstance(value, list):
        for item in value:
            _validate_document_refs(item, document_id)


def _check_availability(status, reason):
    if status != "available" and not (reason and reason.strip()):
        raise ValueError("Unavailable or partial data requires a reason.")


class MetricCard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Identifier
    label: str
    value: ExactNumber | None = Field(default=None, allow_inf_nan=False)
    unit: Unit
    description: str
    status: Literal["available", "unavailable"] = "available"
    reason: str | None = None
    calculation_id: str
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_metric(self) -> Self:
        _check_availability(self.status, self.reason)
        if (self.value is not None) != (self.status == "available"):
            raise ValueError("Only available metrics may have a value.")
        if self.value is not None and (
            (self.unit == "months" and self.value < 0)
            or (self.unit == "count" and (self.value < 0 or self.value % 1 != 0))
            or self.unit == "unknown"
        ):
            raise ValueError("Metric value does not match its unit.")
        return self


class ChartSeries(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    data: list[ExactNumber | None] = Field(default_factory=list)
    percentages: list[Percent | None] | None = None


class ChartData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Identifier
    title: str
    chart_type: Literal["bar", "line", "pie", "donut", "area"]
    unit: Unit
    status: Literal["available", "unavailable"] = "available"
    reason: str | None = None
    labels: list[str] = Field(default_factory=list)
    series: list[ChartSeries] = Field(default_factory=list)
    calculation_id: str
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_chart(self) -> Self:
        _check_availability(self.status, self.reason)
        if self.status == "unavailable":
            if self.labels or self.series:
                raise ValueError("Unavailable charts must be empty.")
            return self
        if (
            not self.labels
            or not self.series
            or any(not label.strip() for label in self.labels)
        ):
            raise ValueError("Available charts require labelled data.")
        if len({series.key for series in self.series}) != len(self.series):
            raise ValueError("Chart series keys must be unique.")
        for series in self.series:
            if len(series.data) != len(self.labels):
                raise ValueError("Chart data must align with labels.")
            if series.percentages is not None and (
                len(series.percentages) != len(self.labels)
                or any(
                    (v is None) != (pct is None)
                    for v, pct in zip(series.data, series.percentages)
                )
            ):
                raise ValueError("Percentages must align with chart values.")
            if self.chart_type in {"pie", "donut"} and any(
                v is not None and v < 0 for v in series.data
            ):
                raise ValueError("Parts of a pie cannot be negative.")
        return self


class TableColumn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    type: Literal["string", "number", "currency", "percent", "date", "boolean"]
    unit: Unit | None = None


class TableData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Identifier
    title: str
    columns: list[TableColumn] = Field(default_factory=list)
    rows: list[dict[str, Cell | list[AnalysisSourceRef]]] = Field(default_factory=list)
    status: Literal["available", "unavailable"] = "available"
    reason: str | None = None
    calculation_id: str
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_rows(self) -> Self:
        _check_availability(self.status, self.reason)
        columns = {column.key: column for column in self.columns}
        if not columns or len(columns) != len(self.columns) or "source_refs" in columns:
            raise ValueError("Table columns must have distinct keys.")
        if self.status == "unavailable" and self.rows:
            raise ValueError("Unavailable tables must have no rows.")
        for column in self.columns:
            if column.type == "currency" and (
                column.unit is None or not column.unit.isupper()
            ):
                raise ValueError("Currency columns need a currency unit.")
        for row in self.rows:
            if row.keys() - {"source_refs"} != columns.keys():
                raise ValueError("Rows must match their table's columns.")
            if "source_refs" in row and not isinstance(row["source_refs"], list):
                raise ValueError("Row evidence must be a list.")
            for key, column in columns.items():
                cell = row[key]
                if cell is None:
                    continue
                if column.type in {"currency", "number", "percent"}:
                    if type(cell) not in (Decimal, int) or (
                        column.type == "percent" and not 0 <= cell <= 100
                    ):
                        raise ValueError("Invalid numeric table cell.")
                elif column.type == "boolean":
                    if type(cell) is not bool:
                        raise ValueError("Invalid boolean table cell.")
                elif not isinstance(cell, str):
                    raise ValueError("Expected a table text cell.")
                elif (
                    column.type == "date"
                    and date.fromisoformat(cell).isoformat() != cell
                ):
                    raise ValueError("Expected an ISO date.")
        return self


class SupportingMetric(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    value: ExactNumber
    unit: Unit


class FindingItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Identifier
    title: str
    explanation: str
    importance: Literal["critical", "high", "medium", "low", "info"]
    category: str | None = None
    supporting_metrics: list[SupportingMetric] = Field(default_factory=list)
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)


class PotentialImpact(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: ExactNumber
    unit: Unit
    basis: str


class RecommendationItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Identifier
    title: str
    action: str
    reasoning: str
    priority: Literal["high", "medium", "low"]
    potential_impact: PotentialImpact | None = None
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)


class TransactionItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    description: str
    amount: ExactNumber = Field(ge=0)
    direction: Literal["credit", "debit"]
    category: str | None = None
    flags: list[str] = Field(default_factory=list)
    source_ref: AnalysisSourceRef | None = None


class ScenarioInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    value: ExactNumber
    unit: Unit
    calculation_id: str
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)


class ScenarioParameter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    type: Literal["number"] = "number"
    unit: Unit | None = None
    min: ExactNumber | None = None
    max: ExactNumber | None = None
    step: ExactNumber | None = None
    default: ExactNumber
    current_value: ExactNumber

    @model_validator(mode="after")
    def valid_range(self) -> Self:
        if (
            self.min is None
            or self.max is None
            or self.step is None
            or self.min > self.max
            or self.step <= 0
            or any(
                not self.min <= value <= self.max or (value - self.min) % self.step != 0
                for value in (self.default, self.current_value, self.max)
            )
        ):
            raise ValueError("Invalid scenario parameter range or step.")
        return self


class ScenarioResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str
    label: str
    value: ExactNumber
    unit: Unit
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
    id: Identifier
    markdown: str


class MetricsBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["metrics"] = "metrics"
    id: Identifier
    title: str | None = None
    items: list[MetricCard]


class ChartBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["chart"] = "chart"
    id: Identifier
    chart: ChartData


class TableBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["table"] = "table"
    id: Identifier
    table: TableData


class TransactionsBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["transactions"] = "transactions"
    id: Identifier
    title: str
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    total_count: int = Field(ge=0)
    items: list[TransactionItem]
    calculation_id: str


class ReportingPeriod(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start: date
    end: date

    @model_validator(mode="after")
    def ordered(self) -> Self:
        if self.start > self.end:
            raise ValueError("Reporting period must be ordered.")
        return self


class ScenarioBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["scenario"] = "scenario"
    id: Identifier
    title: str
    description: str
    scenario_id: Literal["total_debits", "category_debits", "recurring_debits"]
    operation: Literal["reduce_debits_percent_v1", "cancel_recurring_debits_v1"]
    target_label: str
    period: ReportingPeriod | None
    assumptions: list[str]
    verified_inputs: list[ScenarioInput]
    parameters: list[ScenarioParameter]
    formulas: list[str]
    results: list[ScenarioResult]
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_operation(self) -> Self:
        expected = {"target_spend", "current_total_debit", "current_net_cash_flow"}
        inputs = {item.key: item for item in self.verified_inputs}
        if inputs.keys() != expected or len(self.verified_inputs) != len(inputs):
            raise ValueError("Scenario must include each required input once.")
        if not 0 < inputs["target_spend"].value <= inputs["current_total_debit"].value:
            raise ValueError("Target must be a positive subset of total debits.")
        cancellation = self.scenario_id == "recurring_debits"
        if cancellation:
            if self.operation != "cancel_recurring_debits_v1" or self.parameters:
                raise ValueError("Recurring cancellation has no adjustable parameters.")
        elif self.operation != "reduce_debits_percent_v1" or len(self.parameters) != 1:
            raise ValueError("Reduction requires a single percentage parameter.")
        elif (
            self.parameters[0].key != "reduce_percent"
            or self.parameters[0].unit != "percent"
        ):
            raise ValueError("Reduction parameter must use percentage points.")
        if {result.key for result in self.results} != {
            "estimated_savings",
            "projected_total_debit",
            "projected_net_cash_flow",
        } or len(self.results) != 3:
            raise ValueError("Incomplete or duplicate scenario results.")
        if len({item.unit for item in [*self.verified_inputs, *self.results]}) != 1:
            raise ValueError("Scenario inputs and results must share a currency.")
        return self


class FindingsBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["findings"] = "findings"
    id: Identifier
    items: list[FindingItem]


class RecommendationsBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["recommendations"] = "recommendations"
    id: Identifier
    items: list[RecommendationItem]


class UnavailableBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["unavailable"] = "unavailable"
    id: Identifier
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
    health_basis: str
    overall_health: Literal["strong", "stable", "caution", "critical", "unreliable"]
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)


class SummarySection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["available", "partial", "unavailable"]
    reason: str | None = None
    methodology: str | None = None
    limitations: list[str] = Field(default_factory=list)
    metrics: list[MetricCard] = Field(default_factory=list)
    charts: list[ChartData] = Field(default_factory=list)
    tables: list[TableData] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_availability(self) -> Self:
        _check_availability(self.status, self.reason)
        return self


class PositionSection(SummarySection):
    reconciled: bool | None


class BankSections(BaseModel):
    model_config = ConfigDict(extra="forbid")
    cash_flow_trends: SummarySection
    spending_analysis: SummarySection
    recurring_payments: SummarySection
    anomalies_and_duplicates: SummarySection
    projections_and_runway: SummarySection


class BalanceSections(BaseModel):
    model_config = ConfigDict(extra="forbid")
    position_and_reconciliation: PositionSection
    asset_liability_composition: SummarySection
    liquidity_and_leverage: SummarySection


class SummaryV2Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SummaryV2Response(AIWireResponse):
    model_config = ConfigDict(extra="forbid")

    version: Literal["2.0"] = "2.0"
    workspace_id: UUID
    document_id: UUID
    document_type: DocumentType
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    generated_at: datetime
    executive_assessment: ExecutiveAssessment
    metrics: list[MetricCard] = Field(default_factory=list)
    sections: BankSections | BalanceSections
    findings: list[FindingItem] = Field(default_factory=list)
    recommendations: list[RecommendationItem] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)
    disclaimer: str = "This is not financial advice."

    @model_validator(mode="after")
    def validate_document_type(self) -> Self:
        if (self.document_type == DocumentType.BANK_STATEMENT) != isinstance(
            self.sections, BankSections
        ):
            raise ValueError("Summary sections must match the document type.")
        return self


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


class ChatV2Response(AIWireResponse):
    model_config = ConfigDict(extra="forbid")

    version: Literal["2.0"] = "2.0"
    text: str = Field(min_length=1)
    blocks: list[ResponseBlock] = Field(default_factory=list)
    suggestions: list[SuggestedAction] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    calculation_ids: list[str] = Field(default_factory=list)
    source_refs: list[AnalysisSourceRef] = Field(default_factory=list)
    disclaimer: str = "This is not financial advice."

    @model_validator(mode="after")
    def validate_blocks(self) -> Self:
        if (
            not self.text.strip()
            or not self.blocks
            or len({block.id for block in self.blocks}) != len(self.blocks)
        ):
            raise ValueError("Chat requires meaningful text and unique block IDs.")
        return self
