"""Seed synthetic FinGenie workspaces and serve the real API on loopback."""

import argparse
import csv
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.security import get_auth_client
from app.main import app
from tests.integration.test_persistence_recovery import (
    LocalSupabase,
    database,
    layout_bytes,
    local_api_connection,
    statement_upload,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--users", type=int, default=20, choices=range(1, 21))
    parser.add_argument("--fixtures", type=Path, required=True)
    args = parser.parse_args()
    with contextmanager(database.__wrapped__)() as query:
        server = LocalSupabase(query)

        async def connection():
            async with local_api_connection(server) as client:
                yield client

        app.dependency_overrides[get_auth_client] = connection
        rows = []
        with TestClient(app) as client:
            for index in range(args.users):
                user = uuid4()
                token = f"synthetic-load-{index + 1}"
                result = query("insert into auth.users (id) values ($1)", [str(user)])
                assert "error" not in result, result
                server.tokens[f"Bearer {token}"] = user
                response = statement_upload(
                    client, layout_bytes("a", "csv"), token=token
                )
                assert response.status_code == 201, response.text
                workspace = response.json()["workspace"]["id"]
                rows.append((token, workspace))
            assert client.get("/api/health").status_code == 200
            first_token, first_workspace = rows[0]
            for route in ("dashboard", "analysis"):
                response = client.get(
                    f"/api/workspaces/{first_workspace}/{route}",
                    headers={"Authorization": f"Bearer {first_token}"},
                )
                assert response.status_code == 200, response.text
                assert "net_cash_flow" in response.text and "2500" in response.text
            with args.fixtures.open("x", newline="") as output:
                csv.writer(output).writerows(rows)

            class LoopbackHandler(BaseHTTPRequestHandler):
                protocol_version = "HTTP/1.1"

                def do_GET(self):
                    headers = {"Authorization": self.headers.get("Authorization", "")}
                    response = client.get(self.path, headers=headers)
                    payload = response.content
                    self.send_response(response.status_code)
                    self.send_header(
                        "Content-Type",
                        response.headers.get("Content-Type", "application/json"),
                    )
                    self.send_header("Content-Length", str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)

                def log_message(self, *_args):
                    return

            with ThreadingHTTPServer(
                ("127.0.0.1", args.port), LoopbackHandler
            ) as listener:
                print(
                    f"READY: {len(rows)} synthetic workspaces seeded on port {args.port}",
                    flush=True,
                )
                listener.serve_forever()


if __name__ == "__main__":
    main()
