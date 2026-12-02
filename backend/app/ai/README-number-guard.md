# FinGenie — Number Guard

**Prepared by:** S Srujan

**Contribution:** AI summaries and numerical verification

## Purpose

Number Guard checks whether numbers in an AI-written answer match the supplied
calculation results. For example, credits of INR 5,000 do not support an answer
claiming INR 5,500. The checker returns `False` for the unsupported answer.

The existing numeric checker follows the team integration contract. The new
opt-in structured checker in `claim_guard.py` also verifies which metric,
document and reporting period each number belongs to. Both use deterministic
checks without an LLM, API key or database.

## Enable strict mode locally

Add this setting to the backend `.env` and restart the backend.

```dotenv
FINGENIE_NUMBER_GUARD_STRICT=true
```

The default is `false`. Regular summaries render directly from verified
calculations. Regular chat binds supported direct questions to their tools and
uses the free-text check for other model-written replies.

With the flag on, chat handles explicit requests for a supported metric on the
current document. For example, “What were my total credits?” runs the credit
calculation and displays its verified result and sources without a provider
call. Questions with ambiguous scope, multiple metrics or unsupported
calculations receive a fixed clarification listing the supported metrics.

Strict summaries use structured provider replies when configured. The provider
must return every available metric. Invalid or incomplete replies get up to
two retries before the API returns `ai_validation_failed`. The server renders
the figures in a stable order and includes citations only for figures it shows.
Offline strict summaries render directly from the same verified calculations.
A provider rate limit, service unavailable error, or gateway timeout also
returns that local result after it passes scoped verification.

Reporting context comes from the stored document. Native dates and UUIDs are
supported. A document without reporting dates receives a fixed explanation
without amounts or citations. Missing amounts are reported as unavailable.

## Files

| File | Responsibility |
|---|---|
| [number_guard.py](number_guard.py) | Numeric parsing, exact Decimal comparisons, boolean interface and optional unit-aware checks. |
| [claim_guard.py](claim_guard.py) | Structured claim validation, tool-result adapter and safe rendering. |
| [test_claim_guard.py](../../tests/ai/test_claim_guard.py) | Metric, period, document, precision, malformed-response and cutoff regression tests. |
| [demo_claim_guard.py](../../scripts/demo_claim_guard.py) | Readable synthetic demonstration without a provider call. |
| [test_number_guard.py](../../tests/ai/test_number_guard.py) | Automated checks for supported notation, unsupported numbers, invalid inputs, precision and both contract parameter names. |

## Setup and tests

Requires Python 3.11 or later. From the repository root:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements-dev.txt
cd backend
python -m pytest tests/ai/test_number_guard.py tests/ai/test_claim_guard.py -q
python -m scripts.demo_claim_guard
python -m ruff check app/ai/number_guard.py tests/ai/test_number_guard.py
```

On Windows, use `py -m venv .venv` and `.\.venv\Scripts\Activate.ps1` to create
and activate the environment. The checker and its tests need no API key.
Run `python -m pytest -q` from `backend` for the complete backend suite.

Parameterized inputs count as separate test cases. The demo uses synthetic
claims and does not call Groq.

## Required team interface

```python
from decimal import Decimal
from app.ai.number_guard import verify_numbers_in_text

values = [Decimal("5000")]
assert verify_numbers_in_text("Credits: INR 5,000.", values) is True
assert verify_numbers_in_text("Credits: INR 5,500.", values) is False
```

Both keyword spellings in the team's guide are accepted:

```python
verify_numbers_in_text(ai_text="Credits: 5000.", verified_numbers=values)
verify_numbers_in_text(ai_text="Credits: 5000.", allowed_numbers=values)
```

Supply exactly one list. `allowed_numbers` is a compatibility alias, not another
source of evidence. Supplying both returns `False`. The return type is an actual
`bool`, not a result object.

Only finite `Decimal` values are valid in this interface. Missing values,
float/string/integer/boolean entries, and non-finite values fail closed. The
caller must supply available results from the current request, never numbers
copied from the AI or user message. Missing results must not become zero.
An empty list permits ordinary text without numbers, but cannot authorize zero.

## Optional unit-aware checking

The required `list[Decimal]` interface contains no currency or metric metadata.
To retain currency checks when actual tool results are available, use:

```python
from app.ai.number_guard import verify_tool_results_text

check = verify_tool_results_text(draft, executed_tools)
if not check.valid:
    for issue in check.issues:
        print(issue.token, issue.reason)
