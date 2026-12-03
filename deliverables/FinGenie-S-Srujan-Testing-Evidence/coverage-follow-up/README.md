# Number Guard coverage follow-up

S Srujan tested the FinGenie source at `e08b026b961f5fbd5129f3909cf62f65e7a33990` with the local boundary tests. The supplemental run adds 31 cases for reporting periods, source citations, monetary units, report scope, and structured JSON validation. The focused AI suite passed 360 tests and the full backend suite passed 2,154 tests. Production code was unchanged.

| File | Statements covered | Branches covered |
| --- | ---: | ---: |
| `number_guard.py` | 90/90 | 44/44 |
| `claim_guard.py` | 132/132 | 66/66 |
| `analysis_evidence.py` | 148/148 | 89/90 |
| Selected total | 370/370 | 199/200 |

The remaining branch is the fallthrough after the final supported calculation type. The function rejects unsupported calculations before that dispatch. The coverage log shows the path as uncovered. The figures apply to these three files.

The runnable test is staged locally under `backend/tests/ai/`. This folder includes the test, focused and full backend results, and Coverage.py evidence. From `backend/`, run:

```text
python -m coverage run --branch --source=app.ai -m pytest -q tests/ai
python -m coverage report --include='*/number_guard.py,*/analysis_evidence.py,*/claim_guard.py' --show-missing
```
