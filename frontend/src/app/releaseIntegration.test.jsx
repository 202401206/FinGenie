import { beforeEach, afterEach, it, expect, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { App } from "../App.jsx";
import { AuthContext } from "../context/AuthContext.jsx";
import { setSupabaseClientForTesting } from "../services/supabase.js";
import dashboard from "../../../contracts/examples/bank-dashboard.json";

const workspace = {
  id: dashboard.workspace_id,
  name: "Release synthetic workspace",
  user_type: "personal",
  document_type: "bank_statement",
};
const document = {
  id: dashboard.document_id,
  original_filename: "release-synthetic.csv",
  status: "parsed",
  ...dashboard.metadata,
};
const page = (items) => ({ items, total: items.length, limit: 50, offset: 0 });
const reply = (text) => ({
  text,
  calculation_ids: ["bank.total_credit.v1"],
  source_refs: [
    {
      document_id: document.id,
      sheet_name: null,
      source_rows: [6],
      field_paths: ["transactions[0].credit"],
    },
  ],
  disclaimer: "This is not financial advice.",
});
let identity;
let requests;
let pendingSummary;
let summarySignal;
function auth() {
  return {
    status: "authenticated",
    loading: false,
    updateProfile: vi.fn(),
    user: { id: identity, email: `${identity}@example.test` },
    session: { access_token: identity },
  };
}
function tree(route = `/workspaces/${workspace.id}/dashboard`) {
  return (
    <MemoryRouter initialEntries={[route]}>
      <AuthContext.Provider value={auth()}>
        <App />
      </AuthContext.Provider>
    </MemoryRouter>
  );
}
beforeEach(() => {
  identity = "owner-a";
  requests = [];
  pendingSummary = null;
  summarySignal = null;
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: identity } },
      }),
    },
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url, options = {}) => {
      const path = new URL(url).pathname;
      requests.push({ path, options });
      if (path.endsWith("/me/preferences"))
        return Response.json({ default_currency: "INR", theme: "light" });
      if (options.headers.Authorization !== "Bearer owner-a")
        return Response.json(
          {
            detail: {
              code: "workspace_not_found",
              message: "Workspace not found",
            },
          },
          { status: 404 },
        );
      if (path.endsWith("/summary")) {
        if (pendingSummary) {
          summarySignal = options.signal;
          return new Promise((resolve) => {
            pendingSummary.resolve = resolve;
          });
        }
        return Response.json(reply("Verified synthetic summary."));
      }
      if (path.endsWith("/chat"))
        return Response.json(reply("Verified synthetic answer."));
      if (path.endsWith("/dashboard")) return Response.json(dashboard);
      if (path.endsWith("/analysis")) return Response.json(dashboard.analysis);
      if (path.endsWith("/transactions")) return Response.json(page([]));
      if (path.endsWith("/workspaces")) return Response.json(page([workspace]));
      if (path.endsWith(`/workspaces/${workspace.id}`))
        return Response.json({ workspace, documents: [document] });
      throw new Error(`Unexpected synthetic request: ${path}`);
    },
  );
});
afterEach(() => setSupabaseClientForTesting(null));

it("connects real dashboard, summary, assistant and ledger routes using one authenticated workspace", async () => {
  const user = userEvent.setup();
  render(tree());
  await screen.findByText("Financial Statement Dashboard");
  const generate = await screen.findByRole("button", { name: /^Generate/i });
  await waitFor(() => expect(generate).not.toBeDisabled());
  await user.click(generate);
  await screen.findByText("Verified synthetic summary.");
  await user.click(screen.getByRole("link", { name: "AI Summary" }));
  await screen.findByText("Verified synthetic summary.");
  expect(requests.filter((r) => r.path.endsWith("/summary"))).toHaveLength(1);
  await user.click(screen.getByRole("link", { name: "AI Assistant" }));
  await user.type(
    await screen.findByRole("textbox", { name: /question|message/i }),
    "What is my total credit?",
  );
  await user.click(screen.getByRole("button", { name: "Send question" }));
  await screen.findByText("Verified synthetic answer.");
  await user.click(screen.getByRole("link", { name: "Transactions" }));
  await screen.findByRole("heading", { name: "Transactions", level: 1 });
  const summaryRequest = requests.find((r) => r.path.endsWith("/summary"));
  const chatRequest = requests.find((r) => r.path.endsWith("/chat"));
  expect(JSON.parse(summaryRequest.options.body)).toEqual({});
  expect(JSON.parse(chatRequest.options.body)).toEqual({
    message: "What is my total credit?",
  });
});

