"""Integration pipeline tests connecting real CSV/XLSX parsers, save boundary, and projections.

Verifies:
- Multi-month statements with explicit period and inactive covered month parse correctly (CSV & XLSX).
- Quoted multiline CSV records preserve physical starting rows (not filtered table indices).
- XLSX retains worksheet names and physical row numbers.
- Boundary models (ParsedBankStatement) cleanly feed into build_bank_projections().
- End-to-end repository read and calculation pipeline through disposable SQL/RLS when available.
- Repeat reads and projections calculations are pure and do not alter financial data or storage.
- Short/partial statements remain valid uploads but are safely rejected by the projection calculator.
"""

import asyncio
import csv
import io
from copy import deepcopy
from datetime import date
from decimal import Decimal
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from openpyxl import Workbook

from app.analysis.projections import (
    CALCULATION_ID_BALANCE_PROJECTION,
    CALCULATION_ID_CASH_RUNWAY,
    CODE_INSUFFICIENT_HISTORY,
    CODE_PROJECTION_NOT_READY,
    METHOD_MONTHLY_AVERAGE_NET_FLOW,
    ProjectionUnavailable,
    build_bank_projections,
)
from app.db.parsed_models import ParsedBankStatement
from app.db.parsed_read_models import ParsedDocumentContext
from app.db.repositories.workspaces import WorkspaceRepository
from app.parsers.bank_statement.csv_parser import parse_bank_statement_csv
from app.parsers.bank_statement.xlsx_parser import parse_bank_statement_xlsx
from tests.integration.test_persistence_recovery import (
    api_database_client as api_database_client,
)
from tests.integration.test_persistence_recovery import (
    database as database,
)
from tests.integration.test_persistence_recovery import (
    helpers,
    statement_upload,
)
from tests.integration.test_workspace_dashboard_integration import (
    financial_snapshot,
)

FIXTURES_DIR = Path(__file__).resolve().parent.parent / "parsers" / "fixtures"
PROJECTION_CSV_PATH = FIXTURES_DIR / "synthetic_bank_statement_projection_history.csv"
ONE_MONTH_CSV_PATH = FIXTURES_DIR / "synthetic_bank_statement.csv"


def csv_to_xlsx_bytes(csv_bytes: bytes, sheet_name: str = "Synthetic account") -> bytes:
    """Helper to convert CSV content to XLSX bytes using openpyxl."""
    book = Workbook()
    book.active.title = sheet_name
    for row in csv.reader(io.StringIO(csv_bytes.decode("utf-8"))):
        book.active.append(row)
    output = io.BytesIO()
    book.save(output)
    book.close()
    return output.getvalue()


# -----------------------------------------------------------------------------
# Real Parser and Save Boundary Tests (Runs without external database)
# -----------------------------------------------------------------------------


def test_real_csv_statement_parses_and_feeds_projections_calculator():
    """Verify supported multi-month CSV parses through real parser into build_bank_projections."""
    csv_content = PROJECTION_CSV_PATH.read_bytes()
    doc_id = uuid4()

    # 1. Real production CSV parser
    parsed_statement = parse_bank_statement_csv(csv_content, document_id=doc_id)

    assert parsed_statement.currency == "INR"
    assert parsed_statement.period_start == date(2026, 1, 1)
    assert parsed_statement.period_end == date(2026, 3, 31)
    assert parsed_statement.opening_balance == Decimal("18000")
    assert parsed_statement.closing_balance == Decimal("9000")

    # 4 transactions across Jan (2 txs) and Mar (2 txs); Feb has 0 txs (inactive covered month)
    assert len(parsed_statement.transactions) == 4
    tx_dates = [t.date for t in parsed_statement.transactions]
    assert all(d.month in (1, 3) for d in tx_dates)
    assert not any(d.month == 2 for d in tx_dates)

    # Quoted multiline record on row 6 preserves logical row
    first_tx = parsed_statement.transactions[0]
    assert "milestone payment" in first_tx.description
    assert first_tx.source_row == 6
    assert first_tx.credit == Decimal("10000")
    assert first_tx.balance == Decimal("28000")

    # 2. Save boundary validation (ParsedBankStatement)
    dumped_data = parsed_statement.model_dump(mode="python")
    validated_model = ParsedBankStatement.model_validate(dumped_data)
    assert validated_model.currency == "INR"

    # 3. Feed into pure calculator
    projections = build_bank_projections(
        validated_model.model_dump(mode="python"), months=3
    )

    assert projections["currency"] == "INR"
    assert projections["method"] == METHOD_MONTHLY_AVERAGE_NET_FLOW
    assert projections["calculation_id"] == CALCULATION_ID_BALANCE_PROJECTION
    assert projections["history_months"] == 3
    assert projections["history_start"] == date(2026, 1, 1)
    assert projections["history_end"] == date(2026, 3, 31)
    assert projections["baseline_month"] == "2026-03"

    # Points: 9000 - 3000/mo -> 6000.00, 3000.00, 0.00
    points = projections["points"]
    assert points[0] == {
        "month": "2026-04",
        "expected_balance": Decimal("6000.00"),
    }
    assert points[1] == {
        "month": "2026-05",
        "expected_balance": Decimal("3000.00"),
    }
    assert points[2] == {
        "month": "2026-06",
        "expected_balance": Decimal("0.00"),
    }

    # Runway: 9000 / 3000 = 3.00 months
    runway = projections["runway"]
    assert runway["calculation_id"] == CALCULATION_ID_CASH_RUNWAY
    assert runway["status"] == "available"
    assert runway["value"] == Decimal("3.00")
    assert runway["reason"] is None

    # Source refs
    source_refs = projections["source_refs"]
    assert len(source_refs) == 1
    assert source_refs[0]["document_id"] == str(doc_id)
    assert source_refs[0]["sheet_name"] is None
    # Closing balance is row 10; transactions are rows 6, 7, 8, 9; period is row 3
    assert 6 in source_refs[0]["source_rows"]
    assert 10 in source_refs[0]["source_rows"]


