"""Upload synthetic fixtures through local FastAPI using a disposable user."""

import sys
from pathlib import Path

import httpx
from dotenv import dotenv_values

from app.core.config import Settings
from tests.integration.test_v2_document_flow import json_body, verify_v2_document_flow

LOCAL_API = "http://127.0.0.1:8000"


def main() -> int:
    env_file = Path(__file__).resolve().parents[1] / ".env"
    credentials = dotenv_values(env_file, interpolate=False)
    email = credentials.get("FINGENIE_TEST_EMAIL")
    password = credentials.get("FINGENIE_TEST_PASSWORD")
    if not email or not password:
        print(
            "BLOCKED: Set FINGENIE_TEST_EMAIL and FINGENIE_TEST_PASSWORD in backend/.env for a confirmed disposable account."
        )
        return 2

    settings = Settings(_env_file=env_file)
    if not settings.supabase_url or not settings.supabase_publishable_key:
        print("BLOCKED: Set the backend Supabase project origin and publishable key.")
        return 2

    auth_url = f"{str(settings.supabase_url).rstrip('/')}/auth/v1"
    auth_headers = {"apikey": settings.supabase_publishable_key.get_secret_value()}
    with httpx.Client(base_url=LOCAL_API, timeout=100) as client:
        health = client.get("/api/health")
        if health.status_code != 200:
            print(f"BLOCKED: Local FastAPI health returned HTTP {health.status_code}.")
            return 2
        authentication = client.post(
            f"{auth_url}/token",
            params={"grant_type": "password"},
            headers=auth_headers,
            json={"email": email, "password": password},
        )
        if authentication.status_code != 200:
            print(
                f"BLOCKED: Supabase password sign-in returned HTTP {authentication.status_code}. Check the confirmed disposable account."
            )
            return 2
        session = authentication.json()
        token = session.get("access_token")
        user_id = (session.get("user") or {}).get("id")
        if not token or not user_id:
            print("BLOCKED: Supabase did not return a usable user session.")
            return 2
        headers = {"Authorization": f"Bearer {token}"}
        try:
            identity = json_body(
                client.get("/api/me", headers=headers), 200, "Identity"
            )
            assert identity.get("id") == user_id, (
                "Backend identity did not match Supabase."
            )
            print(
                "PASSED: Supabase password sign-in and backend identity verification."
            )

            workspace_ids = verify_v2_document_flow(
                client,
                headers,
                on_uploaded=lambda name, workspace_id: print(
                    f"PASSED: HTTP 201 for {name}; synthetic workspace {workspace_id}."
                ),
            )
            print(
                f"PASSED: {len(workspace_ids)} synthetic workspaces verified across Documents, Dashboard, Summary V2, and Chat V2 JSON/SSE."
            )
            print("Synthetic workspaces were retained for inspection.")
        finally:
            close_session(client, auth_url, {**auth_headers, **headers})
        return 0


def close_session(client, auth_url, headers):
    # Only revoke the throwaway session created by this run.
    try:
        response = client.post(
            f"{auth_url}/logout",
            params={"scope": "local"},
            headers=headers,
            timeout=10,
        )
        if response.is_success:
            return
    except httpx.HTTPError:
        pass
    print("WARNING: Supabase did not confirm logout of the verification session.")


if __name__ == "__main__":
    try:
        exit_code = main()
    except AssertionError as exc:
        # Assertions use fixed step labels and status codes, without bodies.
        print(f"FAILED: {exc or 'A document or evidence assertion did not match.'}")
        exit_code = 1
    except (httpx.HTTPError, ValueError, KeyError, StopIteration) as exc:
        print(f"FAILED: Verification could not complete ({type(exc).__name__}).")
        exit_code = 1
    sys.exit(exit_code)
