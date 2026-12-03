"""Check campaign stop and evidence policies without starting JMeter."""

import csv
import json

import pytest

from performance.run_campaign import campaign, exceeds_gate, read_metrics


def metrics(**updates):
    return {
        "requests": 120,
        "p95_ms": 50,
        "unexpected_errors": 0,
        "rate_limited": 0,
        **updates,
    }


def execute(fault=None, bad_health=False):
    calls, snapshots = [], []

    def run(kind, users):
        calls.append((kind, users))
        if fault and (kind, users) == fault[0]:
            if isinstance(fault[1], Exception):
                raise fault[1]
            return metrics(**fault[1])
        return metrics()

    def health():
        if bad_health:
            raise OSError("fixture unavailable")
        return {"status": 200, "body": {"status": "ok"}}

    result = campaign(
        run, health, lambda data: snapshots.append(json.loads(json.dumps(data)))
    )
    return result, calls, snapshots


def test_healthy_campaign():
    result, calls, snapshots = execute()
    assert calls == [
        ("load", 1),
        ("load", 5),
        ("load", 10),
        ("stress", 15),
        ("stress", 25),
        ("stress", 40),
        ("recovery", 5),
    ]
    assert result["status"] == "passed"
    assert result["post_recovery_health"]["status"] == 200
    assert snapshots[0]["status"] == "running"
    assert snapshots[-1]["status"] == "passed"


@pytest.mark.parametrize(
    "problem",
    [
        {"unexpected_errors": 1},
        {"rate_limited": 1},
        {"p95_ms": 1001},
        RuntimeError("JMeter failed"),
    ],
)
def test_normal_failure_stops_escalation_but_attempts_recovery(problem):
    result, calls, snapshots = execute((("load", 5), problem))
    assert calls == [("load", 1), ("load", 5), ("recovery", 5)]
    assert result["status"] == "failed"
    assert snapshots[-1]["status"] == "failed"


@pytest.mark.parametrize(
    "problem",
    [
        {"unexpected_errors": 2},
        {"rate_limited": 120},
        {"p95_ms": 1001},
        TimeoutError("JMeter timed out"),
    ],
)
def test_stress_failure_stops_escalation(problem):
    result, calls, _ = execute((("stress", 15), problem))
    assert ("stress", 25) not in calls
    assert calls[-1] == ("recovery", 5)
    assert result["status"] == "failed"


def test_health_failure_does_not_skip_recovery_or_saved_evidence():
    result, calls, snapshots = execute(bad_health=True)
    assert calls[-1] == ("recovery", 5)
    assert "error" in result["post_recovery_health"]
    assert snapshots[-1]["status"] == "failed"


@pytest.mark.parametrize(
    "problem",
    [{"unexpected_errors": 1}, {"rate_limited": 1}, RuntimeError("recovery failed")],
)
def test_recovery_failure_is_not_reported_as_success(problem):
    result, _, _ = execute((("recovery", 5), problem))
    assert result["status"] == "failed"
    assert result["recovery_passed"] is False


def test_gate_uses_unrounded_percentage():
    assert exceeds_gate(metrics(requests=9999, unexpected_errors=100))
    assert not exceeds_gate(metrics(requests=10000, unexpected_errors=100, p95_ms=1000))


def test_empty_jtl_rejected(tmp_path):
    path = tmp_path / "empty.jtl"
    path.write_text("elapsed,timeStamp,grpThreads,success,responseCode\n")
    with pytest.raises(ValueError, match="No request samples"):
        read_metrics(path)


def test_http_200_assertion_failure_and_429_counted_separately(tmp_path):
    path = tmp_path / "samples.jtl"
    with path.open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(
            ["elapsed", "timeStamp", "grpThreads", "success", "responseCode"]
        )
        writer.writerows(
            [
                [10, 0, 2, "false", "200"],
                [20, 0, 2, "false", "429"],
                [30, 0, 2, "true", "200"],
            ]
        )
    result = read_metrics(path)
    assert result["unexpected_errors"] == 1
    assert result["rate_limited"] == 1
    assert result["p95_ms"] == 30