def test_real_xlsx_statement_parses_and_preserves_sheet_name():
    """Verify supported multi-month XLSX preserves worksheet name and row numbers into calculator."""
    csv_content = PROJECTION_CSV_PATH.read_bytes()
    xlsx_content = csv_to_xlsx_bytes(csv_content, sheet_name="Corporate Checking")
    doc_id = uuid4()

    # 1. Real production XLSX parser
    parsed_statement = parse_bank_statement_xlsx(xlsx_content, document_id=doc_id)

    assert parsed_statement.currency == "INR"
    assert parsed_statement.source_metadata.sheet_name == "Corporate Checking"
    assert parsed_statement.period_start == date(2026, 1, 1)
    assert parsed_statement.period_end == date(2026, 3, 31)
    assert len(parsed_statement.transactions) == 4

    # 2. Save boundary and reader model dump
    data = parsed_statement.model_dump(mode="python")

    # 3. Pure calculator
    projections = build_bank_projections(data, months=3)

    assert projections["points"][0]["expected_balance"] == Decimal("6000.00")
    assert projections["runway"]["value"] == Decimal("3.00")
    # Sheet name is preserved in source_refs
    assert projections["source_refs"][0]["sheet_name"] == "Corporate Checking"
    assert projections["source_refs"][0]["document_id"] == str(doc_id)


def test_short_one_month_statement_is_valid_save_but_ineligible_for_projections():
    """Existing 1-month statement is valid upload/save data but safely raises insufficient_history."""
    csv_content = ONE_MONTH_CSV_PATH.read_bytes()
    doc_id = uuid4()

    parsed_statement = parse_bank_statement_csv(csv_content, document_id=doc_id)
    # Valid parse and save boundary
    assert parsed_statement.currency == "INR"
    assert parsed_statement.period_start == date(2026, 1, 1)
    assert parsed_statement.period_end == date(2026, 1, 31)

    validated = ParsedBankStatement.model_validate(
        parsed_statement.model_dump(mode="python")
    )
    assert validated.period_start == date(2026, 1, 1)

    # Calling calculator on 1-month statement raises insufficient_history
    with pytest.raises(ProjectionUnavailable) as exc_info:
        build_bank_projections(validated.model_dump(mode="python"), months=3)

    assert exc_info.value.code == CODE_INSUFFICIENT_HISTORY
    assert "three consecutive complete calendar months" in exc_info.value.message


# -----------------------------------------------------------------------------
# End-to-End Pipeline with Disposable SQL / RLS (Skipped if Node/pglite unavailable)
# -----------------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["csv", "xlsx"])
def test_uploaded_statement_reaches_calculator_and_repeat_reads_do_not_write(
    api_database_client, kind
):
    """Exercise complete upload, save boundary, RLS, repository read, and projection calculation."""
    client, server = api_database_client

    csv_content = PROJECTION_CSV_PATH.read_bytes()
    content = (
        csv_content
        if kind == "csv"
        else csv_to_xlsx_bytes(csv_content, "Synthetic account")
    )

    # Upload through real API route
    uploaded = statement_upload(
        client,
        content,
        kind=kind,
        user_type="business",
        document_type="bank_statement",
    )
    assert uploaded.status_code == 201, uploaded.text
    workspace_id = UUID(uploaded.json()["workspace"]["id"])
    doc_id = UUID(uploaded.json()["document"]["id"])

    snapshot_before = financial_snapshot(server, str(workspace_id))
    files_before = deepcopy(server.files)

    # Read back through owned repository
    async def run_read():
        async with helpers(server, "token-a") as (api_client, user):
            repo = WorkspaceRepository(api_client, user.id, "token-a")
            return await repo.get_parsed_document(workspace_id)

    context = asyncio.run(run_read())
    assert isinstance(context, ParsedDocumentContext)
    assert context.document_id == doc_id
    assert isinstance(context.parsed_json, ParsedBankStatement)

    statement_dict = context.parsed_json.model_dump(mode="python")

    # Execute pure projection calculation on loaded model
    first_proj = build_bank_projections(statement_dict, months=3)
    repeated_proj = build_bank_projections(statement_dict, months=3)

    assert first_proj == repeated_proj
    assert first_proj["currency"] == "INR"
    assert first_proj["points"][0]["expected_balance"] == Decimal("6000.00")
    assert first_proj["points"][1]["expected_balance"] == Decimal("3000.00")
    assert first_proj["points"][2]["expected_balance"] == Decimal("0.00")
    assert first_proj["runway"]["value"] == Decimal("3.00")

    if kind == "xlsx":
        assert first_proj["source_refs"][0]["sheet_name"] == "Synthetic account"
    else:
        assert first_proj["source_refs"][0]["sheet_name"] is None

    # Verify repeat calculations and reads do not modify financial tables or storage files
    snapshot_after = financial_snapshot(server, str(workspace_id))
    assert snapshot_before == snapshot_after
    assert server.files == files_before