it("invalidates pending financial replies on an account change and never mounts a denied workspace", async () => {
  pendingSummary = {};
  const user = userEvent.setup();
  const view = render(tree());
  const generate = await screen.findByRole("button", { name: /^Generate/i });
  await waitFor(() => expect(generate).not.toBeDisabled());
  await user.click(generate);
  await waitFor(() => expect(pendingSummary.resolve).toBeTypeOf("function"));
  const finish = pendingSummary.resolve;
  identity = "owner-b";
  view.rerender(tree());
  await screen.findByText("Workspace unavailable");
  expect(summarySignal.aborted).toBe(true);
  await act(async () =>
    finish(Response.json(reply("Old account private result."))),
  );
  expect(
    screen.queryByText("Old account private result."),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /^Generate/i }),
  ).not.toBeInTheDocument();
});

it("keeps the synthetic demo usable without a live account or backend", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/demo"]}>
      <App />
    </MemoryRouter>,
  );
  expect(screen.getByText("FinGenie synthetic demo")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "AI Assistant" }));
  expect(
    await screen.findByRole("button", { name: "Send question" }),
  ).toBeInTheDocument();
  await user.selectOptions(
    screen.getByLabelText("Sample document"),
    "balance_sheet",
  );
  await user.click(screen.getByRole("button", { name: "AI Summary" }));
  expect(screen.getByText("Sample Bank Statement.csv")).toBeInTheDocument();
  expect(
    screen.queryByText("Sample Balance Sheet.xlsx"),
  ).not.toBeInTheDocument();
  expect(requests).toHaveLength(0);
});

it("uses keyboard navigation and account-local privacy and motion controls without reloading workspace data", async () => {
  const user = userEvent.setup();
  render(tree("/documents"));
  const libraryItem = await screen.findByRole("link", { name: workspace.name });
  libraryItem.focus();
  await user.keyboard("{Control>}k{/Control}");
  const search = screen.getByRole("combobox", { name: "Search commands" });
  expect(search).toHaveFocus();
  await user.type(search, "settings");
  await user.keyboard("{ArrowDown}{Enter}");
  await screen.findByRole("heading", { name: "Settings", level: 1 });
  const privacy = screen.getByRole("checkbox", { name: /Privacy mode/ });
  await user.click(privacy);
  await user.click(
    screen.getByRole("checkbox", { name: /Interface animations/ }),
  );
  expect(globalThis.document.documentElement.dataset.motion).toBe("off");
  const trigger = screen.getByRole("button", { name: "Search commands" });
  await user.click(trigger);
  fireEvent(
    globalThis.document.querySelector("dialog[open]"),
    new Event("cancel", { cancelable: true }),
  );
  expect(trigger).toHaveFocus();
  await user.keyboard("{Alt>}{Shift>}b{/Shift}{/Alt}");
  expect(
    screen.getByRole("button", { name: "Expand sidebar" }),
  ).toBeInTheDocument();
  const name = screen.getByLabelText("Full name");
  await user.click(name);
  expect(name).toHaveFocus();
  await user.keyboard("{Alt>}{Shift>}b{/Shift}{/Alt}");
  expect(
    screen.getByRole("button", { name: "Expand sidebar" }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("link", { name: "Documents" }));
  await screen.findByRole("link", { name: "Workspace hidden" });
  expect(screen.queryByText(workspace.name)).not.toBeInTheDocument();
  expect(requests.filter((r) => r.path.endsWith("/workspaces"))).toHaveLength(
    1,
  );
});
