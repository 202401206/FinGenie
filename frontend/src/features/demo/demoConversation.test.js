import { describe, expect, it, vi } from "vitest";
import { compareExact } from "../ai-v2/decimal.js";
import { prepareScenario } from "../ai-v2/scenario.js";
import { requestDemoChatV2 } from "./demoChatV2.js";
import { demoDocuments, demoLedger, loadDemoReport } from "./demoDocuments.js";
import { buildDemoAnswer } from "./demoConversation.js";

async function assistant(sample) {
  const report = await loadDemoReport(sample);
  const history = [];
  function ask(message) {
    const reply = buildDemoAnswer(
      sample,
      demoDocuments[sample].document,
      report,
      message,
      history,
    );
    history.push(
      { role: "user", content: message },
      { role: "assistant", content: reply.text },
    );
    return reply;
  }
  return { report, ask };
}

describe("the local demo Assistant", () => {
  it("uses the explicit percentage written as per cent", async () => {
    const { ask } = await assistant("bank");
    const result = ask("Reduce spending by 5 per cent");
    expect(result.blocks[0].type).toBe("scenario");
    expect(result.blocks[0].results[0].value).toBe("120");
  });

  it.each([
    "Reduce spending by minus 5 percent",
    "Reduce spending by negative 5 percent",
    "Reduce spending by 1,000%",
  ])("does not calculate a different rate for %s", async (question) => {
    const { ask } = await assistant("bank");
    const answer = ask(question);
    expect(answer.blocks.some(({ type }) => type === "scenario")).toBe(false);
  });

  it("greets and understands ordinary paraphrases without private calls", async () => {
    const request = vi.spyOn(globalThis, "fetch");
    const hello = await requestDemoChatV2({
      sample: "bank",
      message: "Hi!",
      history: [],
      signal: new AbortController().signal,
    });
    expect(hello.text).toMatch(/^Hi!/);
    expect(hello.blocks.map(({ type }) => type)).toEqual(["text"]);
    const { ask } = await assistant("bank");
    expect(ask("How much money did I receive?").text).toContain("₹1,500.00");
    expect(ask("What was my total outflow?").text).toContain("₹2,400.00");
    expect(ask("How much was left at the end?").text).toContain("₹9,100.00");
    expect(ask("What’s my credit score?").blocks).toHaveLength(1);
    const absent = ask("How much did I spend on restaurants?");
    expect(absent.text).toMatch(/couldn’t identify/);
    expect(absent.text).not.toMatch(/2,400/);
    expect(request).not.toHaveBeenCalled();
  });

  it("uses completed context for category details and exact variable scenarios", async () => {
    const { ask } = await assistant("bank");
    const spending = ask("Where did my money go?");
    expect(spending.text).toMatch(/Other.*75%/);
    const detail = ask("Why is that so high?");
    const entries = detail.blocks.find(({ type }) => type === "transactions");
    expect(entries.items).toHaveLength(3);
    expect(
      entries.items.map(({ source_ref }) => source_ref.source_rows[0]),
    ).toEqual([7, 12, 17]);
    expect(ask("What did I spend on groceries?").text).toMatch(
      /Food and Groceries.*₹600.00/,
    );
    const result = ask("What if I cut groceries by 16.67 percent?");
    const model = prepareScenario(result.blocks[0]);
    expect(model.calculate(model.initial)).toMatchObject({
      estimated_savings: "100.02",
      projected_net_cash_flow: "-799.98",
    });
    const revision = ask("What about 25%?");
    expect(revision.blocks[0].target_label).toBe("Food and Groceries");
    expect(revision.blocks[0].results[0].value).toBe("150");
    expect(ask("And 50%?").blocks[0].results[0].value).toBe("300");
    expect(ask("Cut groceries by -5%").blocks[0].type).toBe("text");
    expect(ask("What if I cut spending on books by 10%?").blocks[0].type).toBe(
      "text",
    );
    expect(
      ask("Cancel the streaming subscription").blocks[0].results[0].value,
    ).toBe("1800");
  });

  it("answers balance-sheet questions and withholds unusable ratios for the unreconciled sample", async () => {
    const good = await assistant("balance");
    const unreconciled = await assistant("unreconciled");
    expect(good.ask("Do the reported totals tie out?").text).toMatch(
      /sample reconciles/,
    );
    expect(good.ask("What’s the current ratio?").text).toContain("1.875×");
    expect(
      good
        .ask("Show assets, liabilities, and equity")
        .blocks.some(({ type }) => type === "table"),
    ).toBe(true);
    expect(unreconciled.ask("Does this balance sheet add up?").text).toContain(
      "₹1,00,000.00",
    );
    const liquidity = unreconciled.ask("What about liquidity?");
    expect(liquidity.blocks[0].type).toBe("unavailable");
    expect(liquidity.blocks[0].reason).not.toBe(liquidity.text);
    expect(liquidity.text).not.toContain("1.875");
  });

  it("keeps both ledgers consistent with their own report totals and source rows", async () => {
    for (const sample of ["bank", "partial"]) {
      const { report, ask } = await assistant(sample);
      const rows = demoLedger(sample);
      for (const [key, calculate] of [
        ["total_credit", rows.reduce((sum, row) => sum + row.credit, 0)],
        ["total_debit", rows.reduce((sum, row) => sum + row.debit, 0)],
        ["closing_balance", rows.at(-1).balance],
      ]) {
        expect(
          compareExact(
            report.metrics.find(({ id }) => id === key).value,
            String(calculate),
          ),
        ).toBe(0);
      }
      expect(ask("Show the transaction ledger").blocks[0].items).toHaveLength(
        rows.length,
      );
    }
    const partial = await assistant("partial");
    expect(partial.ask("What is the closing balance?").text).toContain(
      "₹12,500.00",
    );
    expect(
      partial.ask("Can you show the cash runway forecast?").blocks[0].type,
    ).toBe("unavailable");
    expect(demoLedger("balance")).toBeNull();
    expect(demoLedger("unreconciled")).toBeNull();
  });
});
