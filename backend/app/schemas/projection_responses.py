"""Exact public projection numbers and evidence for one saved document."""

import calendar
from datetime import date
from typing import Literal, Self
from uuid import UUID

import simplejson
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.analysis_responses import AnalysisSourceRef
from app.schemas.dashboard_responses import ExactValue


class ProjectionSourceRef(AnalysisSourceRef):
    model_config = ConfigDict(extra="forbid")

    field_paths: list[str] = Field(min_length=1)


class ProjectionPoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    month: str = Field(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")
    expected_balance: ExactValue


class CashRunway(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value: ExactValue | None = Field(ge=0)
    unit: Literal["months"]
    status: Literal["available", "unavailable"]
    reason: Literal["not_depleting"] | None
    calculation_id: Literal["bank.cash_runway.v1"]
    source_refs: list[ProjectionSourceRef] = Field(min_length=1)

    @model_validator(mode="after")
    def check_availability(self) -> Self:
        if self.status == "available":
            if self.value is None or self.reason is not None:
                raise ValueError("Available runway requires a number and no reason.")
        elif self.value is not None or self.reason != "not_depleting":
            raise ValueError("Unavailable runway requires null and not_depleting.")
        return self


class WorkspaceProjectionsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workspace_id: UUID
    document_id: UUID
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    method: Literal["monthly_average_net_flow"]
    calculation_id: Literal["bank.balance_projection.v1"]
    history_months: Literal[3]
    history_start: date
    history_end: date
    baseline_month: str = Field(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")
    points: list[ProjectionPoint] = Field(min_length=1, max_length=6)
    runway: CashRunway
    assumptions: list[str] = Field(min_length=1)
    source_refs: list[ProjectionSourceRef] = Field(min_length=1)

    @model_validator(mode="after")
    def check_history_and_evidence(self) -> Self:
        start, end = self.history_start, self.history_end
        if (
            start.day != 1
            or end.day != calendar.monthrange(end.year, end.month)[1]
            or (end.year - start.year) * 12 + end.month - start.month != 2
            or self.baseline_month != f"{end.year:04d}-{end.month:02d}"
        ):
            raise ValueError("Projection history must describe three full months.")
        for index, point in enumerate(self.points, start=1):
            month_index = end.year * 12 + end.month - 1 + index
            year, month = divmod(month_index, 12)
            if point.month != f"{year:04d}-{month + 1:02d}":
                raise ValueError("Projection points must follow the baseline month.")
        references = self.source_refs + self.runway.source_refs
        if any(ref.document_id != self.document_id for ref in references):
            raise ValueError("Projection evidence must match its owned document.")
        return self

    def to_wire_json(self) -> str:
        return simplejson.dumps(
            self.model_dump(mode="python"),
            use_decimal=True,
            allow_nan=False,
            default=str,
        )
