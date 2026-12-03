import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as transport from "../src/services/api.js";
const checks = [
  [
    "Confirmed authenticated response export (Shlok Patel)",
    typeof transport.apiRequestWithResponse === "function",
  ],
  [
    "Auth contract entry (Shlok Patel)",
    ["../src/features/auth/index.js", "../src/features/auth/index.jsx"].some(
      (path) => existsSync(fileURLToPath(new URL(path, import.meta.url))),
    ),
  ],
  ...[
    "auth/pages/AuthCallbackPage",
    "auth/pages/ForgotPasswordPage",
    "auth/pages/ResetPasswordPage",
    "dashboard/DashboardPage",
    "assistant/AssistantPage",
    "summary/AISummaryPage",
    "../app/WorkspacePages",
  ].map((path) => [
    path,
    existsSync(
      fileURLToPath(new URL(`../src/features/${path}.jsx`, import.meta.url)),
    ),
  ]),
];
for (const [name, present] of checks)
  console.log(`${present ? "PRESENT" : "MISSING"}: ${name}`);
console.log(
  "Static presence only; passing still requires owner contract review and live acceptance with disposable users.",
);
if (checks.some(([, present]) => !present)) process.exitCode = 1;
