import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "./context/AuthContext.jsx";
import { App } from "./App.jsx";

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
  it("navigates between Home, Settings, and placeholder pages via Sidebar links", async () => {
    const user = userEvent.setup();
    mockBackendFetch();

    renderWithAuth("/upload");

    expect(
      screen.getByRole("heading", { name: "Upload document" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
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
      screen.getByRole("heading", { level: 2, name: "Transactions" }),
    ).toBeInTheDocument();
  });

  it("toggles the responsive mobile sidebar menu state", async () => {
    const user = userEvent.setup();
    mockBackendFetch();

    const { container } = renderWithAuth("/upload");

    const menuButton = screen.getByRole("button", { name: "Menu" });
    const sidebar = container.querySelector(".fg-sidebar");

    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(sidebar).not.toHaveClass("open");

    await user.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");
    expect(sidebar).toHaveClass("open");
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

  it("renders SettingsPage account fields, saved preferences, and delete confirmation", async () => {
    const user = userEvent.setup();
    mockBackendFetch();

    renderWithAuth("/settings");

    expect(screen.getByLabelText("Full name")).toHaveValue("Shlok Thakkar");
    const emailInput = screen.getByLabelText("Email address");
    expect(emailInput).toHaveValue("shlok@example.test");
    expect(emailInput).toHaveAttribute("readonly");

    const currencySelect = await screen.findByLabelText("Default currency");
    expect(currencySelect).toHaveValue("INR");

    await user.click(screen.getByRole("button", { name: "Delete all data" }));
    expect(
      screen.getByRole("alertdialog", { name: "Are you sure?" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("alertdialog", { name: "Are you sure?" }),
    ).not.toBeInTheDocument();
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
