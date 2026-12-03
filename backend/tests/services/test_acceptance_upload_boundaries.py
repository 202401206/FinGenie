"""Container and size-boundary cases for the actual upload validator."""

from dataclasses import replace
from xml.etree.ElementTree import fromstring

import pytest

from app.services.upload_validation import (
    DEFAULT_POLICY,
    SHEET_NS,
    UploadValidationError,
    inspect_sheet,
    inspect_xlsx,
    validate_file_metadata,
)
from tests.services.test_upload_validation import edit_zip, xlsx

XML_NAMESPACE = SHEET_NS.strip("{}")


def test_filename_over_metadata_limit_is_rejected():
    with pytest.raises(UploadValidationError) as caught:
        validate_file_metadata("x" * 252 + ".csv", "text/csv")
    assert caught.value.status_code == 422


@pytest.mark.parametrize(
    "member", ["[Content_Types].xml", "xl/workbook.xml", "xl/_rels/workbook.xml.rels"]
)
def test_xlsx_required_parts_require_their_declared_xml_roots(member):
    content = edit_zip(xlsx(), {member: b"<unexpected/>"})
    with pytest.raises(UploadValidationError) as caught:
        inspect_xlsx(content, DEFAULT_POLICY)
    assert caught.value.status_code == 422


def test_xlsx_content_types_must_identify_a_workbook():
    types = b'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/other.xml" ContentType="unknown"/></Types>'
    with pytest.raises(UploadValidationError):
        inspect_xlsx(edit_zip(xlsx(), {"[Content_Types].xml": types}), DEFAULT_POLICY)


def test_optional_non_xml_assets_and_empty_members_are_not_parsed_as_xml():
    content = edit_zip(
        xlsx(),
        {
            "xl/media/synthetic.png": b"synthetic-non-XML-asset",
            "optional-empty.xml": b"",
        },
    )
    inspect_xlsx(content, DEFAULT_POLICY)


def test_empty_worksheet_rows_are_not_populated_records():
    sheet = fromstring(
        f'<worksheet xmlns="{XML_NAMESPACE}"><sheetData><row r="1"/></sheetData></worksheet>'
    )
    assert inspect_sheet(sheet, DEFAULT_POLICY) is False


@pytest.mark.parametrize("duplicated", ["cells", "rows"])
def test_duplicate_coordinates_cannot_bypass_record_or_column_caps(duplicated):
    cell = '<c r="A1"><v>1</v></c>'
    row = f'<row r="1">{cell}</row>'
    rows = f'<row r="1">{cell}{cell}</row>' if duplicated == "cells" else row + row
    sheet = fromstring(
        f'<worksheet xmlns="{XML_NAMESPACE}"><sheetData>{rows}</sheetData></worksheet>'
    )
    policy = replace(DEFAULT_POLICY, max_records=1, max_columns=1)
    with pytest.raises(UploadValidationError) as caught:
        inspect_sheet(sheet, policy)
    assert caught.value.code == "file_resource_limit"


def test_nonconforming_reader_cannot_return_more_than_the_requested_bound():
    import asyncio

    from app.services.upload_validation import read_bounded

    class InvalidReader:
        async def read(self, size):
            return b"x" * (size + 1)

    with pytest.raises(UploadValidationError) as caught:
        asyncio.run(read_bounded(InvalidReader(), DEFAULT_POLICY))
    assert caught.value.status_code == 422


def test_actual_expansion_guard_survives_inconsistent_archive_metadata(monkeypatch):
    """White-box archive-adapter fault, not a claim about normal ZipFile output."""
    import copy
    import io
    from zipfile import ZipFile

    class MisreportedArchive:
        def __init__(self, content):
            self.original = ZipFile(io.BytesIO(content))

        def __enter__(self):
            return self

        def __exit__(self, *args):
            self.original.close()

        def infolist(self):
            members = [copy.copy(member) for member in self.original.infolist()]
            for member in members:
                member.file_size = 0
            return members

        def open(self, member):
            return self.original.open(member.filename)

    content = xlsx()
    monkeypatch.setattr(
        "app.services.upload_validation.ZipFile",
        lambda *args: MisreportedArchive(content),
    )
    with pytest.raises(UploadValidationError) as caught:
        inspect_xlsx(content, replace(DEFAULT_POLICY, max_expanded_bytes=100))
    assert caught.value.code == "file_resource_limit"
