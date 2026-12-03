import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  capabilities,
  capabilityAvailability,
  capabilityHelpQuery,
} from "../src/features/assistant/capabilities.js";

test("the Assistant explorer lists every backend financial tool exactly once", () => {
  const source = readFileSync(
    new URL("../../backend/app/ai/tools.py", import.meta.url),
    "utf8",
  );
  const registry = source.slice(
    source.indexOf("FINANCIAL_TOOLS:"),
    source.indexOf("class ToolExecutionError"),
  );
  const names = [...registry.matchAll(/"name": "([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.equal(names.length, 19);
  assert.deepEqual(capabilities.map(({ id }) => id).sort(), names.sort());
  assert.ok(
    capabilities.every(({ title, prompt }) => title.trim() && prompt.trim()),
  );
});

test("capability help recognizes discovery questions without intercepting financial requests", () => {
  for (const question of [
    "/help",
    "/tools",
    "What can you do?",
    "How can you help me?",
    "Show me what you can do",
    "List your financial tools.",
  ])
    assert.equal(capabilityHelpQuery(question), "", question);
  assert.equal(capabilityHelpQuery("/TOOLS monthly flow"), "monthly flow");
  for (const question of [
    "What can you do about duplicate transactions?",
    "Help me understand my cash flow",
    "Compare these tools with my last statement",
  ])
    assert.equal(capabilityHelpQuery(question), null, question);
});

test("availability accounts for document scope, legacy tools and incomplete sample data", () => {
  const tool = (id) => capabilities.find((entry) => entry.id === id);
  const context = { documentType: "bank_statement", version: "2.0" };
  assert.equal(
    capabilityAvailability(tool("bank_total_credit"), context).available,
    true,
  );
  assert.equal(
    capabilityAvailability(tool("balance_sheet_current_ratio"), context).label,
    "Balance sheets only",
  );
  assert.equal(
    capabilityAvailability(tool("financial_calculator"), context).label,
    "V1 only",
  );
  assert.equal(
    capabilityAvailability(tool("financial_calculator"), {
      ...context,
      version: "1.0",
    }).available,
    true,
  );
  assert.equal(
    capabilityAvailability(tool("bank_projections"), {
      ...context,
      demo: true,
      demoSample: "partial",
    }).label,
    "Unavailable in this demo",
  );
});
