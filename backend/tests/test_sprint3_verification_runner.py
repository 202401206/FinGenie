"""Do not approve release from route presence or skipped offline evidence."""

import json
from pathlib import Path
from runpy import run_path

import pytest
from fastapi import FastAPI

from app.core.security import require_user
from app.db.dependencies import get_workspace_repository


@pytest.fixture
def runner():
    return run_path(
        str(Path(__file__).resolve().parents[1] / "scripts/verify_sprint3.py")
    )["main"].__globals__


def test_current_app_has_all_ten_required_routes_and_dependencies(runner):
    checks = runner["api_prerequisites"]()
    assert len(checks) == 10
    assert all(check["passed"] for check in checks)


def test_missing_routes_fail_even_with_passing_baseline(runner, monkeypatch):
    monkeypatch.setattr(runner["baseline"], "api_prerequisites", lambda: [])
    monkeypatch.setattr("app.main.app", FastAPI())
    checks = runner["api_prerequisites"]()
    assert len(checks) == 3 and not any(check["passed"] for check in checks)


def test_routes_without_owner_dependencies_do_not_pass(runner, monkeypatch):
    unsafe = FastAPI()

    @unsafe.get("/api/workspaces/{id}/projections")
    def projections(id: str):
        return {}

    monkeypatch.setattr("app.main.app", unsafe)
    monkeypatch.setattr(runner["baseline"], "api_prerequisites", lambda: [])
    checks = runner["api_prerequisites"]()
    assert not any(check["passed"] for check in checks)


@pytest.mark.parametrize("missing", [require_user, get_workspace_repository])
def test_either_missing_ownership_dependency_fails_the_gate(
    runner, monkeypatch, missing
):
    original = runner["baseline"].depends_on

    def without_dependency(dependant, dependency):
        return dependency is not missing and original(dependant, dependency)

    monkeypatch.setattr(runner["baseline"], "depends_on", without_dependency)
    monkeypatch.setattr(runner["baseline"], "api_prerequisites", lambda: [])
    checks = runner["api_prerequisites"]()
    assert not any(check["passed"] for check in checks)


@pytest.mark.parametrize(
    "arguments,local_passed,api_ready,expected",
    [
        ([], True, True, 0),
        ([], False, True, 1),
        ([], True, False, 2),
        (["--readiness-only"], True, True, 0),
        (["--readiness-only"], True, False, 2),
    ],
)
def test_exit_status_and_report_cannot_claim_hosted_or_live_success(
    runner, monkeypatch, tmp_path, arguments, local_passed, api_ready, expected
):
    calls = []

    def checks():
        calls.append(True)
        return [{"check": "synthetic offline result", "passed": local_passed}]

    monkeypatch.setattr(runner["baseline"], "run_local_checks", checks)
    monkeypatch.setitem(
        runner, "api_prerequisites", lambda: [{"check": "route", "passed": api_ready}]
    )
    report = tmp_path / "report.json"
    assert runner["main"]([*arguments, "--report", str(report)]) == expected
    result = json.loads(report.read_text())
    assert result["hosted_checks"] == result["live_provider_checks"] == "not_run"
    assert result["release_approved"] is False
    assert bool(calls) is ("--readiness-only" not in arguments)
