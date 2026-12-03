# Deployed browser smoke check

Observed on 3 December 2026 IST at https://fingenie-web.onrender.com in the ChatGPT in-app browser. This was a signed-in session with zero workspaces. The deployed frontend revision was not confirmed during this smoke check.

| Screen | Observation | Evidence scope |
| --- | --- | --- |
| Documents | The authenticated page loaded and showed an empty workspace list. | Signed-in navigation and empty state passed. |
| Upload | The Workspace type and Document type selectors, file picker, and Interrupted upload recovery section rendered. | Screen rendered. Upload and recovery behavior were not exercised. |
| Settings | Account, preferences, and delete-data controls rendered. | Screen rendered. No settings were saved and no data was deleted. |
| Dashboard | The page prompted the user to choose a workspace. | Empty-state prompt passed. Populated dashboard and ledger are unverified in this browser session. |

## Follow-up with disposable Account A

The user approved switching the browser to disposable Account A. The following results were visible on the deployed frontend during the same browser verification. The frontend revision was not confirmed from the page.

| Check | Expected | Observed | Result |
| --- | --- | --- | --- |
| Sign-in and workspace discovery | Sign-in opens Documents and shows the seeded workspace | Sign-in landed on Documents with one bank-statement workspace | Pass |
| Populated dashboard | INR 5,000 credits, INR 2,500 debits, INR 2,500 net cash flow | All three amounts matched the preflight totals for the synthetic statement | Pass |
| Dashboard source evidence | Net cash flow links to source rows 6, 7, and 8 | Evidence expanded with rows 6, 7, and 8 and linked to the first source row | Pass |
| Populated transaction ledger | Exactly three rows for the synthetic statement | Salary credit INR 5,000, rent debit INR 2,000, groceries debit INR 500, closing balance INR 12,500. One page with previous and next disabled | Pass |

This closes the dashboard and ledger smoke checks for this browser and fixture. It adds deployed sign-in evidence for one disposable account. Other frontend/browser journeys, write scenarios, and AI generation still need their own executed evidence.

HOST-001 read-only remains passed based on Rashi’s 25 checks. Hosted write scenarios require separate authorization and a dataset reserved for those tests. Live AI, hosted performance remediation, and release sign-off are tracked separately.

## Summary and Assistant screen checks

| Check | Expected | Observed | Result |
| --- | --- | --- | --- |
| Selected document Summary | Load the chosen statement and show verified calculations for the populated workspace | Summary displayed the correct source, period and INR currency. It showed INR 5,000 credits, INR 2,500 debits, INR 2,500 net cash flow, and INR 12,500 closing balance. | Pass for read-only rendering |
| Selected document Assistant | Show the current statement, suggested questions, and a composer | Assistant loaded the synthetic statement in INR and displayed four suggested questions and the composer. | Pass for screen access |
| Generated Chat | Ask once for net cash flow. Expected INR 2,500. | The Assistant returned a Net Cash Flow Overview with INR 2,500 on Account A’s synthetic statement. | Pass for deployed Chat |
| Generated Summary | Generate once. Expected credits INR 5,000, debits INR 2,500, net cash flow INR 2,500, and closing balance INR 12,500. | The executive summary displayed all four expected values and showed a generated timestamp of 22:47 IST. | Pass for deployed Summary |

The UI confirmed the generated output for both workflows. It did not expose evidence identifying a live Groq or Gemini call. HOST-003 remains unverified until the provider execution is confirmed from backend evidence.
