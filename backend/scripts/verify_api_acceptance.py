"""Reproduce offline API evidence; never connect to hosted services or approve release."""

import argparse
import csv
import hashlib
import json
import os
import platform
import shlex
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
DEFAULT_OUT = ROOT / "submission/anshuman/evidence"
MATRIX = ROOT / "submission/anshuman/api-cases.json"


def read_results(path: Path) -> list[dict]:
    tree = ET.parse(path)
    results = []
    for item in tree.iter("testcase"):
        name = (
            item.get("classname", "").replace(".", "/") + ".py::" + item.get("name", "")
        )
        status = "PASS"
        if item.find("failure") is not None or item.find("error") is not None:
            status = "FAIL"
        elif item.find("skipped") is not None:
            status = "BLOCKED"
        results.append({"test": name, "status": status})
    return results


def case_result(case: dict, results: list[dict]) -> dict:
    selected = [
        row
        for row in results
        if any(
            (
                row["test"] == selector
                or row["test"].startswith(selector + "[")
                or row["test"].startswith(selector + "::")
            )
            for selector in case["selectors"]
        )
    ]
    missing = [
        selector
        for selector in case["selectors"]
        if not any(
            (
                row["test"] == selector
                or row["test"].startswith(selector + "[")
                or row["test"].startswith(selector + "::")
            )
            for row in results
        )
    ]
    status = "PASS"
    if any(row["status"] == "FAIL" for row in selected):
        status = "FAIL"
    elif missing or not selected or any(row["status"] == "BLOCKED" for row in selected):
        status = "BLOCKED"
    return {
        **case,
        "status": status,
        "matched_tests": len(selected),
        "actual": f"{sum(row['status'] == 'PASS' for row in selected)} passed; "
        f"{sum(row['status'] == 'FAIL' for row in selected)} failed; "
        f"{sum(row['status'] == 'BLOCKED' for row in selected)} skipped; "
        f"{len(missing)} missing selectors",
        "missing_selectors": missing,
        "tests": selected,
        "evidence": "evidence/backend.xml; evidence/verification.log",
        "defect_retest": "No failure observed"
        if status == "PASS"
        else "Investigate failed/skipped/missing test evidence",
    }


def coverage_totals(files: dict) -> dict:
    totals = {
        key: 0
        for key in (
            "covered_lines",
            "num_statements",
            "covered_branches",
            "num_branches",
        )
    }
    for value in files.values():
        for key in totals:
            totals[key] += value["summary"][key]

    def percent(covered, total):
        return round(100 * covered / total, 4) if total else 100.0

    totals["statement_percent"] = percent(
        totals["covered_lines"], totals["num_statements"]
    )
    totals["branch_percent"] = percent(
        totals["covered_branches"], totals["num_branches"]
    )
    totals["combined_percent"] = percent(
        totals["covered_lines"] + totals["covered_branches"],
        totals["num_statements"] + totals["num_branches"],
    )
    return totals


def source_manifest() -> dict[str, str]:
    paths = []
    for directory in ("app", "tests", "scripts", "verification"):
        paths += list((BACKEND / directory).rglob("*.py"))
    paths += list(BACKEND.glob("requirements*.txt"))
    paths += [BACKEND / "pyproject.toml", MATRIX]
    paths += list((ROOT / "supabase/migrations").glob("*.sql"))
    return {
        path.relative_to(ROOT).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(paths)
    }


def clean(text: str) -> str:
    return text.replace(str(ROOT), "<repo>").replace(str(Path.home()), "<home>")


