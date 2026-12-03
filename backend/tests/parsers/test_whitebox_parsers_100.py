"""White-box unit tests targeting 100% statement and branch coverage for app/parsers/."""

from __future__ import annotations

import io
import zipfile
from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4
from xml.etree import ElementTree as ET

import openpyxl
import pytest

from app.parsers.balance_sheet import csv_parser as bs_csv
from app.parsers.balance_sheet import xlsx_parser as bs_xlsx
from app.parsers.bank_statement import csv_parser as bank_csv
from app.parsers.bank_statement import xlsx_limits
from app.parsers.bank_statement import xlsx_parser as bank_xlsx
from app.parsers.errors import (
    InvalidStatementError,
    ResourceLimitError,
    UnsupportedFormatError,
)


def _make_xlsx_bytes(setup_fn) -> bytes:
    wb = openpyxl.Workbook()
    setup_fn(wb)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _make_zip_bytes(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# 1. bank_statement/xlsx_limits.py
# ---------------------------------------------------------------------------


def test_xlsx_limits_invalid_dimension_coordinate() -> None:
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    root = ET.fromstring(
        f'<worksheet xmlns="{ns[1:-1]}"><dimension ref="A:A"/><sheetData/></worksheet>'
    )
    # Use proper XML namespace
    root = ET.fromstring(
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<dimension ref="A:A"/><sheetData/></worksheet>'
    )
    with pytest.raises(ValueError, match="Invalid worksheet coordinate"):
        xlsx_limits.check_sheet_bounds(root, max_rows=100, max_columns=20)


def test_xlsx_limits_cell_without_reference() -> None:
    root = ET.fromstring(
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        "<sheetData>"
        '<row r="1"><c t="inlineStr"><is><t>ok</t></is></c></row>'
        "</sheetData>"
        "</worksheet>"
    )
    xlsx_limits.check_sheet_bounds(root, max_rows=100, max_columns=20)


# ---------------------------------------------------------------------------
# 2. bank_statement/csv_parser.py
# ---------------------------------------------------------------------------


def test_bank_csv_period_date_invalid_values() -> None:
    assert bank_csv._parse_period_dates("2024-02-30 to 2024-03-01") is None
    assert bank_csv._parse_period_dates("31/02/2024 to 01/03/2024") is None


def test_bank_csv_parse_decimal_edge_cases() -> None:
    with pytest.raises(InvalidStatementError, match="Missing required numeric value"):
        bank_csv._parse_decimal(
            "   ", allow_negative=False, source_row=1, field_name="debit"
        )

    with pytest.raises(InvalidStatementError, match="Non-finite numeric value"):
        bank_csv._parse_decimal(
            "NaN", allow_negative=True, source_row=1, field_name="balance"
        )

    with pytest.raises(InvalidStatementError, match="Negative amount"):
        bank_csv._parse_decimal(
            "-5.00", allow_negative=False, source_row=1, field_name="debit"
        )


def test_bank_csv_helper_branches() -> None:
    # _match_header_row with only Value Date
    col_map = bank_csv._match_header_row(
        ["Value Date", "Description", "Debit", "Credit", "Balance"]
    )
    assert col_map is not None
    assert col_map["date"] == 0

    # _has_transaction_data branches: valid date, formula, valid decimal
    assert bank_csv._has_transaction_data(["2024-01-01", "Note"], col_map, 2) is True
    assert (
        bank_csv._has_transaction_data(["Note", "", "=SUM(A1:A2)"], col_map, 2) is True
    )
    assert bank_csv._has_transaction_data(["Note", "", "100.50"], col_map, 2) is True

    # _extract_key_values with empty key before colon
    assert bank_csv._extract_key_values([": ignored", "Bank: Test"]) == {"bank": "Test"}


def test_bank_csv_parse_full_branches() -> None:
    csv_text = (
        "Bank: Demo Bank\n"
        "\n"
        "Period: invalid-period\n"
        "Date,Description,Debit,Credit,Balance\n"
        ",Note row without date or amounts,,,\n"
        "2024-01-02,Salary,,1000.00,1000.00\n"
        "Closing Balance,,,,1000.00\n"
    )
    stmt = bank_csv.parse_bank_statement_csv(
        csv_text.encode("utf-8"), document_id=uuid4()
    )
    assert stmt.bank == "Demo Bank"
    assert stmt.closing_balance == Decimal("1000.00")
    assert any(u.reason == "unknown_preamble_metadata" for u in stmt.unmapped)
    assert any(u.reason == "invalid_or_missing_date" for u in stmt.unmapped)


def test_bank_csv_missing_date_with_financial_value_raises() -> None:
    csv_text = "Date,Description,Debit,Credit,Balance\n,Payment,50.00,,950.00\n"
    with pytest.raises(InvalidStatementError, match="Missing required date"):
        bank_csv.parse_bank_statement_csv(csv_text.encode("utf-8"), document_id=uuid4())


def test_bank_csv_missing_description_raises() -> None:
    csv_text = "Date,Description,Debit,Credit,Balance\n2024-01-02,,50.00,,950.00\n"
    with pytest.raises(InvalidStatementError, match="Missing transaction description"):
        bank_csv.parse_bank_statement_csv(csv_text.encode("utf-8"), document_id=uuid4())


# ---------------------------------------------------------------------------
# 3. bank_statement/xlsx_parser.py
# ---------------------------------------------------------------------------


def test_bank_xlsx_container_limits_and_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(bank_xlsx, "MAX_SOURCE_BYTES", 10)
    with pytest.raises(ResourceLimitError, match="exceeds maximum allowed limit"):
        bank_xlsx.validate_xlsx_container(b"PK\x03\x04" + b"x" * 20)
    monkeypatch.undo()

    monkeypatch.setattr(bank_xlsx, "MAX_ZIP_ENTRIES", 2)
    z_many = _make_zip_bytes({"a.txt": b"1", "b.txt": b"2", "c.txt": b"3"})
    with pytest.raises(ResourceLimitError, match="too many entries"):
        bank_xlsx.validate_xlsx_container(z_many)
    monkeypatch.undo()

    # Missing workbook structure
    z_no_wb = _make_zip_bytes({"foo.txt": b"hello"})
    with pytest.raises(UnsupportedFormatError, match="missing workbook structure"):
        bank_xlsx.validate_xlsx_container(z_no_wb)

    # BadZipFile
    with pytest.raises(
        UnsupportedFormatError, match="Malformed or corrupted XLSX file"
    ):
        bank_xlsx.validate_xlsx_container(b"PK\x03\x04not-a-zip")

    # Invalid XML in xl/worksheets/sheet1.xml
    z_bad_xml = _make_zip_bytes(
        {
            "[Content_Types].xml": b"<Types/>",
            "xl/worksheets/sheet1.xml": b"<worksheet><broken",
        }
    )
    with pytest.raises(
        UnsupportedFormatError, match="Invalid XLSX worksheet structure"
    ):
        bank_xlsx.validate_xlsx_container(z_bad_xml)


def test_bank_xlsx_cell_helpers() -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None

    # Formula string in non-f cell
    c_formula = ws.cell(row=1, column=1, value="=1+1")
    c_formula.data_type = "s"
    assert bank_xlsx._cell_is_formula(c_formula) is True

    # Empty cell to decimal
    c_empty = ws.cell(row=1, column=2, value="")
    with pytest.raises(InvalidStatementError, match="Missing required numeric value"):
        bank_xlsx._cell_to_decimal(
            c_empty, allow_negative=False, source_row=1, field_name="debit"
        )

    # Negative int when allow_negative=False
    c_neg_int = ws.cell(row=1, column=3, value=-10)
    with pytest.raises(InvalidStatementError, match="Negative amount not allowed"):
        bank_xlsx._cell_to_decimal(
            c_neg_int, allow_negative=False, source_row=1, field_name="debit"
        )

    # Non-finite float
    c_nan = ws.cell(row=1, column=4, value=float("nan"))
    with pytest.raises(InvalidStatementError, match="Non-finite value"):
        bank_xlsx._cell_to_decimal(
            c_nan, allow_negative=True, source_row=1, field_name="balance"
        )

    # Negative float when allow_negative=False
    c_neg_float = ws.cell(row=1, column=5, value=-2.5)
    with pytest.raises(InvalidStatementError, match="Negative amount not allowed"):
        bank_xlsx._cell_to_decimal(
            c_neg_float, allow_negative=False, source_row=1, field_name="debit"
        )

    # _cell_to_date with formula and plain date
    with pytest.raises(
        InvalidStatementError, match="Formulas are not supported in date cells"
    ):
        bank_xlsx._cell_to_date(c_formula, source_row=1)

    c_date = ws.cell(row=1, column=6, value=date(2024, 5, 1))
    # openpyxl stores date as datetime; force plain date on cell
    c_date._value = date(2024, 5, 1)
    assert bank_xlsx._cell_to_date(c_date, source_row=1) == date(2024, 5, 1)


def test_bank_xlsx_load_workbook_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    content = _make_xlsx_bytes(lambda wb: None)
    monkeypatch.setattr(
        bank_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("boom")),
    )
    with pytest.raises(UnsupportedFormatError, match="Unable to read XLSX workbook"):
        bank_xlsx.parse_bank_statement_xlsx(content, document_id=uuid4())


