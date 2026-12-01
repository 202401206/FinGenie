"""Deployment must keep ownership configuration and single-worker limits intact."""

import json
import os
from pathlib import Path
from runpy import run_path

import pytest

from app.core.config import Settings


@pytest.fixture
def launcher(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    for name in tuple(os.environ):
        if name.startswith(("FINGENIE_", "UVICORN_")) or name in {
            "PORT",
            "WEB_CONCURRENCY",
        }:
            monkeypatch.delenv(name)
    monkeypatch.setenv("FINGENIE_SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("FINGENIE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_synthetic")
    monkeypatch.setenv(
        "FINGENIE_CORS_ORIGINS", json.dumps(["https://frontend.example"])
    )
    return run_path(
        str(Path(__file__).resolve().parents[1] / "scripts/start_server.py")
    )["main"].__globals__


@pytest.mark.parametrize(
    "origin",
    [
        "*",
        "https://*.example",
        "http://frontend.example",
        "https://localhost",
        "https://127.0.0.1",
        "https://[::1]",
        "https://app.localhost",
        "https://frontend.example/",
        "https://frontend.example/path",
        "https://frontend.example?secret=private",
        "https://frontend.example#fragment",
        "https://user:password@frontend.example",
        "https://frontend.example:443",
        " https://frontend.example",
    ],
)
def test_deployment_rejects_wildcards_local_and_non_origin_urls(launcher, origin):
    assert not launcher["is_https_origin"](origin)


@pytest.mark.parametrize(
    "origin", ["https://frontend.example", "https://preview.example:8443"]
)
def test_deployment_accepts_exact_https_origins(launcher, origin):
    assert launcher["is_https_origin"](origin)


@pytest.mark.parametrize("port", ["", "0", "65536", "-1", "1.5", "not-a-port"])
def test_invalid_port_cannot_start_the_server(launcher, port):
    with pytest.raises(ValueError):
        launcher["server_options"]({"PORT": port})


def test_deployment_ignores_uvicorn_overrides_and_rejects_multiple_workers(launcher):
    options = launcher["server_options"]({"PORT": "8123", "UVICORN_WORKERS": "4"})
    assert options["host"] == "0.0.0.0" and options["port"] == 8123
    assert options["workers"] == 1 and options["reload"] is False
    assert options["proxy_headers"] is False
    assert options["access_log"] is False
    with pytest.raises(ValueError):
        launcher["server_options"]({"WEB_CONCURRENCY": "2"})


@pytest.mark.parametrize(
    "changes",
    [
        {"supabase_url": None},
        {"supabase_publishable_key": None},
        {"supabase_url": "http://127.0.0.1:54321"},
        {"cors_origins": []},
        {"cors_origins": ["https://frontend.example", "*"]},
    ],
)
def test_incomplete_deployment_settings_are_not_accepted(launcher, changes):
    config = Settings(_env_file=None, **changes)
    with pytest.raises(ValueError):
        launcher["validate_configuration"](config)


def test_valid_managed_settings_start_without_requiring_a_live_ai_key(
    launcher, monkeypatch
):
    calls = []
    monkeypatch.setattr(
        launcher["uvicorn"], "run", lambda *args, **kwargs: calls.append((args, kwargs))
    )
    assert launcher["main"]() == 0
    assert len(calls) == 1
    assert calls[0][0] == ("app.main:app",)
    assert calls[0][1]["workers"] == 1


@pytest.mark.parametrize("failure", ["dotenv", "cors_json", "missing_project"])
def test_failed_preflight_does_not_start_or_expose_configuration(
    launcher, monkeypatch, capsys, failure
):
    secret = "private-value-that-must-not-be-printed"
    monkeypatch.setenv("FINGENIE_GROQ_API_KEY", secret)
    if failure == "dotenv":
        Path(".env").write_text(f"FINGENIE_GROQ_API_KEY={secret}", encoding="utf-8")
    elif failure == "cors_json":
        monkeypatch.setenv("FINGENIE_CORS_ORIGINS", secret)
    else:
        monkeypatch.setenv("FINGENIE_SUPABASE_URL", "")
    monkeypatch.setattr(
        launcher["uvicorn"],
        "run",
        lambda *args, **kwargs: pytest.fail("Invalid deployment started."),
    )
    assert launcher["main"]() == 2
    output = capsys.readouterr()
    assert "Deployment configuration is invalid" in output.err
    assert secret not in output.out + output.err
