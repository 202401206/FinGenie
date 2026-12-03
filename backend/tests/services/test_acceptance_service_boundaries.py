"""Recovery invariants and failure boundaries missing from the full baseline."""

import asyncio
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
import pytest
from pydantic import ValidationError

from app.db.errors import WorkspaceNotFound
from app.db.parsed_read_models import ParsedDocumentContext
from app.services.recovery_models import RecoveryResult
from app.services.source_errors import (
    ParsedDocumentRejected,
    SourceConflict,
    SourceUnauthorized,
    SourceUnavailable,
)
from app.services.upload import UploadProcessingError
from app.services.upload_attempt_models import StoredUploadAttempt, UploadAttemptSummary
from app.services.upload_attempts import JournalRecoveryRepository, UploadAttemptService
from app.services.workspace_projections import build_workspace_projections
from tests.db.test_parsed_document_reads import DOCUMENT, document, workspace
from tests.db.test_upload_attempts import summary
from tests.services.test_source_storage import run_storage
from tests.services.test_upload_service import process
from tests.source_fixtures import make_attempt, reserved
from tests.upload_fixtures import UploadHarness


@pytest.mark.parametrize(
    "error,status,code",
    [
        (SourceUnauthorized, 401, "unauthorized"),
        (SourceConflict, 409, "upload_conflict"),
        (ParsedDocumentRejected, 422, "invalid_parsed_document"),
    ],
)
def test_journal_prepare_failure_prevents_reservation_and_storage(error, status, code):
    harness = UploadHarness()
    journal = SimpleNamespace(
        prepare=AsyncMock(side_effect=error("private journal details"))
    )
    with pytest.raises(UploadProcessingError) as caught:
        process(harness, attempts=journal)
    assert caught.value.status_code == status
    assert caught.value.code == code
    assert "private" not in str(caught.value)
    assert harness.calls == ["parse"]


def test_missing_owned_workspace_after_reservation_does_not_become_success():
    harness = UploadHarness(stage="reserve", error=WorkspaceNotFound())
    with pytest.raises(UploadProcessingError) as caught:
        process(harness)
    assert caught.value.status_code == 404
    assert caught.value.code == "workspace_not_found"
    assert harness.calls == ["parse", "reserve", "recover"]


@pytest.mark.parametrize(
    "case",
    [
        "conflict_without_review",
        "review_without_conflict",
        "settled_error",
        "naive_timestamp",
    ],
)
def test_journal_summary_rejects_inconsistent_or_ambiguous_state(case):
    data = summary(make_attempt(), uuid4())
    if case == "conflict_without_review":
        data["last_error_code"] = "state_conflict"
    elif case == "review_without_conflict":
        data["status"] = "needs_review"
    elif case == "settled_error":
        data.update(status="cleaned", last_error_code="cleanup_required")
    else:
        data["created_at"] = datetime(2026, 12, 3)
    with pytest.raises(ValidationError):
        UploadAttemptSummary.model_validate(data)


def test_journal_recovery_rejects_replaced_context_before_database_call():
    attempt = make_attempt()
    journal = SimpleNamespace(begin_recovery=AsyncMock())
    record = SimpleNamespace(attempt=attempt, parsed_data={"saved": "original"})
    proxy = JournalRecoveryRepository(journal, record, None)
    with pytest.raises(ValueError, match="stored attempt context"):
        asyncio.run(proxy.begin(attempt, {"saved": "replaced"}))
    journal.begin_recovery.assert_not_called()


@pytest.mark.parametrize("terminal", [False, True])
def test_recovery_with_unconfirmed_status_preserves_verified_terminal_journal(terminal):
    attempt = make_attempt()
    raw = summary(attempt, uuid4())
    raw["status"] = "cleaned" if terminal else "pending"
    record = StoredUploadAttempt(
        summary=UploadAttemptSummary.model_validate(raw),
        attempt=attempt,
        parsed_data={},
        revision=0,
    )
    journal = SimpleNamespace(
        get=AsyncMock(return_value=record),
        settle=AsyncMock(side_effect=SourceUnauthorized()),
    )
    service = UploadAttemptService(journal, None, None)
    recover = AsyncMock(
        return_value=RecoveryResult(status="pending", reason="cleanup_required")
    )
    with patch(
        "app.services.upload_attempts.UploadRecoveryService",
        return_value=SimpleNamespace(recover=recover),
    ):
        result = asyncio.run(service.recover(record.summary.attempt_id))
    if terminal:
        journal.settle.assert_not_called()
        assert result.reason == "cleanup_required"
    else:
        journal.settle.assert_awaited_once()
        assert result.status == "pending" and result.reason == "auth_required"


@pytest.mark.parametrize("body", [None, []])
def test_storage_malformed_error_body_does_not_become_success(body):
    attempt = make_attempt()
    handler = (
        (lambda request: httpx.Response(400, text="not-json"))
        if body is None
        else (lambda request: httpx.Response(400, json=body))
    )
    with pytest.raises(SourceUnavailable):
        run_storage(
            handler,
            lambda storage: storage.upload(
                reserved(attempt), b"synthetic", max_bytes=20
            ),
        )


def test_non_string_filename_is_rejected_by_the_model():
    with pytest.raises(ValidationError):
        make_attempt(original_filename=123)


def test_projection_service_rejects_wrong_saved_document_model():
    from app.db.models import WorkspaceRecord
    from app.db.parsed_read_models import ParsedBalanceSheet

    balance = ParsedBalanceSheet.model_validate(
        document("balance_sheet")["parsed_json"]
    )
    context = ParsedDocumentContext(
        WorkspaceRecord.model_validate(workspace()), DOCUMENT, balance
    )
    with pytest.raises(ValueError, match="bank statement"):
        build_workspace_projections(context)
