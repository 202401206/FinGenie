"""Run bounded loopback JMeter phases, retaining failures and recovery evidence."""

import argparse
import csv
import json
import math
import statistics
import subprocess
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen


def read_metrics(path):
    with path.open(newline="") as stream:
        rows = list(csv.DictReader(stream))
    if not rows:
        raise ValueError(f"No request samples in {path}")
    times = sorted(int(row["elapsed"]) for row in rows)
    start = min(int(row["timeStamp"]) for row in rows)
    finish = max(int(row["timeStamp"]) + int(row["elapsed"]) for row in rows)
    return {
        "requests": len(rows),
        "peak_active_users": max(int(row["grpThreads"]) for row in rows),
        "median_ms": statistics.median(times),
        "p95_ms": times[math.ceil(0.95 * len(times)) - 1],
        "max_ms": times[-1],
        "requests_per_second": round(
            len(rows) / max(0.001, (finish - start) / 1000), 2
        ),
        "unexpected_errors": sum(
            row["success"] != "true" and row["responseCode"] != "429" for row in rows
        ),
        "rate_limited": sum(row["responseCode"] == "429" for row in rows),
        "status_codes": dict(Counter(row["responseCode"] for row in rows)),
    }


def exceeds_gate(row):
    # Compare unrounded values. 1.004% must not round down to a passing 1%.
    return row["p95_ms"] > 1000 or 100 * row["unexpected_errors"] > row["requests"]


def campaign(run, health, save):
    """Callbacks allow the stop/recovery policy to be checked without load."""
    summary = {
        "scope": "Authenticated dashboard and analysis reads on the isolated local API fixture",
        "started_at_utc": datetime.now(timezone.utc).isoformat(),
        "stress_gate": {
            "p95_ms_max": 1000,
            "unexpected_error_percent_max": 1,
            "users_max": 40,
        },
        "phases": [],
        "errors": [],
        "status": "running",
    }

    def phase(kind, users):
        row = {"phase": kind, "users": users, **run(kind, users)}
        row["unexpected_error_percent"] = round(
            100 * row["unexpected_errors"] / row["requests"], 4
        )
        summary["phases"].append(row)
        save(summary)
        return row

    save(summary)
    try:
        for users in (1, 5, 10):
            row = phase("load", users)
            if exceeds_gate(row) or row["unexpected_errors"] or row["rate_limited"]:
                summary["stress_stop"] = (
                    f"normal load failed at {users} users; stress not started"
                )
                break
        else:
            for users in (15, 25, 40):
                row = phase("stress", users)
                if exceeds_gate(row) or row["rate_limited"]:
                    summary["stress_stop"] = (
                        f"gate or rate limit reached at {users} users"
                    )
                    break
            else:
                summary["stress_stop"] = "gate not reached by the 40-user local cap"
    except Exception as error:
        summary["errors"].append(f"campaign: {type(error).__name__}: {error}")
        summary["stress_stop"] = "execution failed; escalation stopped"
    finally:
        # A failed health probe must not prevent a reduced-load recovery attempt.
        for key in ("post_stress_health", "post_recovery_health"):
            if key == "post_recovery_health":
                try:
                    row = phase("recovery", 5)
                    summary["recovery_passed"] = not (
                        exceeds_gate(row)
                        or row["unexpected_errors"]
                        or row["rate_limited"]
                    )
                except Exception as error:
                    summary["recovery_passed"] = False
                    summary["errors"].append(
                        f"recovery: {type(error).__name__}: {error}"
                    )
            try:
                summary[key] = health()
                if summary[key]["status"] != 200:
                    summary["errors"].append(f"{key}: non-200 response")
            except Exception as error:
                summary[key] = {"error": f"{type(error).__name__}: {error}"}
                summary["errors"].append(f"{key}: {error}")
            save(summary)
        summary["status"] = (
            "passed"
            if (
                not summary["errors"]
                and summary["recovery_passed"]
                and all(
                    not (
                        exceeds_gate(row)
                        or row["unexpected_errors"]
                        or row["rate_limited"]
                    )
                    for row in summary["phases"]
                )
            )
            else "failed"
        )
        summary["finished_at_utc"] = datetime.now(timezone.utc).isoformat()
        save(summary)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jmeter", required=True)
    parser.add_argument("--fixtures", required=True)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("port must be between 1 and 65535")
    # Require a separate result directory to avoid appending to old JTL evidence.
    args.output.mkdir(parents=True, exist_ok=True)
    if any(
        path.name not in {"normal-load.jmx", "stress.jmx"}
        for path in args.output.iterdir()
    ):
        parser.error(
            "output must contain only the two JMX plans, with no previous results"
        )
    for name in ("normal-load.jmx", "stress.jmx"):
        if not (args.output / name).is_file():
            parser.error(f"missing plan: {name}")
    if not Path(args.fixtures).is_file():
        parser.error("fixture CSV does not exist")

    def save(summary):
        temporary = args.output / "metrics.json.tmp"
        temporary.write_text(json.dumps(summary, indent=2) + "\n")
        temporary.replace(args.output / "metrics.json")

    def run(kind, users):
        stem = args.output / f"{kind}-{users:02}"
        jtl = stem.with_suffix(".jtl")
        command = [
            args.jmeter,
            "-n",
            "-t",
            str(args.output / ("normal-load.jmx" if kind == "load" else "stress.jmx")),
            f"-Jport={args.port}",
            f"-Jusers={users}",
            "-Jloops=12",
            "-Jramp=1",
            f"-Jfixtures={args.fixtures}",
            "-l",
            str(jtl),
            "-j",
            str(stem.with_suffix(".log")),
            "-e",
            "-o",
            str(stem.with_suffix(".html-report")),
        ]
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=90)
        except subprocess.TimeoutExpired as error:

            def decoded(value):
                return (
                    value.decode(errors="replace")
                    if isinstance(value, bytes)
                    else (value or "")
                )

            stem.with_suffix(".console.txt").write_text(
                decoded(error.stdout)
                + decoded(error.stderr)
                + "\nTIMEOUT after 90 seconds\n"
            )
            raise
        stem.with_suffix(".console.txt").write_text(result.stdout + result.stderr)
        result.check_returncode()
        metrics = read_metrics(jtl)
        if metrics["requests"] != users * 24 or metrics["peak_active_users"] != users:
            raise RuntimeError(
                f"{stem.name}: incomplete samples or concurrency: {metrics}"
            )
        return {"result_file": jtl.name, **metrics}

    def health():
        with urlopen(f"http://127.0.0.1:{args.port}/api/health", timeout=5) as response:
            return {"status": response.status, "body": json.load(response)}

    return int(campaign(run, health, save)["status"] != "passed")


if __name__ == "__main__":
    raise SystemExit(main())
