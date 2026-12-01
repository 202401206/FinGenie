"""Run offline release checks; hosted and live-provider evidence stays separate."""

import argparse
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from scripts import verify_sprint2 as baseline  # noqa: E402


def api_prerequisites() -> list[dict[str, object]]:
    from fastapi import routing

    from app.core.security import require_user
    from app.db.dependencies import get_workspace_repository
    from app.main import app

    checks = baseline.api_prerequisites()
    iter_contexts = getattr(routing, "iter_route_contexts", None)
    mounted = iter_contexts(app.routes) if iter_contexts else app.routes
    routes = {}
    for route in mounted:
        if isinstance(getattr(route, "original_route", route), routing.APIRoute):
            path = re.sub(r"\{[^}]+\}", "{}", route.path)
            for method in route.methods:
                routes[method, path] = route
    for label, method, path in (
        ("Owned dashboard route", "GET", "/api/workspaces/{}/dashboard"),
        ("Owned chat route", "POST", "/api/workspaces/{}/chat"),
        ("Owned projections route", "GET", "/api/workspaces/{}/projections"),
    ):
        route = routes.get((method, path))
        ready = (
            route is not None
            and baseline.depends_on(route.dependant, require_user)
            and baseline.depends_on(route.dependant, get_workspace_repository)
        )
        checks.append(
            {
                "check": label,
                "passed": ready,
                "detail": "Mounted route with verified owned-reader dependencies."
                if ready
                else f"Missing {method} {path} or its verified owned-reader dependencies.",
            }
        )
    return checks


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--readiness-only", action="store_true")
    parser.add_argument("--report", type=Path)
    arguments = parser.parse_args(argv)
    local = [] if arguments.readiness_only else baseline.run_local_checks()
    prerequisites = api_prerequisites()
    report = {
        "checked_at": datetime.now(UTC).isoformat(),
        "scope": "sprint3_readiness_only"
        if arguments.readiness_only
        else "sprint3_local_and_api_prerequisites",
        "local_checks": local,
        "api_prerequisites": prerequisites,
        "hosted_checks": "not_run",
        "live_provider_checks": "not_run",
        "release_approved": False,
    }
    for check in prerequisites:
        print(f"{'PRESENT' if check['passed'] else 'NOT READY'}: {check['check']}")
    print(
        "Hosted services, deployment, live AI and team signoff require separate evidence."
    )
    if arguments.report:
        arguments.report.parent.mkdir(parents=True, exist_ok=True)
        arguments.report.write_text(
            json.dumps(report, indent=2) + "\n", encoding="utf-8"
        )
    if any(not check["passed"] for check in local):
        return 1
    if any(not check["passed"] for check in prerequisites):
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
