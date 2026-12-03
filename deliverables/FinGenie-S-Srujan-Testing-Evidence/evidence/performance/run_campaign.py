"""Run JMeter phases and stop local stress escalation at the declared gate."""

import argparse
import csv
import json
import math
import statistics
import subprocess
from collections import Counter
from pathlib import Path
from urllib.request import urlopen


def read_metrics(path):
    with path.open(newline="") as stream:
        rows = list(csv.DictReader(stream))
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jmeter", required=True)
    parser.add_argument("--fixtures", required=True)
    parser.add_argument("--port", type=int, default=8769)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    summary = {
        "scope": "Authenticated dashboard and analysis reads on the isolated local API fixture",
        "stress_gate": {
            "p95_ms_max": 1000,
            "unexpected_error_percent_max": 1,
            "users_max": 40,
        },
        "phases": [],
    }

    def run(kind, users):
        label = f"{kind}-{users:02}"
        stem = args.output / label
        jtl = stem.with_suffix(".jtl")
        plan = "normal-load.jmx" if kind == "load" else "stress.jmx"
        result = subprocess.run(
            [
                args.jmeter,
                "-n",
                "-t",
                str(args.output / plan),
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
            ],
            capture_output=True,
            text=True,
            timeout=90,
        )
        stem.with_suffix(".console.txt").write_text(result.stdout + result.stderr)
        result.check_returncode()
        metrics = read_metrics(jtl)
        if metrics["requests"] != users * 24:
            raise RuntimeError(
                f"{label}: expected {users * 24} requests, got {metrics['requests']}"
            )
        if metrics["peak_active_users"] != users:
            raise RuntimeError(
                f"{label}: peak active users was {metrics['peak_active_users']}"
            )
        row = {"phase": kind, "users": users, "result_file": jtl.name, **metrics}
        row["unexpected_error_percent"] = round(
            100 * row["unexpected_errors"] / row["requests"], 2
        )
        summary["phases"].append(row)
        print(json.dumps(row), flush=True)
        return row

    for users in (1, 5, 10):
        run("load", users)
    for users in (15, 25, 40):
        row = run("stress", users)
        if row["p95_ms"] > 1000 or row["unexpected_error_percent"] > 1:
            summary["stress_stop"] = f"gate exceeded at {users} users"
            break
    else:
        summary["stress_stop"] = "gate not reached by the 40-user local cap"
    with urlopen(f"http://127.0.0.1:{args.port}/api/health", timeout=5) as response:
        summary["post_stress_health"] = {
            "status": response.status,
            "body": json.load(response),
        }
    run("recovery", 5)
    (args.output / "metrics.json").write_text(json.dumps(summary, indent=2) + "\n")


if __name__ == "__main__":
    main()