def test_bank_xlsx_sheet_limits_and_empty_sheet(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def setup(wb):
        ws1 = wb.active
        ws1.title = "Empty"
        ws2 = wb.create_sheet("Stmt")
        ws2.append(["Date", "Description", "Debit", "Credit", "Balance"])
        ws2.append(["2024-01-01", "Deposit", "", "100.00", "100.00"])

    content = _make_xlsx_bytes(setup)

    # Exceed MAX_WORKSHEET_ROWS on parse_bank_statement_xlsx (line 226)
    monkeypatch.setattr(bank_xlsx, "validate_xlsx_container", lambda c: None)
    monkeypatch.setattr(bank_xlsx, "MAX_WORKSHEET_ROWS", 1)
    with pytest.raises(ResourceLimitError, match="exceed processing limits"):
        bank_xlsx.parse_bank_statement_xlsx(content, document_id=uuid4())
    monkeypatch.undo()

    # Empty sheet (max_row == 0) skipped when mocked, plus normal parse
    real_load = openpyxl.load_workbook

    def fake_load(*args, **kwargs):
        wb = real_load(*args, **kwargs)
        wb.worksheets[0]._current_row = 0
        # Patch max_row property via a wrapper or SimpleNamespace for sheet 0
        return wb

    # Instead of mutating openpyxl internal, test max_row == 0 using a lightweight fake workbook
    fake_empty_sheet = SimpleNamespace(title="Empty", max_row=0, max_column=0)
    real_wb = real_load(io.BytesIO(content), data_only=False)
    fake_wb = SimpleNamespace(worksheets=[fake_empty_sheet, real_wb.worksheets[1]])
    monkeypatch.setattr(bank_xlsx.openpyxl, "load_workbook", lambda *a, **kw: fake_wb)
    stmt = bank_xlsx.parse_bank_statement_xlsx(content, document_id=uuid4())
    assert len(stmt.transactions) == 1


def test_bank_xlsx_preamble_footer_blank_and_limits(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def setup(wb):
        ws = wb.active
        ws.append(["Period", "bad-period"])
        ws.append(["Branch", "Main", "Extra"])
        ws.append(["SingleNote"])
        ws.append([])  # blank row
        ws.append(["Date", "Description", "Debit", "Credit", "Balance"])
        ws.append(["2024-01-01", "Deposit", "", "500.00", "500.00"])
        ws.append(["Closing Balance", "", "", "", "500.00"])

    content = _make_xlsx_bytes(setup)
    stmt = bank_xlsx.parse_bank_statement_xlsx(content, document_id=uuid4())
    assert stmt.closing_balance == Decimal("500.00")
    assert (
        len([u for u in stmt.unmapped if u.reason == "unknown_preamble_metadata"]) == 3
    )

    # Test row exceeding MAX_COLUMNS inside iter_rows (line 264)
    class FakeCell:
        def __init__(self, value=None, data_type="s"):
            self.value = value
            self.data_type = data_type

    class FakeWideSheet:
        title = "Stmt"
        max_row = 2
        max_column = 5

        def iter_rows(self, max_row=None, values_only=False):
            header = [
                FakeCell(v)
                for v in ("Date", "Description", "Debit", "Credit", "Balance")
            ]
            wide = [FakeCell(v) for v in ("2024-01-01", "Tx", "", "10", "10", "Extra")]
            rows = [header, wide]
            return rows[:max_row] if max_row else rows

    monkeypatch.setattr(bank_xlsx, "MAX_COLUMNS", 5)
    monkeypatch.setattr(bank_xlsx, "validate_xlsx_container", lambda c: None)
    monkeypatch.setattr(
        bank_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(worksheets=[FakeWideSheet()]),
    )
    with pytest.raises(ResourceLimitError, match="exceeds maximum allowed columns"):
        bank_xlsx.parse_bank_statement_xlsx(b"dummy", document_id=uuid4())
    monkeypatch.undo()

    # Test MAX_TRANSACTION_ROWS exceeded
    def setup_two_tx(wb):
        ws = wb.active
        ws.append(["Date", "Description", "Debit", "Credit", "Balance"])
        ws.append(["2024-01-01", "Tx 1", "", "10.00", "10.00"])
        ws.append(["2024-01-02", "Tx 2", "", "10.00", "20.00"])

    content2 = _make_xlsx_bytes(setup_two_tx)
    monkeypatch.setattr(bank_xlsx, "MAX_TRANSACTION_ROWS", 1)
    with pytest.raises(
        ResourceLimitError, match="exceeds maximum allowed transaction limit"
    ):
        bank_xlsx.parse_bank_statement_xlsx(content2, document_id=uuid4())


def test_bank_xlsx_short_rows_and_validation_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeCell:
        def __init__(self, value=None, data_type="s"):
            self.value = value
            self.data_type = data_type

    class FakeSheet:
        title = "Stmt"
        max_row = 10
        max_column = 5

        def __init__(self, rows):
            self._rows = rows

        def iter_rows(self, max_row=None, values_only=False):
            return self._rows[:max_row] if max_row else self._rows

    header = [
        FakeCell(v) for v in ("Date", "Description", "Debit", "Credit", "Balance")
    ]

    # 1. Short row without transaction data (colon split, plain single cell, multi-cell)
    sheet_notes = FakeSheet(
        [
            header,
            [FakeCell("Note: hello")],
            [FakeCell("Plain note")],
            [FakeCell("Key"), FakeCell("Val")],
            [
                FakeCell("2024-01-01"),
                FakeCell("OK"),
                FakeCell(None),
                FakeCell(10),
                FakeCell(10),
            ],
        ]
    )
    monkeypatch.setattr(bank_xlsx, "validate_xlsx_container", lambda c: None)
    monkeypatch.setattr(
        bank_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(worksheets=[sheet_notes]),
    )
    stmt = bank_xlsx.parse_bank_statement_xlsx(b"dummy", document_id=uuid4())
    assert len(stmt.unmapped) == 3

    # 2. Short row WITH transaction data -> InvalidStatementError
    sheet_short_tx = FakeSheet([header, [FakeCell("2024-01-01"), FakeCell("Tx")]])
    monkeypatch.setattr(
        bank_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(worksheets=[sheet_short_tx]),
    )
    with pytest.raises(
        InvalidStatementError, match="Missing required transaction columns"
    ):
        bank_xlsx.parse_bank_statement_xlsx(b"dummy", document_id=uuid4())

    # 3. Invalid date with bool in debit_cell -> re-raises InvalidStatementError
    sheet_bool = FakeSheet(
        [
            header,
            [
                FakeCell("bad-date"),
                FakeCell("Tx"),
                FakeCell(True),
                FakeCell(None),
                FakeCell(None),
            ],
        ]
    )
    monkeypatch.setattr(
        bank_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(worksheets=[sheet_bool]),
    )
    with pytest.raises(InvalidStatementError, match="Invalid date format"):
        bank_xlsx.parse_bank_statement_xlsx(b"dummy", document_id=uuid4())

    # 4. Both debit and credit empty -> InvalidStatementError
    sheet_no_mov = FakeSheet(
        [
            header,
            [
                FakeCell("2024-01-01"),
                FakeCell("Tx"),
                FakeCell(None),
                FakeCell(""),
                FakeCell(100),
            ],
        ]
    )
    monkeypatch.setattr(
        bank_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(worksheets=[sheet_no_mov]),
    )
    with pytest.raises(InvalidStatementError, match="neither debit nor credit"):
        bank_xlsx.parse_bank_statement_xlsx(b"dummy", document_id=uuid4())

    # 5. Missing description -> InvalidStatementError
    sheet_no_desc = FakeSheet(
        [
            header,
            [
                FakeCell("2024-01-01"),
                FakeCell(""),
                FakeCell(10),
                FakeCell(None),
                FakeCell(90),
            ],
        ]
    )
    monkeypatch.setattr(
        bank_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(worksheets=[sheet_no_desc]),
    )
    with pytest.raises(InvalidStatementError, match="Missing transaction description"):
        bank_xlsx.parse_bank_statement_xlsx(b"dummy", document_id=uuid4())


# ---------------------------------------------------------------------------
# 4. balance_sheet/xlsx_parser.py
# ---------------------------------------------------------------------------


def test_bs_xlsx_cell_helpers() -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None

    c_formula = ws.cell(row=1, column=1, value="=A1")
    with pytest.raises(
        InvalidStatementError, match="Formulas are not supported in financial cells"
    ):
        bs_xlsx._xlsx_cell_to_decimal(c_formula, source_row=1, field_name="cash")

    c_nan = ws.cell(row=1, column=2, value=float("nan"))
    with pytest.raises(InvalidStatementError, match="Non-finite numeric value"):
        bs_xlsx._xlsx_cell_to_decimal(c_nan, source_row=1, field_name="cash")

    c_str = ws.cell(row=1, column=3, value="1,250.50")
    assert bs_xlsx._xlsx_cell_to_decimal(
        c_str, source_row=1, field_name="cash"
    ) == Decimal("1250.50")

    # _xlsx_cell_to_date branches
    with pytest.raises(
        InvalidStatementError, match="Formulas are not supported in date cells"
    ):
        bs_xlsx._xlsx_cell_to_date(c_formula, source_row=1)

    c_empty = ws.cell(row=1, column=4, value="")
    with pytest.raises(InvalidStatementError, match="Missing required reporting date"):
        bs_xlsx._xlsx_cell_to_date(c_empty, source_row=1)

    c_dt = ws.cell(row=1, column=5, value=datetime(2024, 3, 31, 12, 0))
    assert bs_xlsx._xlsx_cell_to_date(c_dt, source_row=1) == date(2024, 3, 31)

    c_d = ws.cell(row=1, column=6, value=date(2024, 3, 31))
    c_d._value = date(2024, 3, 31)
    assert bs_xlsx._xlsx_cell_to_date(c_d, source_row=1) == date(2024, 3, 31)

    c_ds = ws.cell(row=1, column=7, value="2024-03-31")
    assert bs_xlsx._xlsx_cell_to_date(c_ds, source_row=1) == date(2024, 3, 31)


def test_bs_xlsx_load_and_sheet_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    content = _make_xlsx_bytes(
        lambda wb: (
            wb.active.append(["Reporting Date", "2024-12-31"]),
            wb.active.append(["Particulars", "Amount"]),
            wb.active.append(["Total Assets", 100]),
        )
    )

    monkeypatch.setattr(
        bs_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("bad")),
    )
    with pytest.raises(UnsupportedFormatError, match="Unable to read XLSX workbook"):
        bs_xlsx.parse_balance_sheet_xlsx(content, document_id=uuid4())
    monkeypatch.undo()

    monkeypatch.setattr(bs_xlsx, "MAX_WORKSHEET_ROWS", 1)
    with pytest.raises(ResourceLimitError, match="exceed processing limits"):
        bs_xlsx.parse_balance_sheet_xlsx(content, document_id=uuid4())
    monkeypatch.undo()

    monkeypatch.setattr(bs_xlsx, "MAX_ROWS", 1)
    with pytest.raises(ResourceLimitError, match="exceeds 1 row limit"):
        bs_xlsx.parse_balance_sheet_xlsx(content, document_id=uuid4())
    monkeypatch.undo()

    # Test row exceeding MAX_COLUMNS inside iter_rows (line 213)
    class FakeCell:
        def __init__(self, row, value=None):
            self.row = row
            self.value = value
            self.data_type = "s"

    class FakeWideSheet:
        title = "BS"
        max_row = 2
        max_column = 2

        def iter_rows(self, max_row=None, values_only=False):
            rows = [
                [FakeCell(1, "Particulars"), FakeCell(1, "Amount")],
                [FakeCell(2, "Cash"), FakeCell(2, 100), FakeCell(2, "Extra")],
            ]
            return rows[:max_row] if max_row else rows

    monkeypatch.setattr(bs_xlsx, "MAX_COLUMNS", 2)
    monkeypatch.setattr(bs_xlsx, "validate_xlsx_container", lambda c: None)
    monkeypatch.setattr(
        bs_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(
            worksheets=[FakeWideSheet()], close=lambda: None
        ),
    )
    with pytest.raises(ResourceLimitError, match="column count exceeds 2 limit"):
        bs_xlsx.parse_balance_sheet_xlsx(b"dummy", document_id=uuid4())


def test_bs_xlsx_empty_sheet_and_preamble_and_missing_date(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def setup(wb):
        ws = wb.active
        ws.append(["Auditor", "KPMG"])
        ws.append(["Unaudited Draft"])
        ws.append([])
        ws.append(["Particulars", "Amount"])
        ws.append(["Total Assets", 100])

    content = _make_xlsx_bytes(setup)
    real_wb = openpyxl.load_workbook(io.BytesIO(content), data_only=False)
    fake_empty = SimpleNamespace(title="Empty", max_row=0, max_column=0)
    fake_wb = SimpleNamespace(
        worksheets=[fake_empty, real_wb.worksheets[0]], close=lambda: None
    )
    monkeypatch.setattr(bs_xlsx.openpyxl, "load_workbook", lambda *a, **kw: fake_wb)

    with pytest.raises(
        InvalidStatementError,
        match="Missing required reporting date in statement preamble",
    ):
        bs_xlsx.parse_balance_sheet_xlsx(content, document_id=uuid4())


def test_bs_xlsx_layout_b_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    # Layout B with 4-digit year header, no note column, blank row after header
    def setup_year(wb):
        ws = wb.active
        ws.append(["Auditor", "KPMG"])
        ws.append(["Unaudited Draft"])
        ws.append(["Reporting Date", "2024-12-31"])
        ws.append(["Particulars", "2024", "2023"])
        ws.append(["", "", ""])
        ws.append(["Total Assets", 200, 150])

    content_year = _make_xlsx_bytes(setup_year)
    bs = bs_xlsx.parse_balance_sheet_xlsx(content_year, document_id=uuid4())
    assert bs.assets.total == Decimal("200")

    # Layout B with Note column populated on an otherwise empty row (line 384)
    def setup_note_only(wb):
        ws = wb.active
        ws.append(["Reporting Date", "2024-12-31"])
        ws.append(["Particulars", "Note", "2024-12-31", "2023-12-31"])
        ws.append(["", "1", "", ""])
        ws.append(["Total Assets", "", 200, 150])

    content_note = _make_xlsx_bytes(setup_note_only)
    bs2 = bs_xlsx.parse_balance_sheet_xlsx(content_note, document_id=uuid4())
    assert bs2.assets.total == Decimal("200")

    # Layout B missing reporting_date before header
    content_no_date = _make_xlsx_bytes(
        lambda wb: (
            wb.active.append(["Particulars", "2024", "2023"]),
            wb.active.append(["Total Assets", 200, 150]),
        )
    )
    with pytest.raises(InvalidStatementError, match="Missing required reporting date"):
        bs_xlsx.parse_balance_sheet_xlsx(content_no_date, document_id=uuid4())

    # Layout B reporting_date not found among columns
    content_mismatch = _make_xlsx_bytes(
        lambda wb: (
            wb.active.append(["Reporting Date", "2025-12-31"]),
            wb.active.append(["Particulars", "2024", "2023"]),
            wb.active.append(["Total Assets", 200, 150]),
        )
    )
    with pytest.raises(
        InvalidStatementError, match="not found among statement columns"
    ):
        bs_xlsx.parse_balance_sheet_xlsx(content_mismatch, document_id=uuid4())

    # Defensive branches: duplicate matches in Layout B & unknown layout_kind & short prior row
    class FakeCell:
        def __init__(self, row, value=None):
            self.row = row
            self.value = value
            self.data_type = "s"

    class FakeSheet:
        title = "S"
        max_row = 3
        max_column = 3

        def __init__(self, rows):
            self._rows = rows

        def iter_rows(self, max_row=None, values_only=False):
            return self._rows

    # Duplicate matches via _find_sheet_headers mock
    sheet_dup = FakeSheet(
        [
            [FakeCell(1, "Reporting Date"), FakeCell(1, "2024-12-31")],
            [FakeCell(2, "Particulars"), FakeCell(2, "2024"), FakeCell(2, "2024")],
        ]
    )
    monkeypatch.setattr(bs_xlsx, "validate_xlsx_container", lambda c: None)
    monkeypatch.setattr(
        bs_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(worksheets=[sheet_dup], close=lambda: None),
    )
    monkeypatch.setattr(
        bs_xlsx,
        "_find_sheet_headers",
        lambda s: (
            2,
            "B",
            {
                "particulars_col": 0,
                "note_col": None,
                "dated_cols": [
                    (date(2024, 1, 1), 1, "2024"),
                    (date(2024, 1, 1), 2, "2024"),
                ],
            },
        ),
    )
    with pytest.raises(
        InvalidStatementError, match="Duplicate period columns matching"
    ):
        bs_xlsx.parse_balance_sheet_xlsx(b"dummy", document_id=uuid4())

    # Unknown layout_kind ("C")
    sheet_c = FakeSheet(
        [
            [FakeCell(1, "Reporting Date"), FakeCell(1, "2024-12-31")],
            [FakeCell(2, "Particulars"), FakeCell(2, "Amount")],
        ]
    )
    monkeypatch.setattr(
        bs_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(worksheets=[sheet_c], close=lambda: None),
    )
    monkeypatch.setattr(bs_xlsx, "_find_sheet_headers", lambda s: (2, "C", {}))
    bs_c = bs_xlsx.parse_balance_sheet_xlsx(b"dummy", document_id=uuid4())
    assert bs_c.reporting_date == date(2024, 12, 31)

    # Layout B with short row (p_idx >= len(row))
    sheet_short_b = FakeSheet(
        [
            [FakeCell(1, "Reporting Date"), FakeCell(1, "2024-12-31")],
            [FakeCell(2, "Particulars"), FakeCell(2, "2024"), FakeCell(2, "2023")],
            [FakeCell(3, "Total Assets"), FakeCell(3, 100)],
        ]
    )
    monkeypatch.setattr(
        bs_xlsx.openpyxl,
        "load_workbook",
        lambda *a, **kw: SimpleNamespace(
            worksheets=[sheet_short_b], close=lambda: None
        ),
    )
    monkeypatch.setattr(
        bs_xlsx,
        "_find_sheet_headers",
        lambda s: (
            2,
            "B",
            {
                "particulars_col": 0,
                "note_col": None,
                "dated_cols": [
                    (date(2024, 1, 1), 1, "2024"),
                    (date(2023, 1, 1), 2, "2023"),
                ],
            },
        ),
    )
    bs_short = bs_xlsx.parse_balance_sheet_xlsx(b"dummy", document_id=uuid4())
    assert bs_short.assets.total == Decimal("100")


# ---------------------------------------------------------------------------
# 5. balance_sheet/csv_parser.py
# ---------------------------------------------------------------------------


def test_bs_csv_primitive_helpers(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(InvalidStatementError, match="Missing required numeric value"):
        bs_csv._parse_decimal("", source_row=1, field_name="cash")

    with pytest.raises(InvalidStatementError, match="Formula found in cell"):
        bs_csv._parse_decimal("=1+1", source_row=1, field_name="cash")

    with pytest.raises(InvalidStatementError, match="Non-finite numeric value"):
        bs_csv._parse_decimal("NaN", source_row=1, field_name="cash")

    with pytest.raises(InvalidStatementError, match="Missing required reporting date"):
        bs_csv._parse_date("", source_row=1)

    assert bs_csv._try_parse_header_period("") is None
    assert bs_csv._try_parse_header_date("") is None
    assert bs_csv._try_parse_header_date("2024-03-31") == date(2024, 3, 31)
    assert bs_csv._try_parse_header_date("2024") == date(2024, 1, 1)
    # Defensive ValueError in _try_parse_header_period and unknown kind in _try_parse_header_date
    monkeypatch.setattr(bs_csv.re, "fullmatch", lambda p, s: True)
    assert bs_csv._try_parse_header_period("abcd") is None
    monkeypatch.undo()
    monkeypatch.setattr(bs_csv, "_try_parse_header_period", lambda c: ("other", "x"))
    assert bs_csv._try_parse_header_date("x") is None
    monkeypatch.undo()

    # _extract_key_values empty key before colon
    assert bs_csv._extract_key_values([": val", "Company: Acme"]) == [
        ("company", "Acme", 1)
    ]


def test_bs_csv_header_match_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(InvalidStatementError, match="Duplicate particulars column"):
        bs_csv._match_layout_a_header(["Particulars", "Description", "Amount"])

    with pytest.raises(InvalidStatementError, match="Duplicate amount column"):
        bs_csv._match_layout_a_header(["Particulars", "Amount", "Value"])

    with pytest.raises(InvalidStatementError, match="Unexpected populated column"):
        bs_csv._match_layout_a_header(["Particulars", "Amount", "Extra"])

    with pytest.raises(InvalidStatementError, match="Duplicate particulars column"):
        bs_csv._match_layout_b_header(["Particulars", "Description", "2024", "2023"])

    with pytest.raises(InvalidStatementError, match="Duplicate note column"):
        bs_csv._match_layout_b_header(["Particulars", "Note", "Notes", "2024", "2023"])

    with pytest.raises(
        InvalidStatementError, match="Ambiguous overlapping period column"
    ):
        bs_csv._match_layout_b_header(["Particulars", "2024", "2024-12-31"])

    assert bs_csv._match_layout_b_header(["Particulars", "Note", "2024"]) is None

    with pytest.raises(InvalidStatementError, match="Unexpected populated column"):
        bs_csv._match_layout_b_header(["Extra", "Particulars", "2024", "2023"])

    # Defensive unknown kind in _match_layout_b_header
    monkeypatch.setattr(
        bs_csv,
        "_try_parse_header_period",
        lambda c: ("other", c) if c in ("2024", "2023") else None,
    )
    assert bs_csv._match_layout_b_header(["Particulars", "2024", "2023"]) is None


def test_bs_csv_metadata_accumulator_empty_and_idempotent() -> None:
    acc = bs_csv.MetadataAccumulator()
    acc.record_company("   ", 1)
    assert acc.company is None
    acc.record_company("Acme", 1)
    acc.record_company("Acme", 2)
    assert acc.company == "Acme"
    acc.record_reporting_date("   ", 3)
    assert acc.reporting_date is None


def test_bs_csv_state_machine_sections_and_unrecognized() -> None:
    src: dict = {}
    unmapped: list = []
    tracker = bs_csv.ScalarTracker(src, unmapped)
    sm = bs_csv.TableStateMachine(tracker, unmapped, src)

    # Unrecognized item when current_section is neither equity, assets, nor liabilities (929->exit)
    sm.current_section = "other"
    sm.process_row(
        raw_label="Mystery",
        value=Decimal("10"),
        is_amount_blank=False,
        raw_amount_str="10",
        prior_values=[],
        row_idx=1,
    )

    # Assets root heading
    sm.process_row(
        raw_label="Assets",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[],
        row_idx=2,
    )
    assert sm.current_section == "assets"

    # Unrecognized asset with blank current value + prior value (hits 917->926)
    sm.process_row(
        raw_label="Custom Asset",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[("2023", "50")],
        row_idx=3,
    )

    # Liabilities root heading, unrecognized financial item, unrecognized note, and prior-only
    sm.process_row(
        raw_label="Liabilities",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[],
        row_idx=4,
    )
    sm.process_row(
        raw_label="Custom Liab",
        value=Decimal("20"),
        is_amount_blank=False,
        raw_amount_str="20",
        prior_values=[],
        row_idx=5,
    )
    sm.process_row(
        raw_label="Liab Note",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[],
        row_idx=6,
    )
    sm.process_row(
        raw_label="Liab Prior Only",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[("2023", "15")],
        row_idx=7,
    )

    # Equity section: unrecognized financial item, unrecognized note, and prior-only
    sm.process_row(
        raw_label="Equity",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[],
        row_idx=8,
    )
    sm.process_row(
        raw_label="Custom Equity",
        value=Decimal("30"),
        is_amount_blank=False,
        raw_amount_str="30",
        prior_values=[],
        row_idx=9,
    )
    sm.process_row(
        raw_label="Equity Note",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[],
        row_idx=10,
    )
    sm.process_row(
        raw_label="Equity Prior Only",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[("2023", "25")],
        row_idx=11,
    )

    assert any(u.reason == "unrecognized_financial_item" for u in unmapped)
    assert any(u.reason == "unrecognized_note" for u in unmapped)


def test_bs_csv_section_heading_defensive_branch(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    src: dict = {}
    unmapped: list = []
    tracker = bs_csv.ScalarTracker(src, unmapped)
    sm = bs_csv.TableStateMachine(tracker, unmapped, src)
    monkeypatch.setitem(bs_csv.SECTION_HEADINGS, "custom_root", {"custom heading"})
    sm.process_row(
        raw_label="Custom Heading",
        value=None,
        is_amount_blank=True,
        raw_amount_str="",
        prior_values=[],
        row_idx=1,
    )


def test_bs_csv_parse_full_and_error_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    # Cell exceeding MAX_CELL_CHARS
    monkeypatch.setattr(bs_csv, "MAX_CELL_CHARS", 5)
    with pytest.raises(ResourceLimitError, match="CSV cell length exceeds limit"):
        bs_csv.parse_balance_sheet_csv(b"Particulars,Amount\n", document_id=uuid4())
    monkeypatch.undo()

    # Empty row + Layout B with 4-digit year + Note-only row
    csv_ok = (
        "Reporting Date,2024-12-31\n"
        "\n"
        "Particulars,Note,2024,2023\n"
        ",1,,\n"
        "Total Assets,,100,90\n"
    )
    bs = bs_csv.parse_balance_sheet_csv(csv_ok.encode("utf-8"), document_id=uuid4())
    assert bs.assets.total == Decimal("100")

    # Layout B missing reporting date
    csv_no_date = "Particulars,2024,2023\nTotal Assets,100,90\n"
    with pytest.raises(InvalidStatementError, match="Missing required reporting date"):
        bs_csv.parse_balance_sheet_csv(csv_no_date.encode("utf-8"), document_id=uuid4())

    # Layout B formula in prior column
    csv_prior_formula = (
        "Reporting Date,2024-12-31\nParticulars,2024,2023\nTotal Assets,100,=90\n"
    )
    with pytest.raises(InvalidStatementError, match="Formula found in cell"):
        bs_csv.parse_balance_sheet_csv(
            csv_prior_formula.encode("utf-8"), document_id=uuid4()
        )

    # Layout B duplicate matches defensive branch
    monkeypatch.setattr(
        bs_csv,
        "_match_layout_b_header",
        lambda r: (
            {
                "particulars_col": 0,
                "note_col": None,
                "dated_cols": [
                    (date(2024, 1, 1), 1, "2024"),
                    (date(2024, 1, 1), 2, "2024"),
                ],
            }
            if r[0] == "Particulars"
            else None
        ),
    )
    with pytest.raises(
        InvalidStatementError, match="Duplicate period columns matching"
    ):
        bs_csv.parse_balance_sheet_csv(
            b"Reporting Date,2024-12-31\nParticulars,2024,2024\n",
            document_id=uuid4(),
        )
