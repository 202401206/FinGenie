import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "./context/AuthContext.jsx";
import { App } from "./App.jsx";
import { setSupabaseClientForTesting } from "./services/supabase.js";

// These cases deliberately exercise the missing-transport boundary.
vi.mock("./services/api.js", async (original) => ({
  ...(await original()),
  apiRequestWithResponse: undefined,
}));
beforeEach(() =>
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "test-token" } },
      }),
    },
  }),
);
afterEach(() => setSupabaseClientForTesting(null));

function mockBackendFetch({ workspaces = [], attempts = [] } = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation((url) => {
    const target = String(url);
    if (target.includes("/upload-attempts")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () =>
          target.includes("?")
            ? { items: attempts, total: attempts.length, limit: 50, offset: 0 }
            : attempts[0],
      });
    }
    if (target.includes("/me/preferences")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ default_currency: "INR", theme: "light" }),
      });
    }
    if (target.includes("/workspaces")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          items: workspaces,
          total: workspaces.length,
          limit: 50,
          offset: 0,
        }),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({}),
    });
  });
}

function renderWithAuth(initialEntry = "/upload", authValue = null) {
  const value = authValue ?? {
    session: { access_token: "test-token" },
    user: {
      id: "user-1",
      email: "shlok@example.test",
      user_metadata: { full_name: "Shlok Thakkar" },
    },
    loading: false,
  };

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider value={value}>
        <App />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("FinGenie frontend (Upload, Settings, Navigation)", () => {
  it("navigates between Home, Settings, and workspace selection via Sidebar links", async () => {
    const user = userEvent.setup();
    mockBackendFetch();

    renderWithAuth("/upload");

    expect(
      await screen.findByRole("heading", { name: "Upload document" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Upload" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await user.click(screen.getByRole("link", { name: "Settings" }));
    expect(
      await screen.findByRole("heading", { name: "Account information" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await user.click(screen.getByRole("link", { name: "Transactions" }));
    expect(
      screen.getByRole("heading", { name: "Choose a workspace" }),
    ).toBeInTheDocument();
  });

  it("toggles the responsive mobile sidebar menu state", async () => {
    const user = userEvent.setup();
    mockBackendFetch();

    const { container } = renderWithAuth("/upload");

    const menuButton = await screen.findByRole("button", {
      name: "Open navigation",
    });
    const drawer = container.querySelector("#fg-mobile-navigation");

    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(drawer.open).toBe(false);

    await user.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");
    expect(drawer.open).toBe(true);
  });

  it("validates unsupported files and displays recent workspaces on UploadPage", async () => {
    const user = userEvent.setup();
    mockBackendFetch({
      workspaces: [
        {
          id: "ws-1",
          name: "HDFC Savings Oct",
          user_type: "personal",
          document_type: "bank_statement",
          created_at: "2026-10-15T10:00:00Z",
        },
      ],
    });

    renderWithAuth("/upload");

    expect(
      await screen.findByRole("link", { name: "HDFC Savings Oct" }),
    ).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText("Workspace type"),
      "personal",
    );

    const fileInput = screen.getByLabelText("Choose file");
    const pdfFile = new File(["%PDF-1.4"], "statement.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    expect(screen.getAllByRole("alert").at(-1)).toHaveTextContent(
      "Only CSV and XLSX files are supported.",
    );
  });

  it("renders account controls and confirmed preferences with unavailable mutations", async () => {
    mockBackendFetch();

    renderWithAuth("/settings");

    expect(await screen.findByLabelText("Full name")).toHaveValue(
      "Shlok Thakkar",
    );
    const emailInput = screen.getByLabelText("Email address");
    expect(emailInput).toHaveValue("shlok@example.test");
    expect(emailInput).toHaveAttribute("readonly");

    const currencySelect = await screen.findByLabelText("Default currency");
    expect(currencySelect).toHaveValue("INR");

    expect(screen.getByRole("button", { name: "Save name" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Request email change" }),
    ).toBeDisabled();
    expect(currencySelect).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Delete all financial data" }),
    ).toBeDisabled();
  });
});

it("disables upload before sending any mutation when transport confirmation is unavailable", async () => {
  const fetchMock = mockBackendFetch();
  renderWithAuth("/upload");
  expect(
    screen.getByRole("button", { name: "Upload document" }),
  ).toBeDisabled();
  expect(screen.getByText("Uploads unavailable")).toBeInTheDocument();
  await userEvent.upload(
    screen.getByLabelText("Choose file"),
    new File(["a,b"], "synthetic.csv"),
  );
  expect(
    fetchMock.mock.calls.every(
      ([, options]) => !options?.method || options.method === "GET",
    ),
  ).toBe(true);
});
it("never mounts private routes while auth is unavailable", () => {
  const fetchMock = mockBackendFetch();
  renderWithAuth("/documents/private-id", {
    status: "unavailable",
    user: null,
  });
  expect(screen.getByText("Sign-in service unavailable")).toBeInTheDocument();
  expect(
    screen.queryByRole("navigation", { name: "Main navigation" }),
  ).not.toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("allows discovery while keeping recovery disabled without the confirmed-response transport", async () => {
  const fetchMock = mockBackendFetch({
    attempts: [{ attempt_id: "original", status: "pending", receipt: null }],
  });
  renderWithAuth("/upload");
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Find recent attempts" }),
  );
  await user.click(
    await screen.findByRole("button", { name: /original · pending/ }),
  );
  expect(
    await screen.findByRole("button", { name: "Recover this attempt" }),
  ).toBeDisabled();
  expect(
    screen.getByText(
      /recovery awaits the authenticated response-confirmation update/,
    ),
  ).toBeInTheDocument();
  expect(
    fetchMock.mock.calls.every(
      ([, options]) => !options?.method || options.method === "GET",
    ),
  ).toBe(true);
});

it("restores a pending deletion barrier while keeping account preferences accessible", async () => {
  localStorage.setItem(
    "fingenie:delete-financial-data:user-1",
    "00000000-0000-4000-8000-000000000021",
  );
  const fetchMock = mockBackendFetch();
  renderWithAuth("/documents");
  expect(
    screen.getByText("Financial data hidden during deletion"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Refresh library" }),
  ).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(await screen.findByLabelText("Default currency")).toHaveValue("INR");
  expect(
    screen.getByRole("button", { name: "Resume deletion" }),
  ).toBeDisabled();
  expect(screen.getByLabelText("Email address")).toHaveValue(
    "shlok@example.test",
  );
  expect(
    fetchMock.mock.calls.every(
      ([url, options]) =>
        !String(url).includes("/workspaces") && options?.method !== "DELETE",
    ),
  ).toBe(true);
});

it("hides in-flight financial reads on cross-tab deletion and refetches after settlement", async () => {
  let finishOld;
  let readOptions;
  const fetchMock = mockBackendFetch();
  fetchMock.mockImplementation((url, options) => {
    if (String(url).includes("/workspaces")) {
      readOptions = options;
      return new Promise((resolve) => {
        finishOld = resolve;
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({ default_currency: "INR", theme: "light" }),
    });
  });
  renderWithAuth("/documents");
  await waitFor(() => expect(finishOld).toBeDefined());
  localStorage.setItem(
    "fingenie:delete-financial-data:user-1",
    "00000000-0000-4000-8000-000000000022",
  );
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "fingenie:delete-financial-data:user-1",
      }),
    ),
  );
  expect(readOptions.signal.aborted).toBe(true);
  expect(
    screen.getByText("Financial data hidden during deletion"),
  ).toBeInTheDocument();
  await act(async () =>
    finishOld({
      ok: true,
      status: 200,
      json: async () => ({
        items: [{ id: "old", name: "Deleted workspace" }],
        total: 1,
        offset: 0,
        limit: 50,
      }),
    }),
  );
  expect(screen.queryByText("Deleted workspace")).not.toBeInTheDocument();
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      items: [{ id: "fresh", name: "Fresh workspace" }],
      total: 1,
      offset: 0,
      limit: 50,
    }),
  });
  localStorage.removeItem("fingenie:delete-financial-data:user-1");
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "fingenie:delete-financial-data:user-1",
      }),
    ),
  );
  expect(
    await screen.findByRole("link", { name: "Fresh workspace" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Deleted workspace")).not.toBeInTheDocument();
});
it("keeps deletion controls accessible through a trailing-slash settings URL", async () => {
  localStorage.setItem(
    "fingenie:delete-financial-data:user-1",
    "00000000-0000-4000-8000-000000000023",
  );
  mockBackendFetch();
  renderWithAuth("/settings/");
  expect(
    await screen.findByRole("button", { name: "Resume deletion" }),
  ).toBeDisabled();
  expect(
    screen.queryByText("Financial data hidden during deletion"),
  ).not.toBeInTheDocument();
});
