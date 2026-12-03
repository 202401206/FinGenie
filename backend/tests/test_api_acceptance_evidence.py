"""Evidence must fail closed on missing/skipped cases and use weighted coverage."""

from pathlib import Path

import pytest

from scripts.verify_api_acceptance import case_result, coverage_totals, read_results


@pytest.mark.parametrize(
    "rows,expected",
    [
        ([], "BLOCKED"),
        ([{"test": "tests/a.py::test_one[case]", "status": "PASS"}], "PASS"),
        ([{"test": "tests/a.py::test_one", "status": "BLOCKED"}], "BLOCKED"),
        ([{"test": "tests/a.py::test_one", "status": "FAIL"}], "FAIL"),
        ([{"test": "tests/a.py::test_one_extra", "status": "PASS"}], "BLOCKED"),
    ],
)
def test_case_status_requires_actual_matching_success(rows, expected):
    case = {"selectors": ["tests/a.py::test_one"]}
    assert case_result(case, rows)["status"] == expected


def test_coverage_aggregates_counts_instead_of_averaging_file_percentages():
    result = coverage_totals(
        {
            "small": {
                "summary": {
                    "covered_lines": 0,
                    "num_statements": 1,
                    "covered_branches": 0,
                    "num_branches": 0,
                }
            },
            "large": {
                "summary": {
                    "covered_lines": 99,
                    "num_statements": 99,
                    "covered_branches": 1,
                    "num_branches": 2,
                }
            },
        }
    )
    assert result["statement_percent"] == 99
    assert result["branch_percent"] == 50
    assert result["combined_percent"] == round(100 * 100 / 102, 4)


def test_junit_failure_error_and_skip_are_not_reported_as_pass(tmp_path: Path):
    report = tmp_path / "results.xml"
    report.write_text(
        '<testsuite><testcase classname="tests.a" name="test_ok"/>'
        '<testcase classname="tests.a" name="test_skip"><skipped/></testcase>'
        '<testcase classname="tests.a" name="test_error"><error/></testcase>'
        '<testcase classname="tests.a" name="test_fail"><failure/></testcase></testsuite>'
    )
    assert [row["status"] for row in read_results(report)] == [
        "PASS",
        "BLOCKED",
        "FAIL",
        "FAIL",
    ]
