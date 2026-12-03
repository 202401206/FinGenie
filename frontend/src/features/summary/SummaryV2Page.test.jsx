import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { PreferencesContext } from "../../hooks/usePreferences.js";
import { decodeSummary } from "../ai-v2/contracts.js";
import { FinancialTable } from "../ai-v2/components/FinancialTable.jsx";
import SummaryV2Page from "./SummaryV2Page.jsx";
import bank from "../../../../contracts/examples/ai-v2/summary-bank.json?raw";
import partial from "../../../../contracts/examples/ai-v2/summary-partial.json?raw";
import unreconciled from "../../../../contracts/examples/ai-v2/summary-unreconciled.json?raw";

function tree(raw, privacy = false, summaryProps = {}) {
  const report = decodeSummary(raw);
  return (
    <MemoryRouter>
      <PreferencesContext.Provider value={{ interface: { privacy } }}>
        <SummaryV2Page
          summary={{
            status: "success",
            report,
            generate: vi.fn(),
            ...summaryProps,
          }}
          documentMetadata={{
            original_filename: "sensitive-file.xlsx",
            document_type: report.document_type,
            status: "parsed",
          }}
        />
      </PreferencesContext.Provider>
    </MemoryRouter>
  );
}

it("renders available exhibits beside partial and unavailable states", () => {
  render(tree(partial));
  expect(
    screen.getByRole("heading", { name: "Cash flow", level: 2 }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Monthly Cash Flow" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("Month-over-Month Comparison"),
  ).not.toBeInTheDocument();
  const outlook = screen.getByRole("region", { name: "Balance outlook" });
  expect(
    within(outlook).getByText("Unavailable", { exact: true }),
  ).toBeInTheDocument();
});

it("shows the reconciliation diagnostic and suppresses unusable ratios", async () => {
  const user = userEvent.setup();
  render(tree(unreconciled));
  expect(screen.getByText("Unreconciled", { exact: true })).toBeInTheDocument();
  expect(
    screen.getByRole("table", { name: "Balance Sheet Position" }),
  ).toBeInTheDocument();
  const section = screen.getByRole("region", {
    name: "Liquidity and leverage",
  });
  expect(
    within(section).getAllByText("Unavailable", { exact: true }),
  ).toHaveLength(3);
  await user.click(
    screen.getByRole("button", { name: "Classified components" }),
  );
  expect(
    screen.getByRole("heading", { name: "Asset & Liability Composition" }),
  ).toBeInTheDocument();
});

it("ascends through exact decimals and expands a lengthy table", async () => {
  const user = userEvent.setup();
  const table = {
    title: "Exact entries",
    status: "available",
    columns: [{ key: "debit", label: "Debit", type: "currency", unit: "USD" }],
    rows: Array.from({ length: 8 }, (_, index) => ({
      debit: `9007199254740993.123${7 - index}`,
    })),
  };
  render(<FinancialTable table={table} />);
  expect(screen.getAllByRole("row")).toHaveLength(7);
  await user.click(screen.getByRole("button", { name: "Debit" }));
  expect(screen.getAllByRole("cell")[0]).toHaveTextContent(
    "USD 9,007,199,254,740,993.123",
  );
  expect(screen.getAllByRole("cell")[1]).toHaveTextContent(
    "USD 9,007,199,254,740,993.1231",
  );
  await user.click(screen.getByRole("button", { name: "Show all 8 rows" }));
  expect(screen.getAllByRole("row")).toHaveLength(9);
  expect(screen.getByRole("columnheader", { name: "Debit" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
});

it("keeps chart readouts exact and removes sensitive content before print when privacy is on", async () => {
  const user = userEvent.setup();
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  const withExact = bank.replace(
    /("labels": \[\s*"2026-01"[\s\S]+?"data": \[\s*)\d+/,
    (_, prefix) => prefix + "9007199254740993.1234",
  );
  const view = render(tree(withExact));
  const cashFlow = screen.getByRole("region", { name: "Cash flow" });
  const point = within(cashFlow).getByLabelText("Inspect monthly cash flow");
  expect(
    within(cashFlow).getByLabelText("Selected chart values"),
  ).toHaveTextContent("₹9,00,71,99,25,47,40,993.1234");
  await user.selectOptions(point, "1");
  expect(
    within(cashFlow).getByLabelText("Selected chart values"),
  ).not.toHaveTextContent("1234");
  await user.click(screen.getByRole("link", { name: "Balance outlook" }));
  expect(
    screen.getByRole("heading", { name: "Balance outlook" }),
  ).toHaveFocus();
  expect(screen.getByRole("link", { name: "Balance outlook" })).toHaveAttribute(
    "aria-current",
    "location",
  );
  fireEvent.click(screen.getByRole("button", { name: "Print report" }));
  expect(print).toHaveBeenCalledOnce();
  view.rerender(tree(withExact, true));
  expect(screen.getByRole("status")).toHaveTextContent(
    "Financial report hidden in Privacy mode.",
  );
  expect(view.container.innerHTML).not.toMatch(
    /sensitive-file|1234|sourceRow|Selected chart values|<svg/,
  );
  expect(
    screen.queryByRole("button", { name: "Print report" }),
  ).not.toBeInTheDocument();
});
