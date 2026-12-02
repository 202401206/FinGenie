"""Run from backend: python -m scripts.demo_claim_guard (no API key needed)."""

import json
from decimal import Decimal

from app.ai.claim_guard import ClaimEvidence, verify_claims_response


def main():
    evidence = [
        ClaimEvidence(
            "bank_total_credit",
            Decimal("5000"),
            "INR",
            "available",
            "demo-statement",
            "2026-10-01",
            "2026-10-31",
        ),
        ClaimEvidence(
            "bank_total_debit",
            Decimal("2500"),
            "INR",
            "available",
            "demo-statement",
            "2026-10-01",
            "2026-10-31",
        ),
    ]
    correct = dict(
        metric="bank_total_credit",
        value="5000",
        unit="INR",
        document_id="demo-statement",
        period_start="2026-10-01",
        period_end="2026-10-31",
    )
    cases = [
        ("Correct credits", correct, "stop"),
        (
            "Credits amount relabelled as debits",
            correct | {"metric": "bank_total_debit"},
            "stop",
        ),
        ("Wrong currency", correct | {"unit": "USD"}, "stop"),
        (
            "Wrong reporting month",
            correct | {"period_start": "2026-11-01", "period_end": "2026-11-30"},
            "stop",
        ),
        ("Correct numbers but cut-off provider reply", correct, "length"),
    ]
    print("Synthetic local examples. No live AI calls.\n")
    for title, claim, finish in cases:
        result = verify_claims_response(
            json.dumps({"claims": [claim]}),
            evidence,
            finish_reason=finish,
            has_tool_calls=False,
        )
        print(f"{title}: {'ACCEPTED' if result.valid else 'REJECTED'}")
        print(result.text if result.valid else result.issues[0].reason)
        print()


if __name__ == "__main__":
    main()
