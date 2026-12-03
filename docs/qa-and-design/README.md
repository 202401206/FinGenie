# FinGenie QA, System Design & Object Design Deliverables

> **Branch:** QA & System Design submission branch (created from clean `main` at `e08b026`)
> **Owner Role:** QA Team (System / Black-Box / Acceptance Testing & System / Object Design)
> **Privacy Note:** Uses synthetic test fixtures and role-based ownership labels only. Zero personal/student names, private paths, API keys, passwords, or access tokens are stored in this directory.

## Deliverable Index

| Deliverable | Markdown Source | PDF Output | Scope |
| :--- | :--- | :--- | :--- |
| **1. System, Black-Box & Acceptance Testing Report** | [`System_Black_Box_Acceptance_Testing.md`](System_Black_Box_Acceptance_Testing.md) | [`System_Black_Box_Acceptance_Testing.pdf`](System_Black_Box_Acceptance_Testing.pdf) | Black-box execution, acceptance status, missing teammate evidence, Requirement Traceability Matrix, defects & retest results |
| **2. System Design Document** | [`System_Design.md`](System_Design.md) | [`System_Design.pdf`](System_Design.pdf) | 4-tier architecture, 17 REST endpoints, Auth/RLS isolation, storage/recovery/deletion lifecycle, analytics, AI safety guards |
| **3. Object Design Document** | [`Object_Design.md`](Object_Design.md) | [`Object_Design.pdf`](Object_Design.pdf) | Verified Pydantic schemas, DB read/write models, services, repositories, AI providers/guards, class & sequence diagrams |

## Directory Structure

- `diagrams/` — Editable Mermaid source diagrams (`.mmd`) and vector `.svg` exports rendered from those exact sources:
  - `black-box-test-boundary.mmd` / `.svg`
  - `system-architecture.mmd` / `.svg`
  - `auth-and-isolation-flow.mmd` / `.svg`
  - `upload-recovery-lifecycle.mmd` / `.svg`
  - `domain-and-response-schemas-class.mmd` / `.svg`
  - `services-repositories-ai-class.mmd` / `.svg`
  - `workflow-upload-to-analysis-sequence.mmd` / `.svg`
  - `workflow-ai-chat-guard-sequence.mmd` / `.svg`
- `evidence/` — Sanitized test outputs and environment probes:
  - `verify_sprint3_report.json`
  - `black-box-test-results.txt`
  - `frontend-verification.txt`
  - `local-backend-probe.txt`
- Executable black-box system test suite: [`../../backend/tests/system/test_black_box_system.py`](../../backend/tests/system/test_black_box_system.py)

## Remaining Release Blockers

1. Local backend `http://127.0.0.1:8000` is not running (`WinError 10061` refused) and `.env` credentials are not present; live hosted Supabase & live LLM tests remain **BLOCKED**.
2. Browser GUI evidence reports/screenshots from the Auth, Upload/Settings, Dashboard, and Summary/Assistant Frontend Owners are not yet submitted.
3. Final Team Leader release sign-off remains pending (`"release_approved": false`).