```

Each supplied object needs `value`, `unit` and `status` attributes, matching the
AI module's `ToolResult`. No import from that module is required. Eligible
values are finite `Decimal` or integer values with `status="available"`.
Unavailable and invalid values are excluded. The returned `VerificationResult`
contains `.valid` and `.issues`; use `.valid`, not the object itself, as a boolean.

An explicit currency or percentage unit must match the evidence in this mode.
For example, `USD 5000` is rejected for an INR result. Bare numbers still match
any eligible metric, so units should be explicit in generated text.

## Number formats

| Text | Interpretation / policy |
|---|---|
| `5000`, `5,000.00` | Equivalent exact values; no rounding tolerance. |
| `1,25,000`, `125,000` | Indian and Western grouping are supported. |
| `INR -5000`, `−5000` | Negative values; sign must match. |
| `(INR 5000)` | Accounting notation for a negative amount. |
| `₹5000`, `Rs. 5000`, `5000 INR` | Supported currency notation; codes are uppercase. |
| `5k`, `5 lakh`, `5e3`, `five thousand` | Rejected rather than silently converted. |
| `NaN`, `Infinity`, malformed grouping | Rejected. |

Place signs directly before digits. Separated signs such as `- 5000`,
`− 5000` and `INR - 5000` are rejected rather than treated as positive. `$` means USD in unit-aware mode; `¥` is not
mapped to a currency. Percentages require unit `percent` in unit-aware mode;
ratios are not converted. Dates and list numbering are not exempted from checks.
Empty answers and text longer than 20,000 characters are rejected.

For dash bullets, include a label before the amount: `- Total credits: INR 5000`
is accepted. A numeric-only bullet such as `- 5000 INR` is rejected because the
dash is indistinguishable from a detached negative sign. Do not strip such signs
before checking; doing so could turn a negative claim into a positive amount.

## Structured verification upgrade

The old checker may accept `Total debits: INR 5000` when 5000 is actually the
credit total. The new checker requires the AI to return a JSON claim, checks
it against the matching metric, and builds the visible sentence itself.

Example response format:

```json
{
  "claims": [{
    "metric": "bank_total_credit",
    "value": "5000",
    "unit": "INR",
    "document_id": "statement-a",
    "period_start": "2026-10-01",
    "period_end": "2026-10-31"
  }]
}
```

The six fields are required strings. Values use plain decimal notation, with
no grouping, exponent or scale words. The root permits only `claims`, and each
claim permits only the six fields above. Extra labels, prose, duplicate JSON
keys and repeated claims are rejected. A single failed claim rejects the entire
answer and returns `text=None`.

For available credit evidence of INR 5000, the server renders:

```text
Total credits (2026-10-01 to 2026-10-31): INR 5000.
```

It rejects a changed metric, value, currency, document or either period boundary.
It requires the provider finish reason to be `stop` and no pending tool calls,
even if the response JSON and all values are otherwise correct. Unavailable
values never become zero. Duplicate evidence is rejected as ambiguous.

Supported metrics are the seven existing financial tool names in `LABELS`.
Current ratio uses `ratio`; the other metrics use an uppercase currency code.
Currency codes are compared exactly, not checked against an ISO currency list.
Dates must be valid canonical `YYYY-MM-DD`, with the start no later than the end.
For a balance-sheet snapshot, use its as-of date for both boundaries. Evidence
must cover one document per call. Multiple periods in that document are allowed.

### Chat and summary integration

The shared synthesis step in `guard_retry.py` builds claim candidates from the
executed tools and the server's document metadata. Strict chat renders these
claims locally. When configured, the summary provider returns every available
claim for validation. Missing reporting context fails
validation before synthesis, and unavailable values are omitted. The response
envelope carries the calculation IDs and source references from the tool run.

## Limits of structured checking

- It verifies claims against trusted evidence, not the underlying calculations
  or authenticity of source documents. Incorrect server-supplied context remains
  incorrect. Source-row citations are owned by the existing tools and routes.
- It renders fixed financial sentences rather than checking arbitrary prose.
  It does not verify advice, explanations or whether every requested metric was
  included. A provider `stop` signal is not a guarantee of a comprehensive answer.
- It does not add forecasting, history, cross-document comparison or new tools.
- With the flag off, these free-text limits apply to model-written chat replies.

## Limits of the original free-text checker

- Numeric membership does not verify metric meaning. “Debits were 5000” may
  pass when the evidence contains a credit of 5000.
- The boolean interface cannot verify currency: `USD 5000` can match a bare
  `Decimal("5000")`. Use the richer check when unit information exists.
- The guard trusts the supplied calculations. It does not recompute totals,
  inspect original documents or validate source references/reporting periods.
- Non-numeric claims and general prose meaning are not checked. Known number
  words are rejected, but this is not a complete natural-language parser.
- Conservative formatting rules may reject valid prose. Prompts should request
  full numeric digits, explicit currencies and no extra dates or numbered lists.

A passing result means supported numeric literals, not a guarantee that every
claim in the answer is correct. Automated tests are deterministic; live model
behaviour is verified separately in the integration branch.

## Verify bank analysis reports

Build scoped evidence from the trusted result of an executed bank analysis
function, before converting the result to JSON. Use the saved document's ID
and reporting dates. Select the facts that answer the user's request and
return the server-rendered lines with their source references.

```python
from app.ai.analysis_evidence import build_analysis_evidence
from app.ai.number_guard import verify_tool_results_text

evidence = build_analysis_evidence(
    report, document_id=document_id, period_start=period_start, period_end=period_end
)
selected = [fact for fact in evidence.facts if fact.key == "2026-02/total_debit"]
answer = "\n".join(fact.line for fact in selected)
check = verify_tool_results_text(answer, (), analysis_evidence=evidence)
```

Use `check.valid` before returning the answer. Track citations from
`fact.source_refs` for the selected facts only. Keep each answer to one report
and at most 50 facts. Empty evidence or an empty selection needs a fixed
unavailable or clarification response.

The adapter handles monthly cash flow, potential duplicates, recurring
transactions, spending categories and unusual transactions. The complete line
check preserves month and category context and labels recurrence dates as
expected. Calls without scoped evidence use the existing numeric-literal check.

### Structured claims from a bank analysis report

Use the same `build_analysis_evidence()` adapter for structured verification.
Build the permitted claim objects with `evidence.claim(fact)`. Put those
objects under a JSON `claims` array. Verify the completed provider reply with
`verify_analysis_claims_response()` in `claim_guard.py`, passing the actual
finish reason and tool-call state. Return the verified text and the
`source_refs` of the selected `analysis_facts` only. The verifier checks the
saved document, reporting period, metric scope, unit, and exact value.

The bank analysis report adapters are shared with the regular guard. The
chat tool registry controls when these reports are available to the assistant.
