"""Check both Number Guards against analyzed and parsed bank statements."""

import csv
import json
from datetime import date
from decimal import Decimal
from io import BytesIO, StringIO
from uuid import UUID

import pytest
from openpyxl import Workbook

from app.ai.analysis_evidence import build_analysis_evidence
from app.ai.claim_guard import verify_analysis_claims_response
from app.ai.number_guard import verify_tool_results_text
from app.analysis import (
    analyze_spending_categories,
    calculate_monthly_cash_flow,
    detect_duplicate_transactions,
    detect_recurring_transactions,
    detect_unusual_transactions,
)
from app.parsers.bank_statement import parse_bank_statement

OTHER_DOCUMENT_ID = UUID("10000000-0000-4000-8000-000000000002")
DOCUMENT_ID = UUID("10000000-0000-4000-8000-000000000001")
START = date(2026, 1, 1)
END = date(2026, 5, 31)
ANALYZERS = (
    calculate_monthly_cash_flow,
    detect_duplicate_transactions,
    detect_recurring_transactions,
    analyze_spending_categories,
    detect_unusual_transactions,
)


ENTRIES = (
    ("2026-01-15", "Groceries", "800"),
    ("2026-02-15", "Groceries", "600"),
    ("2026-03-10", "Rent payment", "100"),
    ("2026-03-15", "Cafe", "20"),
    ("2026-03-15", "Cafe", "20"),
    ("2026-04-10", "Rent payment", "100"),
    ("2026-04-20", "Late fee", "60"),
    ("2026-05-10", "Rent payment", "100"),
)


def _statement_bytes(file_kind):
    rows = [
        ["Bank: Synthetic Bank"],
        ["Account Holder: Synthetic Customer", "Account Type: savings"],
        ["Currency: INR", f"Period: {START} to {END}"],
        ["Opening Balance: 2000"],
        ["Date", "Description", "Debit", "Credit", "Balance"],
    ]
    balance = Decimal("2000")
    for index, (posted, label, debit) in enumerate(ENTRIES):
        balance -= Decimal(debit)
        if index == 0 and file_kind == "csv":
            # The next record has a different physical line and logical row.
            label += "\nWeekly groceries"
        rows.append([posted, label, debit, "0", str(balance)])
    rows.append([f"Closing Balance: {balance}"])

    if file_kind == "csv":
        output = StringIO()
        csv.writer(output).writerows(rows)
        return output.getvalue().encode("utf-8")

    workbook = Workbook()
    try:
        sheet = workbook.active
        sheet.title = "Imported statement"
        rows.insert(5, [None])
        for row in rows:
            sheet.append(row)
        with BytesIO() as output:
            workbook.save(output)
            return output.getvalue()
    finally:
        workbook.close()


@pytest.fixture(params=["direct", "csv", "xlsx"])
def statement_input(request):
    if request.param != "direct":
        file_kind = request.param
        parsed = parse_bank_statement(
            _statement_bytes(file_kind), file_kind=file_kind, document_id=DOCUMENT_ID
        )
        assert parsed.period_start == START
        assert parsed.period_end == END
        # The XLSX fixture has a blank physical row after its table header.
        offset, sheet = (4, None) if file_kind == "csv" else (5, "Imported statement")
        return parsed.model_dump(mode="python"), offset, sheet

    statement = {
        "currency": "INR",
        "period_start": START,
        "period_end": END,
        "source_metadata": {"document_id": DOCUMENT_ID, "sheet_name": "Statement"},
        "transactions": [
            {
                "date": date.fromisoformat(posted),
                "description": label,
                "credit": Decimal("0"),
                "debit": Decimal(debit),
                "source_row": index,
            }
            for index, (posted, label, debit) in enumerate(ENTRIES, start=2)
        ],
    }
    return statement, 0, "Statement"


