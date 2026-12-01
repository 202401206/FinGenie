"""Request models for API endpoints."""

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(
        ...,
        strict=True,
        min_length=1,
        max_length=2000,
        description="One nonblank question, at most 2,000 Python Unicode characters. Chat is stateless.",
    )

    @field_validator("message")
    @classmethod
    def require_nonblank_message(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Message must contain non-whitespace characters.")
        # Keep the submitted text so the length limit applies before engine cleanup.
        return value