@pytest.mark.parametrize("kind", ["csv", "xlsx"])
@pytest.mark.parametrize(
    "row,reason,allowed",
    [
        (
            b"Unknown financial adjustment,500\n",
            "insufficient_columns_for_transaction",
            False,
        ),
        (b"Unknown entry,500 adjustment,,,\n", "invalid_or_missing_date", False),
        (b"Note,500\n", "insufficient_columns_for_transaction", False),
        (
            b"Note,Statement information only\n",
            "insufficient_columns_for_transaction",
            True,
        ),
        (b"Notice,Statement information only,,,\n", "invalid_or_missing_date", True),
    ],
)
def test_saved_unresolved_rows_block_projections_but_harmless_notes_remain_supported(
    api_database_client, kind, row, reason, allowed
):
    client, server = api_database_client
    content = PROJECTION_CSV_PATH.read_bytes().replace(
        b"Closing Balance: 9000", row + b"Closing Balance: 9000", 1
    )
    if kind == "xlsx":
        content = csv_to_xlsx_bytes(content)
    uploaded = statement_upload(client, content, kind=kind, user_type="business")
    assert uploaded.status_code == 201, uploaded.text
    workspace_id = UUID(uploaded.json()["workspace"]["id"])
    document_id = uploaded.json()["document"]["id"]
    before = financial_snapshot(server, str(workspace_id))
    files_before = deepcopy(server.files)

    async def read():
        async with helpers(server, "token-a") as (api_client, user):
            repository = WorkspaceRepository(api_client, user.id, "token-a")
            return await repository.get_parsed_document(workspace_id)

    context = asyncio.run(read())
    original = context.parsed_json.model_dump(mode="python")
    preserved = next(item for item in original["unmapped"] if item["source_row"] == 10)
    # XLSX pads short rows to the sheet width, so the date check retains them.
    expected_reason = "invalid_or_missing_date" if kind == "xlsx" else reason
    assert preserved["reason"] == expected_reason
    for _ in range(2):
        if allowed:
            result = build_bank_projections(original)
            assert result["points"][0]["expected_balance"] == Decimal("6000.00")
            assert result["source_refs"][0]["document_id"] == document_id
            assert result["source_refs"][0]["sheet_name"] == (
                "Synthetic account" if kind == "xlsx" else None
            )
        else:
            with pytest.raises(ProjectionUnavailable) as error:
                build_bank_projections(original)
            assert error.value.code == CODE_PROJECTION_NOT_READY
        assert preserved in original["unmapped"]
    assert financial_snapshot(server, str(workspace_id)) == before
    assert server.files == files_before and content in server.files.values()


@pytest.mark.parametrize("kind", ["csv", "xlsx"])
def test_large_exact_amount_survives_upload_reader_and_projection(
    api_database_client, kind
):
    client, server = api_database_client
    amount = "1000000000000000000000000000000"
    content = (
        "Currency: INR,Period: 2026-01-01 to 2026-03-31\n"
        "Opening Balance: 0\nDate,Description,Debit,Credit,Balance\n"
        f"2026-01-15,Synthetic precise credit,0,{amount},{amount}\n"
        f"Closing Balance: {amount}\n"
    ).encode()
    if kind == "xlsx":
        content = csv_to_xlsx_bytes(content)
    uploaded = statement_upload(client, content, kind=kind)
    assert uploaded.status_code == 201, uploaded.text
    workspace_id = UUID(uploaded.json()["workspace"]["id"])
    before = financial_snapshot(server, str(workspace_id))

    async def read():
        async with helpers(server, "token-a") as (api_client, user):
            repository = WorkspaceRepository(api_client, user.id, "token-a")
            return await repository.get_parsed_document(workspace_id)

    context = asyncio.run(read())
    data = context.parsed_json.model_dump(mode="python")
    assert data["closing_balance"] == Decimal(amount)
    assert data["transactions"][0]["credit"] == Decimal(amount)
    result = build_bank_projections(data)
    assert result["points"][0]["expected_balance"] == Decimal(
        "1333333333333333333333333333333.33"
    )
    assert result["points"][2]["expected_balance"] == Decimal(
        "2000000000000000000000000000000.00"
    )
    assert financial_snapshot(server, str(workspace_id)) == before
    assert list(server.files.values()) == [content]