@pytest.mark.parametrize(
    "analyze,key,expected_line,rows,wrong_value",
    [
        pytest.param(
            calculate_monthly_cash_flow,
            "2026-02/total_debit",
            "Total debits for 2026-02: INR 600.",
            (3,),
            "800",
            id="february-debits",
        ),
        pytest.param(
            detect_duplicate_transactions,
            "dup-group-1/amount",
            "Amount per matching transaction in potential duplicate group 1: INR 20.",
            (5, 6),
            "60",
            id="potential-duplicate-amount",
        ),
        pytest.param(
            detect_recurring_transactions,
            "rec-stream-1/expected_next_date",
            "Expected next date for recurring stream 1: 2026-06-10.",
            (4, 7, 9),
            "2026-06-11",
            id="expected-recurring-date",
        ),
        pytest.param(
            analyze_spending_categories,
            "Food and Groceries/percentage",
            "Share of categorized debit outflow for Food and Groceries: 80.00%.",
            (2, 3, 5, 6),
            "25.00",
            id="spending-category-share",
        ),
        pytest.param(
            detect_unusual_transactions,
            "transaction-6/amount",
            "Flagged transaction amount for statement transaction 7: INR 60.",
            (8,),
            "20",
            id="flagged-fee",
        ),
    ],
)
def test_bank_report_to_guard_contract(
    statement_input, analyze, key, expected_line, rows, wrong_value
):
    statement, source_row_offset, expected_sheet = statement_input
    report = analyze(statement)
    assert report["status"] == "available"
    evidence = build_analysis_evidence(
        report, document_id=DOCUMENT_ID, period_start=START, period_end=END
    )

    facts_by_key = {fact.key: fact for fact in evidence.facts}
    assert key in facts_by_key
    fact = facts_by_key[key]
    assert fact.line == expected_line

    (reference,) = fact.source_refs
    assert reference.document_id == str(DOCUMENT_ID)
    assert reference.sheet_name == expected_sheet
    assert reference.source_rows == tuple(row + source_row_offset for row in rows)
    referenced_fields = (
        ("debit",)
        if analyze is calculate_monthly_cash_flow
        else ("description", "debit")
    )
    assert reference.field_paths == tuple(
        f"transactions[{row - 2}].{field}"
        for row in rows
        for field in referenced_fields
    )

    regular = verify_tool_results_text(expected_line, (), analysis_evidence=evidence)
    assert regular.valid

    claim = evidence.claim(fact)
    strict = verify_analysis_claims_response(
        json.dumps({"claims": [claim]}), evidence, finish_reason="stop"
    )
    assert strict.valid
    assert strict.text == expected_line
    assert strict.analysis_facts == (fact,)

    altered_line = expected_line.replace(fact.value, wrong_value)
    assert altered_line != expected_line
    assert not verify_tool_results_text(
        altered_line, (), analysis_evidence=evidence
    ).valid
    altered_claim = claim | {"value": wrong_value}
    assert not verify_analysis_claims_response(
        json.dumps({"claims": [altered_claim]}), evidence, finish_reason="stop"
    ).valid


@pytest.mark.parametrize("analyze", ANALYZERS)
def test_unavailable_bank_reports_provide_no_verified_facts(statement_input, analyze):
    statement, _, _ = statement_input
    statement["currency"] = None
    report = analyze(statement)
    assert report["status"] == "unavailable"
    evidence = build_analysis_evidence(
        report, document_id=DOCUMENT_ID, period_start=START, period_end=END
    )
    assert not evidence.facts


@pytest.mark.parametrize("file_kind", ["csv", "xlsx"])
def test_parsed_reports_with_equal_amounts_cannot_reuse_another_documents_claim(
    file_kind,
):
    content = _statement_bytes(file_kind)

    def report_for(document_id):
        parsed = parse_bank_statement(
            content, file_kind=file_kind, document_id=document_id
        )
        return calculate_monthly_cash_flow(parsed.model_dump(mode="python"))

    original = build_analysis_evidence(
        report_for(DOCUMENT_ID),
        document_id=DOCUMENT_ID,
        period_start=START,
        period_end=END,
    )
    other_report = report_for(OTHER_DOCUMENT_ID)
    other = build_analysis_evidence(
        other_report, document_id=OTHER_DOCUMENT_ID, period_start=START, period_end=END
    )
    february = "2026-02/total_debit"
    original_fact = next(fact for fact in original.facts if fact.key == february)
    other_fact = next(fact for fact in other.facts if fact.key == february)

    assert original_fact.line == other_fact.line
    assert (
        original_fact.source_refs[0].document_id
        != other_fact.source_refs[0].document_id
    )
    assert not verify_analysis_claims_response(
        json.dumps({"claims": [original.claim(original_fact)]}),
        other,
        finish_reason="stop",
    ).valid
    wrong_document = build_analysis_evidence(
        other_report, document_id=DOCUMENT_ID, period_start=START, period_end=END
    )
    assert not wrong_document.facts
    assert not verify_tool_results_text(
        other_fact.line, (), analysis_evidence=wrong_document
    ).valid