def sanitize_xml(source: Path, target: Path) -> None:
    tree = ET.parse(source)
    for node in tree.iter():
        node.attrib.pop("hostname", None)
        for key, value in node.attrib.items():
            node.set(key, clean(value))
        if node.text:
            node.text = clean(node.text)
    tree.write(target, encoding="utf-8", xml_declaration=True)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args(argv)
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    scratch = ROOT / "test-results/anshuman/final"
    scratch.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    for key in (
        "FINGENIE_GROQ_API_KEY",
        "FINGENIE_GEMINI_API_KEY",
        "FINGENIE_SUPABASE_URL",
        "FINGENIE_SUPABASE_PUBLISHABLE_KEY",
    ):
        env[key] = ""
    env["COVERAGE_FILE"] = str(scratch / ".coverage")
    # Append across the default suite and the two explicit acceptance modules.
    env["PYTEST_ADDOPTS"] = shlex.join(
        [
            "--cov=app",
            "--cov-branch",
            "--cov-append",
            "--cov-report=term",
            f"--cov-report=json:{scratch / 'coverage.json'}",
            f"--cov-report=xml:{scratch / 'coverage.xml'}",
        ]
    )
    for report in (
        ROOT / "test-results/backend.xml",
        ROOT / "test-results/sprint-2-acceptance.xml",
    ):
        report.unlink(missing_ok=True)
    (output / "results.json").unlink(missing_ok=True)
    subprocess.run(
        [sys.executable, "-m", "coverage", "erase"], cwd=BACKEND, env=env, check=True
    )
    manifest = source_manifest()
    fingerprint = hashlib.sha256(
        json.dumps(manifest, sort_keys=True).encode()
    ).hexdigest()
    base = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
    ).strip()
    changed = subprocess.check_output(
        ["git", "status", "--porcelain"], cwd=ROOT, text=True
    )
    command = [
        sys.executable,
        "scripts/verify_sprint3.py",
        "--report",
        str(scratch / "verification.json"),
    ]
    print("Running strict offline verification with branch coverage.", flush=True)
    with (output / "verification.log").open("w", encoding="utf-8") as log:
        process = subprocess.Popen(
            command,
            cwd=BACKEND,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
        )
        for line in process.stdout:
            safe = clean(line)
            print(safe, end="", flush=True)
            log.write(safe)
        code = process.wait()
    reports = [
        ROOT / "test-results/backend.xml",
        ROOT / "test-results/sprint-2-acceptance.xml",
    ]
    all_results = []
    for source, name in zip(
        reports, ("backend.xml", "parser-owned-acceptance.xml"), strict=True
    ):
        all_results += read_results(source)
        sanitize_xml(source, output / name)
    coverage = json.loads((scratch / "coverage.json").read_text(encoding="utf-8"))
    files = {
        name.replace("\\", "/"): value for name, value in coverage["files"].items()
    }
    coverage["files"] = files
    owned = {
        name: value
        for name, value in files.items()
        if name.startswith(("app/api/", "app/services/"))
    }
    (output / "coverage.json").write_text(
        json.dumps(coverage, indent=2), encoding="utf-8"
    )
    sanitize_xml(scratch / "coverage.xml", output / "coverage.xml")
    (output / "source-manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    baseline_path = ROOT / "test-results/anshuman/baseline/coverage.json"
    baseline = json.loads(baseline_path.read_text()) if baseline_path.exists() else None
    before_files = (
        {name.replace("\\", "/"): value for name, value in baseline["files"].items()}
        if baseline
        else {}
    )
    with (output / "api-service-coverage.csv").open(
        "w", newline="", encoding="utf-8"
    ) as stream:
        writer = csv.DictWriter(
            stream,
            fieldnames=[
                "file",
                "statements",
                "covered_statements",
                "branches",
                "covered_branches",
                "statement_percent",
                "branch_percent",
                "combined_percent",
                "before_combined_percent",
                "missing_lines",
                "missing_branches",
            ],
        )
        writer.writeheader()
        for name, value in owned.items():
            s = value["summary"]
            scores = coverage_totals({name: value})
            before = (
                coverage_totals({name: before_files[name]})
                if name in before_files
                else None
            )
            writer.writerow(
                {
                    "file": name,
                    "statements": s["num_statements"],
                    "covered_statements": s["covered_lines"],
                    "branches": s["num_branches"],
                    "covered_branches": s["covered_branches"],
                    "statement_percent": scores["statement_percent"],
                    "branch_percent": scores["branch_percent"],
                    "combined_percent": scores["combined_percent"],
                    "before_combined_percent": before["combined_percent"]
                    if before
                    else "",
                    "missing_lines": json.dumps(value["missing_lines"]),
                    "missing_branches": json.dumps(value["missing_branches"]),
                }
            )
    cases = [case_result(case, all_results) for case in json.loads(MATRIX.read_text())]
    metadata = {
        "tester": "Anshuman Bhagat",
        "run_at_utc": datetime.now(UTC).isoformat(),
        "base_commit": base,
        "worktree_dirty": bool(changed.strip()),
        "tested_source_fingerprint": fingerprint,
        "environment": {
            "python": platform.python_version(),
            "os": platform.system(),
            "api": "FastAPI TestClient/ASGI",
            "database": "disposable PGlite SQL/RLS",
            "auth_storage": "synthetic HTTP transport",
            "providers": "mocked/offline",
        },
        "command": "python scripts/verify_api_acceptance.py",
        "verification_exit": code,
        "tests": {
            status: sum(row["status"] == status for row in all_results)
            for status in ("PASS", "FAIL", "BLOCKED")
        },
        "all_app_coverage": coverage_totals(files),
        "api_service_coverage": coverage_totals(owned),
        "baseline_api_service_coverage": coverage_totals(
            {
                name: value
                for name, value in before_files.items()
                if name.startswith(("app/api/", "app/services/"))
            }
        )
        if baseline
        else None,
        "cases": cases,
        "blocked": [
            {
                "id": "HOST-001",
                "owner": "Anshuman/leader",
                "scope": "Deployed two-user API/security/recovery/deletion",
                "reason": "User confirmed test API URL, deployed release SHA and private disposable-account setup are not ready.",
            },
            {
                "id": "HOST-002",
                "owner": "Frontend/Rashi/leader",
                "scope": "Browser and deployed release acceptance",
                "reason": "No approved deployed release/browser evidence supplied; local API checks do not certify GUI.",
            },
            {
                "id": "HOST-003",
                "owner": "AI + Analysis/leader",
                "scope": "Live provider verification",
                "reason": "Live credentials/authorization are outside this offline campaign.",
            },
            {
                "id": "PERF-001",
                "owner": "Srujan/leader",
                "scope": "JMeter load and stress campaigns",
                "reason": "User explicitly requires waiting for approved test environment and limits.",
            },
        ],
        "release_approved": False,
    }
    (output / "results.json").write_text(
        json.dumps(metadata, indent=2), encoding="utf-8"
    )
    with (output.parent / "api-test-matrix.csv").open(
        "w", newline="", encoding="utf-8"
    ) as stream:
        writer = csv.DictWriter(
            stream,
            fieldnames=[
                "test_id",
                "requirement",
                "rashi_case",
                "tester",
                "base_commit",
                "source_fingerprint",
                "environment",
                "input",
                "steps",
                "expected",
                "actual",
                "status",
                "evidence",
                "defect_retest",
            ],
        )
        writer.writeheader()
        for case in cases:
            writer.writerow(
                {
                    "test_id": case["id"],
                    "requirement": case["requirement"],
                    "rashi_case": case["rashi_case"],
                    "tester": metadata["tester"],
                    "base_commit": base,
                    "source_fingerprint": fingerprint,
                    "environment": "Local ASGI; synthetic Auth/Storage; disposable SQL for integration selectors",
                    **{
                        key: case[key]
                        for key in (
                            "input",
                            "steps",
                            "expected",
                            "actual",
                            "status",
                            "evidence",
                            "defect_retest",
                        )
                    },
                }
            )
    print("API/service coverage:", metadata["api_service_coverage"], flush=True)
    print(
        "Mapped cases:",
        {
            status: sum(case["status"] == status for case in cases)
            for status in ("PASS", "FAIL", "BLOCKED")
        },
        flush=True,
    )
    return 1 if code or any(case["status"] != "PASS" for case in cases) else 0


if __name__ == "__main__":
    raise SystemExit(main())
