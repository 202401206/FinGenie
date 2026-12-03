# Local JMeter verification

This fixture combines the FinGenie API, repository code, and disposable PGlite SQL with synthetic Auth and Storage. It binds to loopback and creates one synthetic bank workspace per virtual client. Every dashboard and analysis request must return HTTP 200, the selected workspace ID, and the expected net cash flow of INR 2,500.

Requirements are the backend development dependencies, Node dependencies in `supabase/tests`, and Apache JMeter 5.6.3. From the repository root, install the SQL dependencies with `npm ci --prefix supabase/tests`. From `backend/`, start the fixture:

```sh
python -m performance.local_server --port 8765 --fixtures /absolute/new/path/users.csv
```

In a second terminal, create a fresh results directory and copy `performance/normal-load.jmx` and `performance/stress.jmx` into it. Run from `backend/`:

```sh
python -m performance.run_campaign --jmeter /absolute/path/to/jmeter \
  --port 8765 --fixtures /absolute/new/path/users.csv --output /absolute/new/results
```

Normal stages use 1, 5, and 10 clients. The stress stages use 15 and 20 clients. The plans stop the current stage on a failed sample. The runner stops escalation after an incomplete stage, a failed assertion, a rate limit, or a threshold breach. It attempts recovery with five clients and records health before and after recovery. It saves raw JTL, HTML dashboards, console logs, and a summary with a separate 429 count.

Keep the generated fixture CSV outside tracked files. The plans target loopback and exercise authenticated dashboard and analysis reads. The results characterize the local fixture and workload.

To verify the runner’s stop and recovery behavior without starting JMeter, run `python -m pytest tests/performance -q`.
